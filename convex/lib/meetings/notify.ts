import { internal } from "../../_generated/api";
import type { Doc, Id } from "../../_generated/dataModel";
import type { MutationCtx, QueryCtx } from "../../_generated/server";
import { pushConfigured } from "../push";
import { botConfigured } from "../telegram/api";
import type { MeetingChannel } from "../validators";
import { maskNumber, whatsappSendConfigured, type WhatsAppTemplateKind } from "../whatsapp";
import { logMeetingEvent } from "./booking";

/**
 * Queues meeting notifications from inside mutations. Owner notifications get
 * one `meetingNotifications` row per channel, each delivered and retried on its
 * own by `meetingNotify.deliver`, so a WhatsApp failure never holds up Telegram
 * and vice versa. Subscriber notices reuse the existing channels (in-app badge,
 * linked Telegram, web push, email) and are best-effort.
 *
 * Nothing queued here contains a token: links are minted at send time.
 */

export type OwnerUpdateEvent = "confirmed" | "cancelled" | "proposal_rejected" | "expired" | "cancelled_by_admin";
export type SubscriberEvent = "confirmed" | "declined" | "proposed" | "cancelled_by_admin" | "expired" | "proposal_rejected";

export const OWNER_CHANNELS: readonly MeetingChannel[] = ["whatsapp", "telegram"];

export async function getOwnerChannels(ctx: QueryCtx, profileId: Id<"profiles">) {
  return await ctx.db
    .query("meetingOwnerChannels")
    .withIndex("by_profile", (q) => q.eq("profileId", profileId))
    .unique();
}

export type ChannelState = { deliverable: boolean; reason: string | null; destination: string | null };

/** Whether a channel can be used for an owner right now, and why not. */
export function channelState(doc: Doc<"meetingOwnerChannels"> | null, channel: MeetingChannel, kind: WhatsAppTemplateKind): ChannelState {
  if (channel === "whatsapp") {
    if (!doc?.whatsappNumber) return { deliverable: false, reason: "not_set_up", destination: null };
    const destination = maskNumber(doc.whatsappNumber);
    if (doc.whatsappOptOutAt) return { deliverable: false, reason: "opted_out", destination };
    if (!doc.whatsappOptInAt) return { deliverable: false, reason: "no_opt_in", destination };
    if (!whatsappSendConfigured(kind)) return { deliverable: false, reason: "not_configured", destination };
    return { deliverable: true, reason: null, destination };
  }
  if (!doc?.telegramChatId) return { deliverable: false, reason: "not_linked", destination: null };
  const destination = `Telegram chat •••${doc.telegramChatId.slice(-3)}`;
  if (doc.telegramOptOutAt) return { deliverable: false, reason: "opted_out", destination };
  if (doc.telegramBlockedAt) return { deliverable: false, reason: "blocked", destination };
  if (!botConfigured()) return { deliverable: false, reason: "not_configured", destination };
  return { deliverable: true, reason: null, destination };
}

/** Inserts one row per channel and schedules delivery of the usable ones. Returns how many were queued. */
async function queueOwner(ctx: MutationCtx, req: Doc<"meetingRequests">, kind: "new_request" | "update", event?: OwnerUpdateEvent) {
  const doc = await getOwnerChannels(ctx, req.profileId);
  const now = Date.now();
  let queued = 0;
  for (const channel of OWNER_CHANNELS) {
    const st = channelState(doc, channel, kind);
    // Updates only go where the owner can actually be reached; new requests record every channel for the admin view.
    if (!st.deliverable && kind === "update") continue;
    const notificationId = await ctx.db.insert("meetingNotifications", {
      requestId: req._id,
      channel,
      kind,
      event,
      destinationReference: st.destination ?? "not set up",
      status: st.deliverable ? "pending" : "skipped",
      attempts: 0,
      lastError: st.deliverable ? undefined : (st.reason ?? undefined),
      createdAt: now,
      updatedAt: now,
    });
    if (st.deliverable) {
      await ctx.scheduler.runAfter(0, internal.meetingNotify.deliver, { notificationId });
      queued++;
    }
  }
  return queued;
}

export async function flagAdminAssist(ctx: MutationCtx, req: Doc<"meetingRequests">, reason: string) {
  if (req.needsAdminAssist || req.status !== "pending_owner_response") return;
  await ctx.db.patch(req._id, { needsAdminAssist: true, updatedAt: Date.now() });
  await logMeetingEvent(ctx, { requestId: req._id, actorType: "system", action: "admin_assist_needed", metadata: { reason } });
}

/** Flags the request for an admin when every owner invitation has failed or was skipped. */
export async function flagIfUnreachable(ctx: MutationCtx, requestId: Id<"meetingRequests">) {
  const req = await ctx.db.get(requestId);
  if (!req) return;
  const rows = (await ctx.db.query("meetingNotifications").withIndex("by_request", (q) => q.eq("requestId", requestId)).collect()).filter(
    (n) => n.kind === "new_request",
  );
  if (rows.length && rows.every((n) => n.status === "failed" || n.status === "skipped")) await flagAdminAssist(ctx, req, "all_channels_failed");
}

/** New request: a private response link to the owner on every verified channel. Flags the request for an admin if none. */
export async function queueOwnerInvitations(ctx: MutationCtx, requestId: Id<"meetingRequests">) {
  const req = (await ctx.db.get(requestId))!;
  const queued = await queueOwner(ctx, req, "new_request");
  if (queued === 0) await flagAdminAssist(ctx, req, "no_verified_channel");
  return queued;
}

/**
 * Status update for an owner who was actually reached about this request
 * (a sent or delivered invitation, or an admin's manual link).
 */
export async function queueOwnerUpdate(ctx: MutationCtx, requestId: Id<"meetingRequests">, event: OwnerUpdateEvent) {
  const req = await ctx.db.get(requestId);
  if (!req) return 0;
  const notes = await ctx.db.query("meetingNotifications").withIndex("by_request", (q) => q.eq("requestId", requestId)).collect();
  const reached = notes.some((n) => n.kind === "new_request" && (n.status === "sent" || n.status === "delivered"));
  const manual = (await ctx.db.query("meetingResponseTokens").withIndex("by_request", (q) => q.eq("requestId", requestId)).collect()).some((tk) => tk.channel === "manual");
  if (!reached && !manual) return 0;
  return await queueOwner(ctx, req, "update", event);
}

/**
 * Tells the subscriber about a change: the in-app badge (unless it was their
 * own action), then linked Telegram, email and web push in the background.
 */
export async function queueSubscriberNotice(ctx: MutationCtx, requestId: Id<"meetingRequests">, event: SubscriberEvent, opts: { ownAction?: boolean } = {}) {
  const req = await ctx.db.get(requestId);
  if (!req) return;
  if (!opts.ownAction) await ctx.db.patch(requestId, { subscriberUnread: true });
  await ctx.scheduler.runAfter(0, internal.meetingNotify.notifySubscriber, { requestId, event });
  if (!opts.ownAction && pushConfigured()) await ctx.scheduler.runAfter(0, internal.pushSend.notifyMeetingUpdate, { requestId });
}
