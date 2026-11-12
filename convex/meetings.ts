import { ConvexError, v } from "convex/values";
import { internal } from "./_generated/api";
import type { Doc } from "./_generated/dataModel";
import { internalMutation, mutation, query, type QueryCtx } from "./_generated/server";
import { inquiryProfileSummary, profileRef } from "./lib/inquiries";
import { checkEligibility, eligibilityError, loadMeetingProfile, notAvailable, requireMeetingSubscriber, stillBookable } from "./lib/meetings/access";
import { generateSlots, isOfferedSlot, overlapsWithBuffer } from "./lib/meetings/availability";
import {
  activeRequestFor,
  COMPLETE_AFTER_MS,
  findConflict,
  heldIntervals,
  logMeetingEvent,
  moveTo,
  responseTtlMs,
  rulesOf,
  waitDeadline,
} from "./lib/meetings/booking";
import { queueOwnerUpdate, queueOwnerInvitations, queueSubscriberNotice } from "./lib/meetings/notify";
import { AWAITING_STATUSES, OPEN_STATUSES } from "./lib/meetings/status";
import { cleanText } from "./lib/meetings/text";
import { DAY, HOUR, MINUTE, zoneLabel } from "./lib/meetings/time";
import { getViewer, requireUser } from "./lib/permissions";
import { categoryOf } from "./lib/profiles";
import { enforceRateLimit } from "./lib/rateLimit";
import { meetingType } from "./lib/validators";

/**
 * Subscriber side of meeting requests. Every function re-checks membership on
 * the server (see lib/meetings/access.ts). Requests never use contact credits,
 * never unlock a profile and never include private contact details.
 */

export const MEETING_RATES = {
  create: { max: 5, windowMs: DAY },
  action: { max: 30, windowMs: HOUR },
};
/** Requests a member may have waiting for owners at once. */
export const MAX_PENDING_REQUESTS = 3;

function notFound(): never {
  throw new ConvexError({ code: "NOT_FOUND", message: "Meeting request not found." });
}

/** The caller's own request; anyone else (and malformed ids) gets NOT_FOUND so ids can't be probed. */
async function loadOwnRequest(ctx: QueryCtx, user: Doc<"users">, rawId: string) {
  const id = ctx.db.normalizeId("meetingRequests", rawId);
  const req = id ? await ctx.db.get(id) : null;
  if (!req || req.subscriberId !== user._id) notFound();
  return req;
}

function canCancel(r: Doc<"meetingRequests">, now: number) {
  if (!OPEN_STATUSES.includes(r.status)) return false;
  return r.status !== "confirmed" || (r.confirmedStartAt ?? 0) > now;
}

async function listItem(ctx: QueryCtx, r: Doc<"meetingRequests">) {
  return {
    _id: r._id,
    status: r.status,
    meetingType: r.meetingType,
    timezone: r.timezone,
    requestedStartAt: r.requestedStartAt,
    requestedEndAt: r.requestedEndAt,
    proposedStartAt: r.proposedStartAt ?? null,
    proposedEndAt: r.proposedEndAt ?? null,
    confirmedStartAt: r.confirmedStartAt ?? null,
    confirmedEndAt: r.confirmedEndAt ?? null,
    deadlineAt: AWAITING_STATUSES.includes(r.status) ? (r.deadlineAt ?? null) : null,
    unread: r.subscriberUnread,
    createdAt: r.createdAt,
    updatedAt: r.updatedAt,
    profile: await inquiryProfileSummary(ctx, r.profileId),
  };
}

/** History entries a subscriber may see (no admin identities, notes or delivery details). */
const SUBSCRIBER_HISTORY = new Set([
  "created",
  "accepted",
  "confirmed",
  "declined",
  "alternative_proposed",
  "proposal_accepted",
  "proposal_rejected",
  "cancelled",
  "cancelled_by_admin",
  "expired",
  "completed",
  "no_show",
]);

// ---------- Profile page ----------

