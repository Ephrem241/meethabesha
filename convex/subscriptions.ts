import { ConvexError, v } from "convex/values";
import { internalMutation, mutation, query } from "./_generated/server";
import { subscriptionTier } from "./lib/access";
import { logAudit } from "./lib/audit";
import { requirePermission, requireUser } from "./lib/permissions";
import { getActiveSubscription, getCreditsForSubscription } from "./lib/subscriptions";
import { accessibleCategories } from "./lib/tiers";
import { subscriptionStatus } from "./lib/validators";
import { accountLabel } from "./lib/username";

const DAY_MS = 24 * 60 * 60 * 1000;

export const mine = query({
  args: {},
  handler: async (ctx) => {
    const user = await requireUser(ctx);
    const now = Date.now();
    const active = await getActiveSubscription(ctx, user._id, now);
    const credits = active ? await getCreditsForSubscription(ctx, active._id) : null;
    const tier = active ? await subscriptionTier(ctx, active) : null;
    const history = await ctx.db.query("subscriptions").withIndex("by_user", (q) => q.eq("userId", user._id)).order("desc").take(50);
    return {
      current: active
        ? {
            _id: active._id,
            planId: active.planId,
            planName: active.planName,
            planCode: active.planCode,
            tier,
            accessibleCategories: accessibleCategories(tier),
            status: active.status,
            startDate: active.startDate,
            currentPeriodStart: active.currentPeriodStart,
            currentPeriodEnd: active.currentPeriodEnd,
            renewalDate: active.renewalDate,
            totalCredits: credits?.totalCredits ?? 0,
            usedCredits: credits?.usedCredits ?? 0,
            remainingCredits: credits?.remainingCredits ?? 0,
          }
        : null,
      history: await Promise.all(
        history.map(async (s) => ({
          _id: s._id,
          planName: s.planName,
          tier: await subscriptionTier(ctx, s),
          // Subscriptions past their end date read as expired even before the cron runs.
          status: s.status === "active" && s.currentPeriodEnd <= now ? ("expired" as const) : s.status,
          currentPeriodStart: s.currentPeriodStart,
          currentPeriodEnd: s.currentPeriodEnd,
          cancelledAt: s.cancelledAt ?? null,
        })),
      ),
    };
  },
});

/**
 * Cancels immediately. Per platform rules a cancelled subscription cannot
 * authorize further unlocks, so remaining credits are forfeited. Payments are
 * not automatically refunded.
 */
export const cancelMine = mutation({
  args: { subscriptionId: v.id("subscriptions") },
  handler: async (ctx, args) => {
    const user = await requireUser(ctx);
    const sub = await ctx.db.get(args.subscriptionId);
    if (!sub || sub.userId !== user._id) throw new ConvexError("Subscription not found.");
    if (sub.status !== "active") throw new ConvexError("This subscription is not active.");
    const now = Date.now();
    await ctx.db.patch(sub._id, { status: "cancelled", cancelledAt: now, cancelReason: "customer_request", updatedAt: now });
    await logAudit(ctx, { adminId: user._id, action: "subscription.cancelled_by_customer", targetType: "subscription", targetId: sub._id });
  },
});

export const adminList = query({
  args: { status: v.optional(subscriptionStatus) },
  handler: async (ctx, args) => {
    await requirePermission(ctx, "subscriptions.read");
    const now = Date.now();
    const rows = args.status
      ? await ctx.db.query("subscriptions").withIndex("by_status_end", (q) => q.eq("status", args.status!)).order("desc").take(300)
      : await ctx.db.query("subscriptions").order("desc").take(300);
    return await Promise.all(
      rows.map(async (s) => {
        const [u, c, tier] = await Promise.all([ctx.db.get(s.userId), getCreditsForSubscription(ctx, s._id), subscriptionTier(ctx, s)]);
        const live = s.status === "active" && s.currentPeriodEnd > now;
        return {
          _id: s._id,
          userId: s.userId,
          customerEmail: accountLabel(u),
          customerName: u?.name ?? null,
          planName: s.planName,
          tier,
          status: s.status === "active" && !live ? ("expired" as const) : s.status,
          canExtend: live,
          startDate: s.startDate,
          currentPeriodEnd: s.currentPeriodEnd,
          totalCredits: c?.totalCredits ?? 0,
          usedCredits: c?.usedCredits ?? 0,
          remainingCredits: c?.remainingCredits ?? 0,
          cancelReason: s.cancelReason ?? null,
          paymentProvider: s.paymentProvider,
        };
      }),
    );
  },
});

export const adminCancel = mutation({
  args: { subscriptionId: v.id("subscriptions"), reason: v.string() },
  handler: async (ctx, args) => {
    const admin = await requirePermission(ctx, "subscriptions.manage");
    const sub = await ctx.db.get(args.subscriptionId);
    if (!sub) throw new ConvexError("Subscription not found.");
    if (sub.status !== "active") throw new ConvexError("This subscription is not active.");
    const reason = args.reason.trim();
    if (reason.length < 3) throw new ConvexError("Please give a reason.");
    const now = Date.now();
    await ctx.db.patch(sub._id, { status: "cancelled", cancelledAt: now, cancelReason: reason.slice(0, 300), updatedAt: now });
    await logAudit(ctx, { adminId: admin._id, action: "subscription.cancelled_by_admin", targetType: "subscription", targetId: sub._id, metadata: { reason } });
  },
});

/**
 * Extends an active subscription by whole days (goodwill, service outage, a
 * manual renewal agreed with the customer). The contact allowance is not
 * changed; use credit adjustments for that.
 */
export const adminExtend = mutation({
  args: { subscriptionId: v.id("subscriptions"), days: v.number(), reason: v.string() },
  handler: async (ctx, args) => {
    const admin = await requirePermission(ctx, "subscriptions.manage");
    if (!Number.isInteger(args.days) || args.days < 1 || args.days > 90) throw new ConvexError("Extend by 1–90 whole days.");
    const reason = args.reason.trim();
    if (reason.length < 3) throw new ConvexError("Please give a reason.");
    const sub = await ctx.db.get(args.subscriptionId);
    const now = Date.now();
    if (!sub || sub.status !== "active" || sub.currentPeriodEnd <= now) throw new ConvexError("Only active subscriptions can be extended.");
    const periodEnd = sub.currentPeriodEnd + args.days * DAY_MS;
    await ctx.db.patch(sub._id, { currentPeriodEnd: periodEnd, renewalDate: periodEnd, updatedAt: now });
    const credits = await getCreditsForSubscription(ctx, sub._id);
    if (credits) await ctx.db.patch(credits._id, { periodEnd, updatedAt: now });
    await logAudit(ctx, {
      adminId: admin._id,
      action: "subscription.extended",
      targetType: "subscription",
      targetId: sub._id,
      metadata: { days: args.days, from: sub.currentPeriodEnd, to: periodEnd, reason: reason.slice(0, 300) },
    });
  },
});

/** Cron: mark subscriptions past their period end as expired. */
export const expireDue = internalMutation({
  args: {},
  handler: async (ctx) => {
    const now = Date.now();
    const due = await ctx.db
      .query("subscriptions")
      .withIndex("by_status_end", (q) => q.eq("status", "active").lte("currentPeriodEnd", now))
      .take(500);
    for (const s of due) await ctx.db.patch(s._id, { status: "expired", updatedAt: now });
    return due.length;
  },
});
