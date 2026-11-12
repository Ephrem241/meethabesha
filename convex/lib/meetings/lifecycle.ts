import type { Id } from "../../_generated/dataModel";
import type { MutationCtx } from "../../_generated/server";
import { moveTo } from "./booking";
import { queueOwnerUpdate, queueSubscriberNotice } from "./notify";
import { OPEN_STATUSES } from "./status";

/**
 * Profile deletion: cancels requests still in progress (the subscribers are
 * told), revokes every response link, and erases the profile's meeting
 * settings and owner channels. Closed requests keep their minimal history.
 */
export async function purgeProfileMeetings(ctx: MutationCtx, profileId: Id<"profiles">, adminId: Id<"users">) {
  const now = Date.now();
  const requests = await ctx.db.query("meetingRequests").withIndex("by_profile", (q) => q.eq("profileId", profileId)).collect();
  for (const r of requests) {
    if (OPEN_STATUSES.includes(r.status)) {
      await moveTo(ctx, r, "cancelled_by_admin", { type: "admin", id: adminId }, { action: "cancelled_by_admin", patch: { closedReason: "profile_deleted" }, metadata: { reason: "profile_deleted" } });
      await queueSubscriberNotice(ctx, r._id, "cancelled_by_admin");
    }
    for (const t of await ctx.db.query("meetingResponseTokens").withIndex("by_request", (q) => q.eq("requestId", r._id)).collect()) {
      if (!t.revokedAt) await ctx.db.patch(t._id, { revokedAt: now });
    }
  }
  for (const table of ["meetingAvailability", "meetingOwnerChannels"] as const) {
    const rows = await ctx.db.query(table).withIndex("by_profile", (q) => q.eq("profileId", profileId)).collect();
    for (const row of rows) await ctx.db.delete(row._id);
  }
  for (const row of await ctx.db.query("meetingOwnerLinkTokens").withIndex("by_profile", (q) => q.eq("profileId", profileId)).collect()) {
    await ctx.db.delete(row._id);
  }
  return { cancelled: requests.filter((r) => OPEN_STATUSES.includes(r.status)).length };
}

/**
 * Account closure: cancels the member's requests in progress (owners who were
 * reached are told) and clears the free text of all of their requests.
 */
export async function closeSubscriberMeetings(ctx: MutationCtx, userId: Id<"users">) {
  const requests = await ctx.db.query("meetingRequests").withIndex("by_subscriber", (q) => q.eq("subscriberId", userId)).collect();
  let cancelled = 0;
  for (const r of requests) {
    if (OPEN_STATUSES.includes(r.status)) {
      await moveTo(ctx, r, "cancelled_by_subscriber", { type: "subscriber", id: userId }, { action: "cancelled", patch: { closedReason: "account_closed" } });
      await queueOwnerUpdate(ctx, r._id, "cancelled");
      cancelled++;
    }
    if (r.optionalMessage || r.venueNote || r.ownerNote) {
      await ctx.db.patch(r._id, { optionalMessage: undefined, venueNote: undefined, ownerNote: undefined });
    }
  }
  return { cancelled, requests: requests.length };
}