/** What the profile page shows: nothing for visitors, a membership prompt, the request button, or the active request. */
export const eligibility = query({
  args: { profileId: v.string() },
  handler: async (ctx, { profileId }) => {
    const viewer = await getViewer(ctx);
    if (!viewer) return { signedIn: false as const };
    const profile = await loadMeetingProfile(ctx, profileId);
    if (!profile) return { signedIn: true as const, eligible: false, reason: "NOT_AVAILABLE" as const, requiredTier: null, activeRequestId: null, activeStatus: null };
    const e = await checkEligibility(ctx, viewer, profile);
    const active = await activeRequestFor(ctx, viewer._id, profile._id);
    return {
      signedIn: true as const,
      eligible: e.ok,
      reason: e.ok ? null : e.code,
      requiredTier: e.ok ? null : (e.requiredTier ?? null),
      activeRequestId: active?._id ?? null,
      activeStatus: active?.status ?? null,
    };
  },
});

/**
 * Everything the request form needs: the profile summary, the booking rules
 * and the slots currently offered. `bucket` only refreshes the result over time.
 */
export const bookingInfo = query({
  args: { profileId: v.string(), bucket: v.optional(v.number()) },
  handler: async (ctx, { profileId }) => {
    const viewer = await getViewer(ctx);
    if (!viewer) return { ok: false as const, code: "UNAUTHENTICATED" };
    const profile = await loadMeetingProfile(ctx, profileId);
    if (!profile) return { ok: false as const, code: "NOT_AVAILABLE" };
    const e = await checkEligibility(ctx, viewer, profile);
    if (!e.ok) return { ok: false as const, code: e.code, requiredTier: e.requiredTier ?? null };
    const rules = rulesOf(e.availability);
    const now = Date.now();
    const to = now + rules.maxAdvanceDays * DAY + DAY;
    const held = await heldIntervals(ctx, profile._id, now, to);
    const slots = generateSlots(rules, { from: now, to, now, held });
    const active = await activeRequestFor(ctx, viewer._id, profile._id);
    const pending = (await ctx.db.query("meetingRequests").withIndex("by_subscriber", (q) => q.eq("subscriberId", viewer._id)).order("desc").take(100))
      .filter((r) => r.status === "pending_owner_response").length;
    const summary = await inquiryProfileSummary(ctx, profile._id);
    return {
      ok: true as const,
      profile: { _id: profile._id, ref: profileRef(profile._id), displayName: profile.displayName, city: profile.city, category: categoryOf(profile), thumbnailUrl: summary.thumbnailUrl },
      timezone: rules.timezone,
      zoneLabel: zoneLabel(slots[0] ?? now, rules.timezone),
      slotDuration: rules.slotDuration,
      allowedTypes: rules.allowedTypes,
      minNoticeHours: rules.minNoticeHours,
      maxAdvanceDays: rules.maxAdvanceDays,
      slots,
      activeRequestId: active?._id ?? null,
      pendingCount: pending,
      maxPending: MAX_PENDING_REQUESTS,
    };
  },
});

// ---------- Requests ----------

