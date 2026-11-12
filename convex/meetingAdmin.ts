import { ConvexError, v } from "convex/values";
import { internal } from "./_generated/api";
import type { Doc, Id } from "./_generated/dataModel";
import { mutation, query, type MutationCtx, type QueryCtx } from "./_generated/server";
import { logAudit } from "./lib/audit";
import { profileRef } from "./lib/inquiries";
import { normalizeRules, validateRules } from "./lib/meetings/availability";
import { getAvailabilityDoc, logMeetingEvent, moveTo, rulesOf, type SafeMetadata } from "./lib/meetings/booking";
import { channelState, getOwnerChannels, OWNER_CHANNELS, queueOwnerInvitations, queueOwnerUpdate, queueSubscriberNotice } from "./lib/meetings/notify";
import { isOpen } from "./lib/meetings/status";
import { cleanText } from "./lib/meetings/text";
import { DEFAULT_TIMEZONE } from "./lib/meetings/time";
import {
  hashOwnerLinkToken,
  hashResponseToken,
  meetingsConfigured,
  newToken,
  notConfigured,
  OWNER_LINK_TTL_MS,
  responseBaseUrl,
  responseUrl,
  tokenSecretConfigured,
} from "./lib/meetings/tokens";
import { hasPermission, requirePermission } from "./lib/permissions";
import { enforceRateLimit } from "./lib/rateLimit";
import { botConfigured, botUsername } from "./lib/telegram/api";
import { locale, meetingStatus, meetingType } from "./lib/validators";
import { maskNumber, normalizeWhatsAppNumber, whatsappConfig, whatsappSendConfigured, whatsappWebhookConfigured } from "./lib/whatsapp";

/**
 * Admin side of meeting requests. Every function checks permissions on the
 * server: `meetings.read` to view, `meetings.manage` to change anything.
 * Owners' WhatsApp numbers additionally need `contacts.read` to be shown in
 * full and `contacts.write` to be changed. Raw response tokens are never
 * stored or logged; a manual link is returned once to the admin who made it.
 */

async function loadRequest(ctx: QueryCtx, rawId: string) {
  const id = ctx.db.normalizeId("meetingRequests", rawId);
  const r = id ? await ctx.db.get(id) : null;
  if (!r) throw new ConvexError({ code: "NOT_FOUND", message: "Meeting request not found." });
  return r;
}

async function loadProfile(ctx: QueryCtx, profileId: Id<"profiles">) {
  const p = await ctx.db.get(profileId);
  if (!p) throw new ConvexError({ code: "NOT_FOUND", message: "Profile not found." });
  return p;
}

/** Writes both the request's own history and the global admin audit log. */
async function adminEvent(ctx: MutationCtx, admin: Doc<"users">, requestId: Id<"meetingRequests">, action: string, metadata?: SafeMetadata) {
  await logMeetingEvent(ctx, { requestId, actorType: "admin", actorId: admin._id, action, metadata });
  await logAudit(ctx, { adminId: admin._id, action: `meeting.${action}`, targetType: "meeting", targetId: requestId, metadata });
}

function latestByChannel(rows: Doc<"meetingNotifications">[]) {
  const out: Record<string, { status: string; lastError: string | null; kind: string } | null> = { whatsapp: null, telegram: null };
  for (const n of rows.filter((x) => x.kind === "new_request")) out[n.channel] = { status: n.status, lastError: n.lastError ?? null, kind: n.kind };
  return out;
}

async function listRow(ctx: QueryCtx, r: Doc<"meetingRequests">) {
  const [profile, subscriber, notes] = await Promise.all([
    ctx.db.get(r.profileId),
    ctx.db.get(r.subscriberId),
    ctx.db.query("meetingNotifications").withIndex("by_request", (q) => q.eq("requestId", r._id)).collect(),
  ]);
  return {
    _id: r._id,
    status: r.status,
    meetingType: r.meetingType,
    timezone: r.timezone,
    requestedStartAt: r.requestedStartAt,
    proposedStartAt: r.proposedStartAt ?? null,
    confirmedStartAt: r.confirmedStartAt ?? null,
    needsAdminAssist: r.needsAdminAssist,
    createdAt: r.createdAt,
    updatedAt: r.updatedAt,
    profile: { _id: r.profileId, ref: profileRef(r.profileId), name: profile?.displayName ?? "Deleted profile" },
    subscriber: { _id: r.subscriberId, name: subscriber?.name ?? null, email: subscriber?.email ?? null },
    notifications: latestByChannel(notes),
  };
}

