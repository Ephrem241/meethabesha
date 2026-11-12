import { ConvexError, v } from "convex/values";
import { internalMutation, internalQuery, mutation, query } from "./_generated/server";
import { getViewer, requireUser } from "./lib/permissions";
import { isValidEndpoint, isValidKey, PUSH_SUBSCRIBE_RATE, pushConfigured } from "./lib/push";
import { enforceRateLimit } from "./lib/rateLimit";

/** Public VAPID key for `pushManager.subscribe`, or null when push isn't configured. */
export const pushConfig = query({
  args: {},
  handler: async () => ({ publicKey: pushConfigured() ? process.env.VAPID_PUBLIC_KEY! : null }),
});

/** Whether this endpoint (this device) is registered for the signed-in user. */
export const myPushStatus = query({
  args: { endpoint: v.optional(v.string()) },
  handler: async (ctx, args) => {
    const viewer = await getViewer(ctx);
    if (!viewer || !args.endpoint) return { subscribed: false };
    const row = await ctx.db.query("pushSubscriptions").withIndex("by_endpoint", (q) => q.eq("endpoint", args.endpoint!)).first();
    return { subscribed: !!row && row.userId === viewer._id };
  },
});

/** Saves (or moves to this user) a browser push subscription. */
export const savePushSubscription = mutation({
  args: { endpoint: v.string(), p256dh: v.string(), auth: v.string() },
  handler: async (ctx, args) => {
    const user = await requireUser(ctx);
    if (!isValidEndpoint(args.endpoint) || !isValidKey(args.p256dh, 200) || !isValidKey(args.auth, 64)) {
      throw new ConvexError({ code: "INVALID_SUBSCRIPTION", message: "This browser returned an invalid push subscription." });
    }
    await enforceRateLimit(ctx, `pushSub:${user._id}`, PUSH_SUBSCRIBE_RATE);
    const existing = await ctx.db.query("pushSubscriptions").withIndex("by_endpoint", (q) => q.eq("endpoint", args.endpoint)).collect();
    // One row per endpoint: a device signed into another account now belongs to this one.
    for (const r of existing.slice(1)) await ctx.db.delete(r._id);
    const now = Date.now();
    if (existing[0]) {
      await ctx.db.patch(existing[0]._id, { userId: user._id, p256dh: args.p256dh, auth: args.auth, failures: 0 });
      return existing[0]._id;
    }
    return await ctx.db.insert("pushSubscriptions", { userId: user._id, endpoint: args.endpoint, p256dh: args.p256dh, auth: args.auth, createdAt: now, failures: 0 });
  },
});

/** Removes this device's subscription (turning push off, or signing out). */
export const removePushSubscription = mutation({
  args: { endpoint: v.string() },
  handler: async (ctx, args) => {
    const user = await requireUser(ctx);
    const rows = await ctx.db.query("pushSubscriptions").withIndex("by_endpoint", (q) => q.eq("endpoint", args.endpoint)).collect();
    for (const r of rows) if (r.userId === user._id) await ctx.db.delete(r._id);
  },
});

// ---------- Internal (used by pushSend.ts) ----------

export const subscriptionsFor = internalQuery({
  args: { conversationId: v.id("profileInquiries") },
  handler: async (ctx, a) => {
    const conv = await ctx.db.get(a.conversationId);
    if (!conv) return [];
    const member = await ctx.db.get(conv.userId);
    if (!member || (member.status ?? "active") !== "active") return [];
    const rows = await ctx.db.query("pushSubscriptions").withIndex("by_user", (q) => q.eq("userId", conv.userId)).collect();
    return rows.map((r) => ({ _id: r._id, endpoint: r.endpoint, p256dh: r.p256dh, auth: r.auth }));
  },
});

/** Devices of the subscriber who owns a meeting request (active accounts only). */
export const subscriptionsForMeeting = internalQuery({
  args: { requestId: v.id("meetingRequests") },
  handler: async (ctx, a) => {
    const req = await ctx.db.get(a.requestId);
    if (!req) return [];
    const member = await ctx.db.get(req.subscriberId);
    if (!member || (member.status ?? "active") !== "active") return [];
    const rows = await ctx.db.query("pushSubscriptions").withIndex("by_user", (q) => q.eq("userId", req.subscriberId)).collect();
    return rows.map((r) => ({ _id: r._id, endpoint: r.endpoint, p256dh: r.p256dh, auth: r.auth }));
  },
});

export const recordResult = internalMutation({
  args: { id: v.id("pushSubscriptions"), ok: v.boolean(), gone: v.boolean() },
  handler: async (ctx, a) => {
    const row = await ctx.db.get(a.id);
    if (!row) return;
    // Expired subscriptions, or ones that keep failing, are dropped.
    if (a.gone || (!a.ok && row.failures >= 4)) return await ctx.db.delete(row._id);
    await ctx.db.patch(row._id, a.ok ? { lastSentAt: Date.now(), failures: 0 } : { failures: row.failures + 1 });
  },
});