export const create = mutation({
  args: {
    profileId: v.string(),
    startAt: v.number(),
    meetingType,
    message: v.optional(v.string()),
    venueNote: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const { user, profile, availability } = await requireMeetingSubscriber(ctx, args.profileId);
    await enforceRateLimit(ctx, `meetingCreate:${user._id}`, MEETING_RATES.create);
    const rules = rulesOf(availability);
    const now = Date.now();

    if (!rules.allowedTypes.includes(args.meetingType)) {
      throw new ConvexError({ code: "TYPE_NOT_ALLOWED", message: "This profile doesn't accept that kind of meeting." });
    }
    // Only exact slots the rules offer right now, never a time from the client alone.
    if (!Number.isInteger(args.startAt) || !isOfferedSlot(rules, args.startAt, now)) {
      throw new ConvexError({ code: "SLOT_UNAVAILABLE", message: "That time is not available. Please choose another time." });
    }
    const interval = { start: args.startAt, end: args.startAt + rules.slotDuration * MINUTE };
    if (await findConflict(ctx, profile._id, interval, rules.bufferDuration)) {
      throw new ConvexError({ code: "SLOT_UNAVAILABLE", message: "That time is no longer available. Please choose another time." });
    }

    const existing = await activeRequestFor(ctx, user._id, profile._id);
    if (existing) {
      throw new ConvexError({ code: "MEETING_EXISTS", requestId: existing._id, message: "You already have a meeting request with this profile." });
    }
    const mine = await ctx.db.query("meetingRequests").withIndex("by_subscriber", (q) => q.eq("subscriberId", user._id)).order("desc").take(200);
    const open = mine.filter((r) => OPEN_STATUSES.includes(r.status));
    if (open.filter((r) => r.status === "pending_owner_response").length >= MAX_PENDING_REQUESTS) {
      throw new ConvexError({ code: "TOO_MANY_PENDING", message: `You can have at most ${MAX_PENDING_REQUESTS} requests waiting for an answer. Please wait for a reply or cancel one first.` });
    }
    const clash = open.some((r) => {
      const start = r.confirmedStartAt ?? r.proposedStartAt ?? r.requestedStartAt;
      const end = r.confirmedEndAt ?? r.proposedEndAt ?? r.requestedEndAt;
      return overlapsWithBuffer(interval, { start, end }, 0);
    });
    if (clash) throw new ConvexError({ code: "SUBSCRIBER_CONFLICT", message: "You already have a meeting request at that time." });

    const message = cleanText(args.message, "message");
    const venueNote = cleanText(args.venueNote, "venue");

    const requestId = await ctx.db.insert("meetingRequests", {
      profileId: profile._id,
      subscriberId: user._id,
      requestedStartAt: interval.start,
      requestedEndAt: interval.end,
      timezone: rules.timezone,
      meetingType: args.meetingType,
      optionalMessage: message,
      venueNote,
      status: "pending_owner_response",
      deadlineAt: waitDeadline(now, interval.start, await responseTtlMs(ctx)),
      needsAdminAssist: false,
      subscriberUnread: false,
      createdAt: now,
      updatedAt: now,
    });
    await logMeetingEvent(ctx, {
      requestId,
      actorType: "subscriber",
      actorId: user._id,
      action: "created",
      toStatus: "pending_owner_response",
      metadata: { meetingType: args.meetingType, hasMessage: !!message, hasVenue: !!venueNote },
    });
    // Private response links go to the owner on every verified channel (WhatsApp and Telegram, independently).
    await queueOwnerInvitations(ctx, requestId);
    return { requestId };
  },
});

export const mine = query({
  args: {},
  handler: async (ctx) => {
    const user = await getViewer(ctx);
    if (!user) return null;
    const rows = await ctx.db.query("meetingRequests").withIndex("by_subscriber", (q) => q.eq("subscriberId", user._id)).order("desc").take(100);
    return await Promise.all(rows.map((r) => listItem(ctx, r)));
  },
});

export const get = query({
  args: { requestId: v.string() },
  handler: async (ctx, { requestId }) => {
    const user = await getViewer(ctx);
    if (!user) return null;
    const id = ctx.db.normalizeId("meetingRequests", requestId);
    const r = id ? await ctx.db.get(id) : null;
    if (!r || r.subscriberId !== user._id) return null;
    const now = Date.now();
    const history = (await ctx.db.query("meetingAuditLogs").withIndex("by_request", (q) => q.eq("requestId", r._id)).collect())
      .filter((h) => SUBSCRIBER_HISTORY.has(h.action))
      .map((h) => ({ action: h.action, at: h.timestamp }));
    return {
      ...(await listItem(ctx, r)),
      optionalMessage: r.optionalMessage ?? null,
      venueNote: r.venueNote ?? null,
      ownerNote: r.ownerNote ?? null,
      closedReason: r.closedReason ?? null,
      canCancel: canCancel(r, now),
      canRespondToProposal: r.status === "pending_subscriber_confirmation",
      zoneLabel: zoneLabel(r.confirmedStartAt ?? r.proposedStartAt ?? r.requestedStartAt, r.timezone),
      history,
    };
  },
});