// ---------- Requests ----------

export const list = query({
  args: {
    status: v.optional(meetingStatus),
    profileId: v.optional(v.string()),
    subscriberEmail: v.optional(v.string()),
    from: v.optional(v.number()),
    to: v.optional(v.number()),
    needsAssist: v.optional(v.boolean()),
  },
  handler: async (ctx, a) => {
    await requirePermission(ctx, "meetings.read");
    let rows: Doc<"meetingRequests">[];
    const profileId = a.profileId ? ctx.db.normalizeId("profiles", a.profileId.trim()) : null;
    if (a.profileId && !profileId) return [];
    if (a.subscriberEmail?.trim()) {
      const email = a.subscriberEmail.trim();
      const user =
        (await ctx.db.query("users").withIndex("email", (q) => q.eq("email", email)).first()) ??
        (await ctx.db.query("users").withIndex("email", (q) => q.eq("email", email.toLowerCase())).first());
      if (!user) return [];
      rows = await ctx.db.query("meetingRequests").withIndex("by_subscriber", (q) => q.eq("subscriberId", user._id)).order("desc").take(300);
    } else if (profileId) {
      rows = await ctx.db.query("meetingRequests").withIndex("by_profile", (q) => q.eq("profileId", profileId)).order("desc").take(300);
    } else if (a.needsAssist) {
      rows = await ctx.db.query("meetingRequests").withIndex("by_assist", (q) => q.eq("needsAdminAssist", true)).order("desc").take(300);
    } else if (a.status) {
      rows = await ctx.db.query("meetingRequests").withIndex("by_status", (q) => q.eq("status", a.status!)).order("desc").take(300);
    } else {
      rows = await ctx.db.query("meetingRequests").withIndex("by_created").order("desc").take(300);
    }
    const filtered = rows.filter((r) => {
      if (a.status && r.status !== a.status) return false;
      if (profileId && r.profileId !== profileId) return false;
      if (a.needsAssist && !r.needsAdminAssist) return false;
      const at = r.confirmedStartAt ?? r.proposedStartAt ?? r.requestedStartAt;
      if (a.from !== undefined && at < a.from) return false;
      if (a.to !== undefined && at >= a.to) return false;
      return true;
    });
    return await Promise.all(filtered.slice(0, 200).map((r) => listRow(ctx, r)));
  },
});

/** Badge counts for the admin navigation. */
export const counts = query({
  args: {},
  handler: async (ctx) => {
    await requirePermission(ctx, "meetings.read");
    const assist = await ctx.db.query("meetingRequests").withIndex("by_assist", (q) => q.eq("needsAdminAssist", true)).take(200);
    return { needsAssist: assist.filter((r) => r.status === "pending_owner_response").length };
  },
});

