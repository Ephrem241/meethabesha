import { ConvexError, v } from "convex/values";
import type { Doc } from "./_generated/dataModel";
import { mutation, type MutationCtx } from "./_generated/server";
import { stillBookable } from "./lib/meetings/access";
import { proposalProblem } from "./lib/meetings/availability";
import {
  COMPLETE_AFTER_MS,
  findConflict,
  getAvailabilityDoc,
  moveTo,
  recordDecision,
  responseTtlMs,
  rulesOf,
  waitDeadline,
} from "./lib/meetings/booking";
import { getOwnerChannels, queueSubscriberNotice } from "./lib/meetings/notify";
import { isTerminal } from "./lib/meetings/status";
import { cleanText, firstNameOf } from "./lib/meetings/text";
import { hashResponseToken, isTokenShape, tokenSecretConfigured } from "./lib/meetings/tokens";
import { HOUR, MINUTE, zoneLabel } from "./lib/meetings/time";
import { tryRateLimit } from "./lib/rateLimit";

/**
 * The profile owner's private response page. Owners have no accounts: the
 * ONLY credential is the response token from their message, and it only ever
 * reaches the one request it was issued for (no request or profile id is
 * accepted from the client).
 *
 * Both functions are mutations, so lookups can be rate-limited and nothing is
 * pushed to the page by a live subscription. They return a state instead of
 * throwing, so rate-limit counters are kept and every link problem gets a safe,
 * specific explanation. Raw tokens are never logged or stored.
 */

export const OWNER_RATES = {
  open: { max: 60, windowMs: HOUR },
  respond: { max: 10, windowMs: HOUR },
  // Failed lookups across all tokens (valid links are never affected by this one).
  invalid: { max: 300, windowMs: 10 * MINUTE },
};

type LinkState = "invalid" | "expired" | "revoked" | "rate_limited" | "unavailable";
type Lookup = { state: "ok"; token: Doc<"meetingResponseTokens">; request: Doc<"meetingRequests"> } | { state: LinkState };

async function lookup(ctx: MutationCtx, raw: string, kind: "open" | "respond"): Promise<Lookup> {
  if (!tokenSecretConfigured()) return { state: "unavailable" };
  const invalid = async (): Promise<Lookup> =>
    (await tryRateLimit(ctx, "meetingToken:invalid", OWNER_RATES.invalid)) ? { state: "invalid" } : { state: "rate_limited" };
  if (!isTokenShape(raw)) return await invalid();
  const tokenHash = await hashResponseToken(raw);
  const token = await ctx.db.query("meetingResponseTokens").withIndex("by_hash", (q) => q.eq("tokenHash", tokenHash)).unique();
  if (!token) return await invalid();
  if (!(await tryRateLimit(ctx, `meetingToken:${kind}:${tokenHash.slice(0, 32)}`, OWNER_RATES[kind]))) return { state: "rate_limited" };
  if (token.revokedAt) return { state: "revoked" };
  if (token.expiresAt <= Date.now()) return { state: "expired" };
  const request = await ctx.db.get(token.requestId);
  if (!request) return { state: "invalid" };
  return { state: "ok", token, request };
}