export const cancel = mutation({
  args: { requestId: v.string() },
  handler: async (ctx, { requestId }) => {
    const user = await requireUser(ctx);
    const r = await loadOwnRequest(ctx, user, requestId);
    await enforceRateLimit(ctx, `meetingAction:${user._id}`, MEETING_RATES.action);
    if (!canCancel(r, Date.now())) {
      throw new ConvexError({ code: "INVALID_TRANSITION", message: "This meeting request can no longer be cancelled." });
    }
    await moveTo(ctx, r, "cancelled_by_subscriber", { type: "subscriber", id: user._id }, { action: "cancelled", patch: { closedReason: "subscriber_cancelled", subscriberRespondedAt: Date.now() } });
    // Tell the owner, so nobody turns up to (or answers) a cancelled meeting.
    await queueOwnerUpdate(ctx, r._id, "cancelled");
  },
});

/** The subscriber accepts or rejects the owner's proposed alternative time. */
export const respondToProposal = mutation({
  args: { requestId: v.string(), accept: v.boolean() },
  handler: async (ctx, { requestId, accept }) => {
    const user = await requireUser(ctx);
    const r = await loadOwnRequest(ctx, user, requestId);
    await enforceRateLimit(ctx, `meetingAction:${user._id}`, MEETING_RATES.action);
    if (r.status !== "pending_subscriber_confirmation" || r.proposedStartAt === undefined || r.proposedEndAt === undefined) {
      throw new ConvexError({ code: "INVALID_TRANSITION", message: "There is no proposed time waiting for your answer." });
    }
    const now = Date.now();
    const actor = { type: "subscriber" as const, id: user._id };
    if (!accept) {
      await moveTo(ctx, r, "cancelled_by_subscriber", actor, { action: "proposal_rejected", patch: { closedReason: "alternative_rejected", subscriberRespondedAt: now } });
      await queueOwnerUpdate(ctx, r._id, "proposal_rejected");
      await queueSubscriberNotice(ctx, r._id, "proposal_rejected", { ownAction: true });
      return { status: "cancelled_by_subscriber" as const };
    }
    const bookable = await stillBookable(ctx, user._id, r.profileId);
    if (!bookable.ok) {
      if (bookable.reason === "profile_unavailable") notAvailable();
      throw eligibilityError({ ok: false, code: "NO_SUBSCRIPTION" });
    }
    if (r.proposedStartAt <= now) throw new ConvexError({ code: "PROPOSAL_EXPIRED", message: "The proposed time has passed." });
    const rules = rulesOf(await ctx.db.query("meetingAvailability").withIndex("by_profile", (q) => q.eq("profileId", r.profileId)).unique());
    const interval = { start: r.proposedStartAt, end: r.proposedEndAt };
    if (await findConflict(ctx, r.profileId, interval, rules.bufferDuration, r._id)) {
      throw new ConvexError({ code: "SLOT_TAKEN", message: "That time is no longer available." });
    }
    await moveTo(ctx, r, "confirmed", actor, {
      action: "proposal_accepted",
      patch: {
        confirmedStartAt: interval.start,
        confirmedEndAt: interval.end,
        heldStartAt: interval.start,
        heldEndAt: interval.end,
        deadlineAt: interval.end + COMPLETE_AFTER_MS,
        subscriberRespondedAt: now,
      },
    });
    await queueOwnerUpdate(ctx, r._id, "confirmed");
    await queueSubscriberNotice(ctx, r._id, "confirmed", { ownAction: true });
    return { status: "confirmed" as const };
  },
});

export const markSeen = mutation({
  args: { requestId: v.string() },
  handler: async (ctx, { requestId }) => {
    const user = await requireUser(ctx);
    const r = await loadOwnRequest(ctx, user, requestId);
    if (r.subscriberUnread) await ctx.db.patch(r._id, { subscriberUnread: false });
  },
});

