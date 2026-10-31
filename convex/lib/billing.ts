import type { Doc } from "../_generated/dataModel";
import type { MutationCtx } from "../_generated/server";
import { logAudit } from "./audit";
import { addInterval } from "./dates";
import { getSettings } from "./settings";

export function sameAmount(a: number, b: number) {
  return Math.round(a * 100) === Math.round(b * 100);
}

/**
 * Activates (or renews / changes) a subscription for a VERIFIED payment.
 * Must only be called from `applyVerification`, inside the same transaction
 * that marks the payment processed, so it runs at most once per payment.
 *
 * Billing-cycle policy: every successful payment starts a fresh period from
 * now with the plan's full allowance. Any currently active subscription is
 * marked "replaced". Unused credits are dropped unless the `creditsRollover`
 * setting is enabled.
 */
export async function activateSubscriptionForPayment(ctx: MutationCtx, payment: Doc<"payments">) {
  const now = Date.now();
  const settings = await getSettings(ctx);
  const plan = await ctx.db.get(payment.planId);

  let rollover = 0;
  const active = await ctx.db
    .query("subscriptions")
    .withIndex("by_user_status", (q) => q.eq("userId", payment.userId).eq("status", "active"))
    .collect();
  for (const s of active) {
    if (settings.creditsRollover && s.currentPeriodEnd > now) {
      const c = await ctx.db
        .query("contactCredits")
        .withIndex("by_subscription", (q) => q.eq("subscriptionId", s._id))
        .unique();
      rollover += c?.remainingCredits ?? 0;
    }
    await ctx.db.patch(s._id, { status: s.currentPeriodEnd > now ? "replaced" : "expired", updatedAt: now });
  }

  const periodEnd = addInterval(now, payment.planSnapshot.billingInterval);
  const subscriptionId = await ctx.db.insert("subscriptions", {
    userId: payment.userId,
    planId: payment.planId,
    planCode: payment.planCode,
    planName: plan?.name ?? payment.planSnapshot.name,
    status: "active",
    startDate: now,
    currentPeriodStart: now,
    currentPeriodEnd: periodEnd,
    renewalDate: periodEnd,
    paymentProvider: payment.provider,
    lastPaymentId: payment._id,
    advancedFilters: payment.planSnapshot.advancedFilters,
    updatedAt: now,
  });
  const total = payment.planSnapshot.contactAllowance + rollover;
  await ctx.db.insert("contactCredits", {
    userId: payment.userId,
    subscriptionId,
    totalCredits: total,
    usedCredits: 0,
    remainingCredits: total,
    periodStart: now,
    periodEnd,
    updatedAt: now,
  });
  await logAudit(ctx, {
    action: "subscription.activated",
    targetType: "subscription",
    targetId: subscriptionId,
    metadata: { userId: payment.userId, planCode: payment.planCode, paymentReference: payment.reference, credits: total, rollover },
  });
  return subscriptionId;
}
