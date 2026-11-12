"use node";

import { v } from "convex/values";
import webpush from "web-push";
import { internal } from "./_generated/api";
import type { Id } from "./_generated/dataModel";
import { internalAction, type ActionCtx } from "./_generated/server";
import { inquiryReplyPayload, meetingUpdatePayload, pushConfigured, type PushPayload } from "./lib/push";

/**
 * Web push. Payloads are generic (fixed title and body plus a same-origin
 * path): no message text, names or contact details. A no-op when the VAPID
 * keys are not configured.
 */

type Sub = { _id: Id<"pushSubscriptions">; endpoint: string; p256dh: string; auth: string };

async function sendToAll(ctx: ActionCtx, subs: Sub[], payload: PushPayload) {
  if (!subs.length) return { sent: 0 };
  webpush.setVapidDetails(
    process.env.VAPID_SUBJECT ?? `mailto:${process.env.EMAIL_FROM?.match(/<([^>]+)>/)?.[1] ?? "support@example.com"}`,
    process.env.VAPID_PUBLIC_KEY!,
    process.env.VAPID_PRIVATE_KEY!,
  );
  const body = JSON.stringify(payload);
  let sent = 0;
  for (const s of subs) {
    try {
      await webpush.sendNotification({ endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } }, body, { TTL: 60 * 60 * 24, urgency: "normal" });
      sent++;
      await ctx.runMutation(internal.push.recordResult, { id: s._id, ok: true, gone: false });
    } catch (err) {
      const status = (err as { statusCode?: number }).statusCode;
      await ctx.runMutation(internal.push.recordResult, { id: s._id, ok: false, gone: status === 404 || status === 410 });
    }
  }
  return { sent };
}

/** "New concierge reply" to every device of the conversation's member. */
export const notifyInquiryReply = internalAction({
  args: { conversationId: v.id("profileInquiries") },
  handler: async (ctx, a): Promise<{ sent: number }> => {
    if (!pushConfigured()) return { sent: 0 };
    const subs = await ctx.runQuery(internal.push.subscriptionsFor, a);
    return await sendToAll(ctx, subs, inquiryReplyPayload(a.conversationId));
  },
});

/** "Meeting request update" to every device of the request's subscriber. */
export const notifyMeetingUpdate = internalAction({
  args: { requestId: v.id("meetingRequests") },
  handler: async (ctx, a): Promise<{ sent: number }> => {
    if (!pushConfigured()) return { sent: 0 };
    const subs = await ctx.runQuery(internal.push.subscriptionsForMeeting, a);
    return await sendToAll(ctx, subs, meetingUpdatePayload(a.requestId));
  },
});