/** Meeting updates the member hasn't opened yet (badge and toast). */
export const unreadCount = query({
  args: {},
  handler: async (ctx) => {
    const user = await getViewer(ctx);
    if (!user) return 0;
    const rows = await ctx.db
      .query("meetingRequests")
      .withIndex("by_subscriber_unread", (q) => q.eq("subscriberId", user._id).eq("subscriberUnread", true))
      .take(100);
    return rows.length;
  },
});

// ---------- Deadlines ----------

const SWEEP_BATCH = 50;

/**
 * Expires requests nobody answered in time and completes confirmed meetings
 * after they end. Runs from a cron; re-schedules itself while work remains.
 */
export const sweep = internalMutation({
  args: {},
  handler: async (ctx) => {
    const now = Date.now();
    let more = false;
    const system = { type: "system" as const };
    for (const status of ["pending_owner_response", "pending_subscriber_confirmation", "confirmed"] as const) {
      const due = await ctx.db
        .query("meetingRequests")
        .withIndex("by_status_deadline", (q) => q.eq("status", status).gt("deadlineAt", 0).lte("deadlineAt", now))
        .take(SWEEP_BATCH);
      if (due.length === SWEEP_BATCH) more = true;
      for (const r of due) {
        if (status === "confirmed") {
          await moveTo(ctx, r, "completed", system, { action: "completed" });
          continue;
        }
        const reason = status === "pending_owner_response" ? "no_owner_response" : "proposal_not_confirmed";
        await moveTo(ctx, r, "expired", system, { action: "expired", patch: { closedReason: reason } });
        await queueSubscriberNotice(ctx, r._id, "expired");
        if (status === "pending_subscriber_confirmation") await queueOwnerUpdate(ctx, r._id, "expired");
      }
    }
    // Safety net: owner notifications whose retry (or in-flight attempt) is long overdue.
    for (const status of ["retry_scheduled", "pending"] as const) {
      const stale = await ctx.db
        .query("meetingNotifications")
        .withIndex("by_status_retry", (q) => q.eq("status", status).gt("nextRetryAt", 0).lt("nextRetryAt", now - 10 * MINUTE))
        .take(SWEEP_BATCH);
      for (const n of stale) {
        await ctx.db.patch(n._id, { nextRetryAt: now, updatedAt: now });
        await ctx.scheduler.runAfter(0, internal.meetingNotify.deliver, { notificationId: n._id });
      }
    }
    if (more) await ctx.scheduler.runAfter(0, internal.meetings.sweep, {});
  },
});

/** Response links are deleted 30 days after they expire. */
const TOKEN_RETENTION_MS = 30 * DAY;
/** Introductions, venue suggestions and owner notes are cleared 90 days after a request closes. */
const TEXT_RETENTION_MS = 90 * DAY;

/** Data minimisation (daily). */
export const retention = internalMutation({
  args: {},
  handler: async (ctx) => {
    const now = Date.now();
    for (const table of ["meetingResponseTokens", "meetingOwnerLinkTokens"] as const) {
      const old = await ctx.db.query(table).withIndex("by_expires", (q) => q.lt("expiresAt", now - TOKEN_RETENTION_MS)).take(500);
      for (const row of old) await ctx.db.delete(row._id);
    }
    // A 30-day window keeps the scan small; the job runs daily.
    const closed = await ctx.db
      .query("meetingRequests")
      .withIndex("by_closed", (q) => q.gt("closedAt", now - TEXT_RETENTION_MS - 30 * DAY).lt("closedAt", now - TEXT_RETENTION_MS))
      .take(500);
    for (const r of closed) {
      if (r.optionalMessage || r.venueNote || r.ownerNote) {
        await ctx.db.patch(r._id, { optionalMessage: undefined, venueNote: undefined, ownerNote: undefined });
      }
    }
  },
});

export type MeetingListItem = Awaited<ReturnType<typeof listItem>>;