export const get = query({
  args: { requestId: v.string() },
  handler: async (ctx, { requestId }) => {
    const admin = await requirePermission(ctx, "meetings.read");
    const rid = ctx.db.normalizeId("meetingRequests", requestId);
    const r = rid ? await ctx.db.get(rid) : null;
    if (!r) return null;
    const [notes, tokens, history] = await Promise.all([
      ctx.db.query("meetingNotifications").withIndex("by_request", (q) => q.eq("requestId", r._id)).collect(),
      ctx.db.query("meetingResponseTokens").withIndex("by_request", (q) => q.eq("requestId", r._id)).collect(),
      ctx.db.query("meetingAuditLogs").withIndex("by_request", (q) => q.eq("requestId", r._id)).collect(),
    ]);
    const now = Date.now();
    const actorNames = new Map<string, string>();
    for (const h of history) {
      if (h.actorId && !actorNames.has(h.actorId)) {
        const u = await ctx.db.get(h.actorId);
        actorNames.set(h.actorId, u?.name ?? u?.email ?? "Unknown");
      }
    }
    return {
      ...(await listRow(ctx, r)),
      requestedEndAt: r.requestedEndAt,
      proposedEndAt: r.proposedEndAt ?? null,
      confirmedEndAt: r.confirmedEndAt ?? null,
      deadlineAt: r.deadlineAt ?? null,
      optionalMessage: r.optionalMessage ?? null,
      venueNote: r.venueNote ?? null,
      ownerNote: r.ownerNote ?? null,
      closedReason: r.closedReason ?? null,
      ownerRespondedAt: r.ownerRespondedAt ?? null,
      subscriberRespondedAt: r.subscriberRespondedAt ?? null,
      notificationRows: notes
        .sort((a, b) => b.createdAt - a.createdAt)
        .map((n) => ({
          _id: n._id,
          channel: n.channel,
          kind: n.kind,
          event: n.event ?? null,
          destination: n.destinationReference,
          status: n.status,
          attempts: n.attempts,
          lastError: n.lastError ?? null,
          nextRetryAt: n.nextRetryAt ?? null,
          deliveredAt: n.deliveredAt ?? null,
          createdAt: n.createdAt,
          updatedAt: n.updatedAt,
        })),
      links: {
        active: tokens.filter((t) => !t.revokedAt && !t.usedAt && t.expiresAt > now).length,
        used: tokens.filter((t) => !!t.usedAt).length,
        revoked: tokens.filter((t) => !!t.revokedAt).length,
        expired: tokens.filter((t) => !t.revokedAt && !t.usedAt && t.expiresAt <= now).length,
      },
      history: history.map((h) => ({
        _id: h._id,
        actorType: h.actorType,
        actorName: h.actorId ? (actorNames.get(h.actorId) ?? null) : null,
        action: h.action,
        fromStatus: h.fromStatus ?? null,
        toStatus: h.toStatus ?? null,
        at: h.timestamp,
        metadata: h.safeMetadata ?? null,
      })),
      permissions: { canManage: hasPermission(admin, "meetings.manage") },
    };
  },
});

export const retryNotification = mutation({
  args: { notificationId: v.id("meetingNotifications") },
  handler: async (ctx, { notificationId }) => {
    const admin = await requirePermission(ctx, "meetings.manage");
    const n = await ctx.db.get(notificationId);
    if (!n) throw new ConvexError({ code: "NOT_FOUND", message: "Notification not found." });
    if (n.status !== "failed" && n.status !== "retry_scheduled" && n.status !== "skipped") {
      throw new ConvexError({ code: "INVALID_STATE", message: "Only failed, skipped or waiting notifications can be retried." });
    }
    const req = await ctx.db.get(n.requestId);
    if (!req) throw new ConvexError({ code: "NOT_FOUND", message: "Meeting request not found." });
    if (n.kind === "new_request" && req.status !== "pending_owner_response") {
      throw new ConvexError({ code: "INVALID_STATE", message: "The request no longer waits for the owner." });
    }
    const now = Date.now();
    await ctx.db.patch(n._id, { status: "pending", attempts: 0, nextRetryAt: undefined, lastError: undefined, updatedAt: now });
    await ctx.scheduler.runAfter(0, internal.meetingNotify.deliver, { notificationId: n._id });
    await adminEvent(ctx, admin, req._id, "notification_retried", { channel: n.channel, kind: n.kind });
  },
});

async function revokeAll(ctx: MutationCtx, requestId: Id<"meetingRequests">) {
  const now = Date.now();
  let revoked = 0;
  for (const t of await ctx.db.query("meetingResponseTokens").withIndex("by_request", (q) => q.eq("requestId", requestId)).collect()) {
    if (!t.revokedAt && !t.usedAt && t.expiresAt > now) {
      await ctx.db.patch(t._id, { revokedAt: now });
      revoked++;
    }
  }
  return revoked;
}

export const revokeLinks = mutation({
  args: { requestId: v.string(), reason: v.string() },
  handler: async (ctx, a) => {
    const admin = await requirePermission(ctx, "meetings.manage");
    const r = await loadRequest(ctx, a.requestId);
    const reason = cleanText(a.reason, "reason", { allowContacts: true });
    if (!reason) throw new ConvexError({ code: "REASON_REQUIRED", message: "Please give a reason." });
    const revoked = await revokeAll(ctx, r._id);
    await adminEvent(ctx, admin, r._id, "links_revoked", { revoked, reason });
    return { revoked };
  },
});

