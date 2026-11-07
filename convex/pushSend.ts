"use node";

import { v } from "convex/values";
import webpush from "web-push";
import { internal } from "./_generated/api";
import { internalAction } from "./_generated/server";
import { inquiryReplyPayload, pushConfigured } from "./lib/push";

/**
 * Sends a generic "new concierge reply" push to every device of the
 * conversation's member. No message text is ever included. A no-op when the
 * VAPID keys are not configured.
 */
export const notifyInquiryReply = internalAction({
  args: { conversationId: v.id("profileInquiries") },
  handler: async (ctx, a) => {
    if (!pushConfigured()) return { sent: 0 };
    const subs = await ctx.runQuery(internal.push.subscriptionsFor, a);
    if (!subs.length) return { sent: 0 };
    webpush.setVapidDetails(
      process.env.VAPID_SUBJECT ?? `mailto:${process.env.EMAIL_FROM?.match(/<([^>]+)>/)?.[1] ?? "support@example.com"}`,
      process.env.VAPID_PUBLIC_KEY!,
      process.env.VAPID_PRIVATE_KEY!,
    );
    const payload = JSON.stringify(inquiryReplyPayload(a.conversationId));
    let sent = 0;
    for (const s of subs) {
      try {
        await webpush.sendNotification({ endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } }, payload, { TTL: 60 * 60 * 24, urgency: "normal" });
        sent++;
        await ctx.runMutation(internal.push.recordResult, { id: s._id, ok: true, gone: false });
      } catch (err) {
        const status = (err as { statusCode?: number }).statusCode;
        await ctx.runMutation(internal.push.recordResult, { id: s._id, ok: false, gone: status === 404 || status === 410 });
      }
    }
    return { sent };
  },
});