function memberSinceMonth(ts: number) {
  const d = new Date(ts);
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}`;
}

function canRespond(token: Doc<"meetingResponseTokens">, request: Doc<"meetingRequests">, now: number) {
  return token.purpose === "respond" && request.status === "pending_owner_response" && (request.deadlineAt ?? 0) > now;
}

/** What the owner may see: their own profile name, the request, and the requester's first name and joining month. */
async function ownerView(ctx: MutationCtx, token: Doc<"meetingResponseTokens">, r: Doc<"meetingRequests">) {
  const now = Date.now();
  const [profile, subscriber, channels, availability] = await Promise.all([
    ctx.db.get(r.profileId),
    ctx.db.get(r.subscriberId),
    getOwnerChannels(ctx, r.profileId),
    getAvailabilityDoc(ctx, r.profileId),
  ]);
  const respond = canRespond(token, r, now);
  const shownAt = r.confirmedStartAt ?? r.proposedStartAt ?? r.requestedStartAt;
  return {
    locale: channels?.locale ?? "en",
    profileName: profile?.displayName ?? null,
    requester: { firstName: firstNameOf(subscriber?.name), memberSince: subscriber ? memberSinceMonth(subscriber._creationTime) : null },
    status: r.status,
    meetingType: r.meetingType,
    timezone: r.timezone,
    zoneLabel: zoneLabel(shownAt, r.timezone),
    requestedStartAt: r.requestedStartAt,
    requestedEndAt: r.requestedEndAt,
    proposedStartAt: r.proposedStartAt ?? null,
    confirmedStartAt: r.confirmedStartAt ?? null,
    message: r.optionalMessage ?? null,
    venueNote: r.venueNote ?? null,
    ownerNote: r.ownerNote ?? null,
    respondBy: respond ? (r.deadlineAt ?? null) : null,
    canRespond: respond,
    durationMinutes: Math.round((r.requestedEndAt - r.requestedStartAt) / MINUTE),
    maxAdvanceDays: rulesOf(availability).maxAdvanceDays,
  };
}

export type OwnerView = Awaited<ReturnType<typeof ownerView>>;

export const open = mutation({
  args: { token: v.string() },
  handler: async (ctx, { token: raw }) => {
    const l = await lookup(ctx, raw, "open");
    if (l.state !== "ok") return { state: l.state };
    const { token, request } = l;
    const channels = await getOwnerChannels(ctx, request.profileId);
    if (isTerminal(request.status)) return { state: "closed" as const, locale: channels?.locale ?? "en" };
    // Past the response deadline but not yet swept: the link has run out.
    if (request.status === "pending_owner_response" && token.purpose === "respond" && (request.deadlineAt ?? 0) <= Date.now()) return { state: "expired" as const };
    const view = await ownerView(ctx, token, request);
    return { state: view.canRespond ? ("ok" as const) : ("responded" as const), view };
  },
});

type RespondResult =
  | { ok: true; status: "confirmed" | "declined" | "pending_subscriber_confirmation" }
  | { ok: false; state: LinkState | "responded" | "closed" | "expired" | "slot_taken" | "invalid_input"; code?: string; message?: string };

export const respond = mutation({
  args: {
    token: v.string(),
    action: v.union(v.literal("accept"), v.literal("decline"), v.literal("propose")),
    startAt: v.optional(v.number()),
    note: v.optional(v.string()),
  },
  handler: async (ctx, a): Promise<RespondResult> => {
    const l = await lookup(ctx, a.token, "respond");
    if (l.state !== "ok") return { ok: false, state: l.state };
    const { token, request } = l;
    const now = Date.now();
    if (isTerminal(request.status)) return { ok: false, state: "closed" };
    if (token.purpose !== "respond" || request.status !== "pending_owner_response") return { ok: false, state: "responded" };
    if ((request.deadlineAt ?? 0) <= now) return { ok: false, state: "expired" };

    let note: string | undefined;
    try {
      note = cleanText(a.note, "ownerNote");
    } catch (e) {
      const data = e instanceof ConvexError ? (e.data as { code?: string; message?: string }) : {};
      return { ok: false, state: "invalid_input", code: data.code ?? "INVALID_INPUT", message: data.message };
    }
    const owner = { type: "owner" as const };
    const system = { type: "system" as const };
    const markUsed = async () => {
      await ctx.db.patch(token._id, { usedAt: now });
    };

    if (a.action === "decline") {
      await moveTo(ctx, request, "declined", owner, { action: "declined", patch: { ownerRespondedAt: now, closedReason: "owner_declined" }, metadata: { via: token.channel } });
      await markUsed();
      await queueSubscriberNotice(ctx, request._id, "declined");
      return { ok: true, status: "declined" };
    }

    // Accepting or proposing books time: re-check the member and the profile first.
    const bookable = await stillBookable(ctx, request.subscriberId, request.profileId);
    if (!bookable.ok) {
      await moveTo(ctx, request, "expired", system, { action: "expired", patch: { closedReason: bookable.reason } });
      await queueSubscriberNotice(ctx, request._id, "expired");
      return { ok: false, state: "closed" };
    }
    const rules = rulesOf(await getAvailabilityDoc(ctx, request.profileId));
    const duration = request.requestedEndAt - request.requestedStartAt;

    if (a.action === "accept") {
      if (request.requestedStartAt <= now) return { ok: false, state: "expired" };
      const interval = { start: request.requestedStartAt, end: request.requestedEndAt };
      if (await findConflict(ctx, request.profileId, interval, rules.bufferDuration, request._id)) return { ok: false, state: "slot_taken" };
      await recordDecision(ctx, request, "accepted", owner, { via: token.channel, hasNote: !!note });
      await moveTo(ctx, request, "confirmed", system, {
        from: "accepted",
        action: "confirmed",
        patch: {
          ownerRespondedAt: now,
          ownerNote: note,
          confirmedStartAt: interval.start,
          confirmedEndAt: interval.end,
          heldStartAt: interval.start,
          heldEndAt: interval.end,
          deadlineAt: interval.end + COMPLETE_AFTER_MS,
          needsAdminAssist: false,
        },
      });
      await markUsed();
      await queueSubscriberNotice(ctx, request._id, "confirmed");
      return { ok: true, status: "confirmed" };
    }

    // Propose another time.
    if (a.startAt === undefined || !Number.isInteger(a.startAt)) return { ok: false, state: "invalid_input", code: "INVALID_TIME", message: "Choose a date and time." };
    const problem = proposalProblem(rules, a.startAt, now);
    if (problem) return { ok: false, state: "invalid_input", code: "INVALID_TIME", message: problem };
    if (a.startAt === request.requestedStartAt) {
      return { ok: false, state: "invalid_input", code: "SAME_TIME", message: "That is the requested time. Choose “Accept this time” instead." };
    }
    const interval = { start: a.startAt, end: a.startAt + duration };
    if (await findConflict(ctx, request.profileId, interval, rules.bufferDuration, request._id)) {
      return { ok: false, state: "invalid_input", code: "SLOT_TAKEN", message: "That time clashes with another meeting. Please choose a different time." };
    }
    await recordDecision(ctx, request, "alternative_proposed", owner, { via: token.channel, hasNote: !!note });
    await moveTo(ctx, request, "pending_subscriber_confirmation", system, {
      from: "alternative_proposed",
      action: "proposal_sent",
      patch: {
        ownerRespondedAt: now,
        ownerNote: note,
        proposedStartAt: interval.start,
        proposedEndAt: interval.end,
        heldStartAt: interval.start,
        heldEndAt: interval.end,
        deadlineAt: waitDeadline(now, interval.start, await responseTtlMs(ctx)),
        needsAdminAssist: false,
      },
    });
    await markUsed();
    await queueSubscriberNotice(ctx, request._id, "proposed");
    return { ok: true, status: "pending_subscriber_confirmation" };
  },
});