/** Revokes the current owner links and sends fresh invitations on every verified channel. */
export const resendInvitations = mutation({
  args: { requestId: v.string() },
  handler: async (ctx, a) => {
    const admin = await requirePermission(ctx, "meetings.manage");
    const r = await loadRequest(ctx, a.requestId);
    if (r.status !== "pending_owner_response") throw new ConvexError({ code: "INVALID_STATE", message: "Only requests waiting for the owner can be re-sent." });
    if (!meetingsConfigured()) throw notConfigured();
    await enforceRateLimit(ctx, `meetingResend:${r._id}`, { max: 5, windowMs: 60 * 60 * 1000 });
    const revoked = await revokeAll(ctx, r._id);
    await ctx.db.patch(r._id, { needsAdminAssist: false, updatedAt: Date.now() });
    const queued = await queueOwnerInvitations(ctx, r._id);
    await adminEvent(ctx, admin, r._id, "invitations_resent", { revoked, queued });
    return { queued };
  },
});

/**
 * Admin-assisted notification: a private response link to pass on to the
 * owner by phone or in person. Returned once; only its hash is stored.
 */
export const manualLink = mutation({
  args: { requestId: v.string() },
  handler: async (ctx, a) => {
    const admin = await requirePermission(ctx, "meetings.manage");
    const r = await loadRequest(ctx, a.requestId);
    if (r.status !== "pending_owner_response") throw new ConvexError({ code: "INVALID_STATE", message: "The request no longer waits for the owner." });
    if (!meetingsConfigured()) throw notConfigured();
    const now = Date.now();
    if ((r.deadlineAt ?? 0) <= now) throw new ConvexError({ code: "INVALID_STATE", message: "The response deadline has passed." });
    await enforceRateLimit(ctx, `meetingManualLink:${r._id}`, { max: 5, windowMs: 60 * 60 * 1000 });
    // Only one manual link at a time.
    for (const t of await ctx.db.query("meetingResponseTokens").withIndex("by_request", (q) => q.eq("requestId", r._id)).collect()) {
      if (t.channel === "manual" && !t.revokedAt && !t.usedAt) await ctx.db.patch(t._id, { revokedAt: now });
    }
    const token = newToken();
    await ctx.db.insert("meetingResponseTokens", {
      requestId: r._id,
      tokenHash: await hashResponseToken(token),
      channel: "manual",
      purpose: "respond",
      expiresAt: r.deadlineAt!,
      createdBy: admin._id,
      createdAt: now,
    });
    await ctx.db.patch(r._id, { needsAdminAssist: false, updatedAt: now });
    await adminEvent(ctx, admin, r._id, "manual_link_created");
    return { url: responseUrl(token), expiresAt: r.deadlineAt! };
  },
});

export const cancel = mutation({
  args: { requestId: v.string(), reason: v.string() },
  handler: async (ctx, a) => {
    const admin = await requirePermission(ctx, "meetings.manage");
    const r = await loadRequest(ctx, a.requestId);
    const reason = cleanText(a.reason, "reason", { allowContacts: true });
    if (!reason) throw new ConvexError({ code: "REASON_REQUIRED", message: "Please give a reason." });
    if (!isOpen(r.status)) throw new ConvexError({ code: "INVALID_TRANSITION", message: "This request is already closed." });
    await moveTo(ctx, r, "cancelled_by_admin", { type: "admin", id: admin._id }, { action: "cancelled_by_admin", patch: { closedReason: "admin_cancelled" }, metadata: { reason } });
    await logAudit(ctx, { adminId: admin._id, action: "meeting.cancelled", targetType: "meeting", targetId: r._id, metadata: { reason, from: r.status } });
    await revokeAll(ctx, r._id);
    await queueSubscriberNotice(ctx, r._id, "cancelled_by_admin");
    await queueOwnerUpdate(ctx, r._id, "cancelled_by_admin");
  },
});

