import type { Doc, Id } from "../../_generated/dataModel";
import type { MutationCtx, QueryCtx } from "../../_generated/server";
import { getSettings } from "../settings";
import type { MeetingActorType, MeetingStatus } from "../validators";
import { DEFAULT_RULES, MAX_BUFFER_MINUTES, MAX_SLOT_MINUTES, overlapsWithBuffer, type AvailabilityRules, type Interval } from "./availability";
import { assertTransition, holdsSlot, isTerminal, OPEN_STATUSES, TRANSIENT_STATUSES } from "./status";
import { DEFAULT_TIMEZONE, HOUR, MINUTE } from "./time";

/**
 * Database helpers for meeting requests: booking rules, slot conflicts,
 * deadlines, the audit trail and validated status changes.
 *
 * Double booking: every booking decision (owner accept, subscriber confirming a
 * proposal, owner proposing a time) reads the profile's held intervals through
 * the `by_profile_held` index range that a conflicting booking would have to be
 * written into, inside the same mutation that writes the hold. Convex mutations
 * are serializable, so two overlapping decisions can never both commit: the
 * later one is retried and then sees the conflict.
 */

export const COMPLETE_AFTER_MS = 2 * HOUR;
/** Owners must answer at least this long before the meeting would start. */
export const RESPONSE_CUTOFF_MS = HOUR;

export async function getAvailabilityDoc(ctx: QueryCtx, profileId: Id<"profiles">) {
  return await ctx.db
    .query("meetingAvailability")
    .withIndex("by_profile", (q) => q.eq("profileId", profileId))
    .unique();
}

export function rulesOf(doc: Doc<"meetingAvailability"> | null): AvailabilityRules {
  if (!doc) return { ...DEFAULT_RULES, timezone: DEFAULT_TIMEZONE };
  return {
    timezone: doc.timezone,
    weeklyAvailability: doc.weeklyAvailability,
    blockedDates: doc.blockedDates,
    slotDuration: doc.slotDuration,
    bufferDuration: doc.bufferDuration,
    minNoticeHours: doc.minNoticeHours,
    maxAdvanceDays: doc.maxAdvanceDays,
    allowedTypes: doc.allowedTypes,
  };
}

/** Intervals held on the profile's calendar that could overlap [from, to) once buffers are applied. */
export async function heldIntervals(
  ctx: QueryCtx,
  profileId: Id<"profiles">,
  from: number,
  to: number,
  excludeId?: Id<"meetingRequests">,
): Promise<(Interval & { id: Id<"meetingRequests"> })[]> {
  const rows = await ctx.db
    .query("meetingRequests")
    .withIndex("by_profile_held", (q) =>
      q
        .eq("profileId", profileId)
        .gt("heldStartAt", from - (MAX_SLOT_MINUTES + MAX_BUFFER_MINUTES) * MINUTE)
        .lt("heldStartAt", to + MAX_BUFFER_MINUTES * MINUTE),
    )
    .collect();
  return rows
    .filter((r) => r._id !== excludeId && holdsSlot(r.status) && r.heldStartAt !== undefined && r.heldEndAt !== undefined)
    .map((r) => ({ start: r.heldStartAt!, end: r.heldEndAt!, id: r._id }));
}

/** The held interval that `interval` would collide with (with the profile's buffer), or null. */
export async function findConflict(
  ctx: QueryCtx,
  profileId: Id<"profiles">,
  interval: Interval,
  bufferMinutes: number,
  excludeId?: Id<"meetingRequests">,
) {
  const held = await heldIntervals(ctx, profileId, interval.start, interval.end, excludeId);
  return held.find((h) => overlapsWithBuffer(interval, h, bufferMinutes * MINUTE)) ?? null;
}

/** The subscriber's in-progress request for a profile, if any. */
export async function activeRequestFor(ctx: QueryCtx, subscriberId: Id<"users">, profileId: Id<"profiles">) {
  const rows = await ctx.db
    .query("meetingRequests")
    .withIndex("by_subscriber_profile", (q) => q.eq("subscriberId", subscriberId).eq("profileId", profileId))
    .collect();
  return rows.find((r) => OPEN_STATUSES.includes(r.status)) ?? null;
}

export async function responseTtlMs(ctx: QueryCtx) {
  return (await getSettings(ctx)).meetingResponseTtlHours * HOUR;
}

/** When a wait for someone's answer ends: the response time, or an hour before the meeting, whichever is first. */
export function waitDeadline(now: number, startAt: number, ttlMs: number) {
  return Math.min(now + ttlMs, startAt - RESPONSE_CUTOFF_MS);
}

export type SafeMetadata = Record<string, string | number | boolean | null>;

export async function logMeetingEvent(
  ctx: MutationCtx,
  e: {
    requestId: Id<"meetingRequests">;
    actorType: MeetingActorType;
    actorId?: Id<"users">;
    action: string;
    fromStatus?: MeetingStatus;
    toStatus?: MeetingStatus;
    metadata?: SafeMetadata;
  },
) {
  await ctx.db.insert("meetingAuditLogs", {
    requestId: e.requestId,
    actorType: e.actorType,
    actorId: e.actorId,
    action: e.action,
    fromStatus: e.fromStatus,
    toStatus: e.toStatus,
    timestamp: Date.now(),
    safeMetadata: e.metadata,
  });
}

export type Actor = { type: MeetingActorType; id?: Id<"users"> };

/**
 * Records an owner decision that is not stored as a status (`accepted`,
 * `alternative_proposed`). Validates the transition and writes the history entry.
 */
export async function recordDecision(ctx: MutationCtx, req: Doc<"meetingRequests">, decision: MeetingStatus, actor: Actor, metadata?: SafeMetadata) {
  if (!TRANSIENT_STATUSES.includes(decision)) throw new Error(`not a decision status: ${decision}`);
  assertTransition(req.status, decision, actor.type);
  await logMeetingEvent(ctx, { requestId: req._id, actorType: actor.type, actorId: actor.id, action: decision, fromStatus: req.status, toStatus: decision, metadata });
}

/**
 * Moves a request to `to` after validating the transition (from `from`, by
 * default its stored status). Clears the calendar hold unless the new status
 * holds a slot, stamps closure for terminal statuses, and writes the history.
 */
export async function moveTo(
  ctx: MutationCtx,
  req: Doc<"meetingRequests">,
  to: MeetingStatus,
  actor: Actor,
  opts: { action: string; from?: MeetingStatus; patch?: Partial<Doc<"meetingRequests">>; metadata?: SafeMetadata },
): Promise<Doc<"meetingRequests">> {
  const from = opts.from ?? req.status;
  assertTransition(from, to, actor.type);
  const now = Date.now();
  const patch: Partial<Doc<"meetingRequests">> = { ...opts.patch, status: to, updatedAt: now };
  if (!holdsSlot(to)) {
    patch.heldStartAt = undefined;
    patch.heldEndAt = undefined;
  }
  if (isTerminal(to)) {
    patch.closedAt = now;
    patch.deadlineAt = undefined;
  }
  await ctx.db.patch(req._id, patch);
  await logMeetingEvent(ctx, { requestId: req._id, actorType: actor.type, actorId: actor.id, action: opts.action, fromStatus: from, toStatus: to, metadata: opts.metadata });
  return (await ctx.db.get(req._id))!;
}