export const markOutcome = mutation({
  args: { requestId: v.string(), outcome: v.union(v.literal("completed"), v.literal("no_show")) },
  handler: async (ctx, a) => {
    const admin = await requirePermission(ctx, "meetings.manage");
    const r = await loadRequest(ctx, a.requestId);
    if (!r.confirmedStartAt || r.confirmedStartAt > Date.now()) {
      throw new ConvexError({ code: "INVALID_TRANSITION", message: "Outcomes can be recorded once the meeting time has started." });
    }
    await moveTo(ctx, r, a.outcome, { type: "admin", id: admin._id }, { action: a.outcome });
    await logAudit(ctx, { adminId: admin._id, action: `meeting.${a.outcome}`, targetType: "meeting", targetId: r._id });
  },
});

// ---------- Per-profile setup ----------

const weeklyWindow = v.object({ weekday: v.number(), startMin: v.number(), endMin: v.number() });

export const profileSetup = query({
  args: { profileId: v.id("profiles") },
  handler: async (ctx, { profileId }) => {
    const admin = await requirePermission(ctx, "meetings.read");
    await loadProfile(ctx, profileId);
    const availability = await getAvailabilityDoc(ctx, profileId);
    const channels = await getOwnerChannels(ctx, profileId);
    const canSeeNumber = hasPermission(admin, "contacts.read");
    const linkRows = await ctx.db.query("meetingOwnerLinkTokens").withIndex("by_profile", (q) => q.eq("profileId", profileId)).order("desc").take(1);
    const now = Date.now();
    const pendingLink = linkRows[0] && !linkRows[0].usedAt && !linkRows[0].revokedAt && linkRows[0].expiresAt > now ? { expiresAt: linkRows[0].expiresAt } : null;
    return {
      availability: { enabled: availability?.enabled ?? false, ...rulesOf(availability), timezone: availability?.timezone ?? DEFAULT_TIMEZONE, updatedAt: availability?.updatedAt ?? null },
      owner: {
        locale: channels?.locale ?? "en",
        whatsapp: channels?.whatsappNumber ? (canSeeNumber ? channels.whatsappNumber : maskNumber(channels.whatsappNumber)) : null,
        whatsappOptInAt: channels?.whatsappOptInAt ?? null,
        whatsappOptInSource: channels?.whatsappOptInSource ?? null,
        whatsappOptOutAt: channels?.whatsappOptOutAt ?? null,
        telegramLinked: !!channels?.telegramChatId,
        telegramLinkedAt: channels?.telegramLinkedAt ?? null,
        telegramBlockedAt: channels?.telegramBlockedAt ?? null,
        telegramOptOutAt: channels?.telegramOptOutAt ?? null,
        pendingTelegramLink: pendingLink,
        whatsappState: channelState(channels, "whatsapp", "new_request"),
        telegramState: channelState(channels, "telegram", "new_request"),
      },
      permissions: {
        canManage: hasPermission(admin, "meetings.manage"),
        canEditNumber: hasPermission(admin, "meetings.manage") && hasPermission(admin, "contacts.write"),
        canSeeNumber,
      },
      config: configFlags(),
    };
  },
});

function configFlags() {
  const wa = whatsappConfig();
  return {
    tokenSecret: tokenSecretConfigured(),
    responseBaseUrl: responseBaseUrl() !== null,
    whatsappRequests: whatsappSendConfigured("new_request"),
    whatsappUpdates: whatsappSendConfigured("update"),
    whatsappWebhook: whatsappWebhookConfigured(),
    whatsappApiVersion: wa.version,
    whatsappAmharicTemplate: !!wa.languageAm,
    telegramBot: botConfigured(),
    telegramUsername: !!botUsername(),
  };
}

/** Which integrations are configured (booleans only; values are never returned). */
export const configStatus = query({
  args: {},
  handler: async (ctx) => {
    await requirePermission(ctx, "meetings.read");
    return configFlags();
  },
});

export const saveAvailability = mutation({
  args: {
    profileId: v.id("profiles"),
    enabled: v.boolean(),
    timezone: v.string(),
    weeklyAvailability: v.array(weeklyWindow),
    blockedDates: v.array(v.string()),
    slotDuration: v.number(),
    bufferDuration: v.number(),
    minNoticeHours: v.number(),
    maxAdvanceDays: v.number(),
    allowedTypes: v.array(meetingType),
  },
  handler: async (ctx, a) => {
    const admin = await requirePermission(ctx, "meetings.manage");
    await loadProfile(ctx, a.profileId);
    const rules = normalizeRules({ ...a });
    const problem = validateRules(rules);
    if (problem) throw new ConvexError({ code: "INVALID_AVAILABILITY", message: problem });
    if (a.enabled && rules.weeklyAvailability.length === 0) throw new ConvexError({ code: "INVALID_AVAILABILITY", message: "Add at least one weekly time window before enabling meeting requests." });
    const now = Date.now();
    const existing = await getAvailabilityDoc(ctx, a.profileId);
    const doc = { ...rules, enabled: a.enabled, updatedAt: now, updatedBy: admin._id };
    if (existing) await ctx.db.patch(existing._id, doc);
    else await ctx.db.insert("meetingAvailability", { profileId: a.profileId, ...doc });
    await logAudit(ctx, {
      adminId: admin._id,
      action: "meeting.availability_updated",
      targetType: "profile",
      targetId: a.profileId,
      metadata: { enabled: a.enabled, timezone: rules.timezone, windows: rules.weeklyAvailability.length, blockedDates: rules.blockedDates.length, slotDuration: rules.slotDuration },
    });
  },
});

async function upsertChannels(ctx: MutationCtx, profileId: Id<"profiles">, patch: Partial<Doc<"meetingOwnerChannels">>) {
  const existing = await getOwnerChannels(ctx, profileId);
  const now = Date.now();
  if (existing) await ctx.db.patch(existing._id, { ...patch, updatedAt: now });
  else await ctx.db.insert("meetingOwnerChannels", { profileId, locale: "en", ...patch, updatedAt: now });
}

export const setOwnerLocale = mutation({
  args: { profileId: v.id("profiles"), locale },
  handler: async (ctx, a) => {
    const admin = await requirePermission(ctx, "meetings.manage");
    await loadProfile(ctx, a.profileId);
    await upsertChannels(ctx, a.profileId, { locale: a.locale });
    await logAudit(ctx, { adminId: admin._id, action: "meeting.owner_locale_set", targetType: "profile", targetId: a.profileId, metadata: { locale: a.locale } });
  },
});

/** Sets or clears the owner's WhatsApp number. A new number needs a new opt-in. */
export const setOwnerWhatsApp = mutation({
  args: { profileId: v.id("profiles"), number: v.union(v.string(), v.null()) },
  handler: async (ctx, a) => {
    const admin = await requirePermission(ctx, "meetings.manage");
    await requirePermission(ctx, "contacts.write");
    await loadProfile(ctx, a.profileId);
    let number: string | undefined;
    if (a.number !== null && a.number.trim()) {
      const n = normalizeWhatsAppNumber(a.number);
      if (!n) throw new ConvexError({ code: "INVALID_NUMBER", message: "Enter the WhatsApp number in international format, starting with + and the country code." });
      number = n;
    }
    const current = await getOwnerChannels(ctx, a.profileId);
    if (current?.whatsappNumber === number) return;
    await upsertChannels(ctx, a.profileId, {
      whatsappNumber: number,
      whatsappOptInAt: undefined,
      whatsappOptInSource: undefined,
      whatsappOptInRecordedBy: undefined,
      whatsappOptOutAt: undefined,
    });
    await logAudit(ctx, { adminId: admin._id, action: "meeting.owner_whatsapp_set", targetType: "profile", targetId: a.profileId, metadata: { hasNumber: !!number } });
  },
});

/** Records the owner's opt-in to WhatsApp meeting notifications (how and when it was given). */
export const recordWhatsAppOptIn = mutation({
  args: { profileId: v.id("profiles"), source: v.string() },
  handler: async (ctx, a) => {
    const admin = await requirePermission(ctx, "meetings.manage");
    await loadProfile(ctx, a.profileId);
    const current = await getOwnerChannels(ctx, a.profileId);
    if (!current?.whatsappNumber) throw new ConvexError({ code: "INVALID_STATE", message: "Add the owner's WhatsApp number first." });
    const source = cleanText(a.source, "reason", { allowContacts: true });
    if (!source || source.length < 10) throw new ConvexError({ code: "SOURCE_REQUIRED", message: "Describe how and when the owner agreed (at least 10 characters)." });
    await upsertChannels(ctx, a.profileId, { whatsappOptInAt: Date.now(), whatsappOptInSource: source, whatsappOptInRecordedBy: admin._id, whatsappOptOutAt: undefined });
    await logAudit(ctx, { adminId: admin._id, action: "meeting.owner_whatsapp_opt_in", targetType: "profile", targetId: a.profileId });
  },
});

export const recordWhatsAppOptOut = mutation({
  args: { profileId: v.id("profiles") },
  handler: async (ctx, a) => {
    const admin = await requirePermission(ctx, "meetings.manage");
    await loadProfile(ctx, a.profileId);
    await upsertChannels(ctx, a.profileId, { whatsappOptOutAt: Date.now() });
    await logAudit(ctx, { adminId: admin._id, action: "meeting.owner_whatsapp_opted_out", targetType: "profile", targetId: a.profileId, metadata: { via: "admin" } });
  },
});

/** A single-use Telegram setup link for the owner (t.me/<bot>?start=mo_<token>). Returned once. */
export const createOwnerTelegramLink = mutation({
  args: { profileId: v.id("profiles") },
  handler: async (ctx, a) => {
    const admin = await requirePermission(ctx, "meetings.manage");
    await loadProfile(ctx, a.profileId);
    const bot = botUsername();
    if (!botConfigured() || !bot) throw new ConvexError({ code: "TELEGRAM_NOT_CONFIGURED", message: "The Telegram bot is not configured." });
    if (!tokenSecretConfigured()) throw notConfigured();
    await enforceRateLimit(ctx, `meetingOwnerLink:${admin._id}`, { max: 30, windowMs: 60 * 60 * 1000 });
    const now = Date.now();
    for (const row of await ctx.db.query("meetingOwnerLinkTokens").withIndex("by_profile", (q) => q.eq("profileId", a.profileId)).collect()) {
      if (!row.usedAt && !row.revokedAt) await ctx.db.patch(row._id, { revokedAt: now });
    }
    const token = newToken();
    const expiresAt = now + OWNER_LINK_TTL_MS;
    await ctx.db.insert("meetingOwnerLinkTokens", { profileId: a.profileId, tokenHash: await hashOwnerLinkToken(token), expiresAt, createdBy: admin._id, createdAt: now });
    await logAudit(ctx, { adminId: admin._id, action: "meeting.owner_telegram_link_created", targetType: "profile", targetId: a.profileId });
    return { deepLink: `https://t.me/${bot}?start=mo_${token}`, expiresAt };
  },
});

export const unlinkOwnerTelegram = mutation({
  args: { profileId: v.id("profiles") },
  handler: async (ctx, a) => {
    const admin = await requirePermission(ctx, "meetings.manage");
    await loadProfile(ctx, a.profileId);
    await upsertChannels(ctx, a.profileId, { telegramChatId: undefined, telegramLinkedAt: undefined, telegramBlockedAt: undefined, telegramOptOutAt: undefined });
    await logAudit(ctx, { adminId: admin._id, action: "meeting.owner_telegram_unlinked", targetType: "profile", targetId: a.profileId });
  },
});

/** Profiles that accept meeting requests but whose owner can't be notified on any channel. */
export const missingSetup = query({
  args: {},
  handler: async (ctx) => {
    await requirePermission(ctx, "meetings.read");
    const enabled = await ctx.db.query("meetingAvailability").withIndex("by_enabled", (q) => q.eq("enabled", true)).take(500);
    const out = [];
    for (const a of enabled) {
      const profile = await ctx.db.get(a.profileId);
      if (!profile) continue;
      const channels = await getOwnerChannels(ctx, a.profileId);
      const states = Object.fromEntries(OWNER_CHANNELS.map((c) => [c, channelState(channels, c, "new_request")]));
      if (OWNER_CHANNELS.some((c) => states[c].deliverable)) continue;
      out.push({
        profileId: a.profileId,
        ref: profileRef(a.profileId),
        name: profile.displayName,
        publicationStatus: profile.publicationStatus,
        whatsapp: states.whatsapp.reason,
        telegram: states.telegram.reason,
      });
    }
    return out;
  },
});

