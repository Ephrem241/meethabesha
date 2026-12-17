import { internal } from "../_generated/api";
import type { Doc } from "../_generated/dataModel";
import type { MutationCtx } from "../_generated/server";
import { planTierOf, subscriptionTier } from "./access";
import { logAudit } from "./audit";
import { addInterval } from "./dates";
import { getSettings } from "./settings";
import { parseTier } from "./tiers";

export function sameAmount(a: number, b: number) {
  return Math.round(a * 100) === Math.round(b * 100);
}

/**
 * Activates (or renews / changes) a subscription for a VERIFIED payment.
 * Must only be called from `payments.approve` (manual proof approved by staff)
 * or `telegramPayments.processSuccessfulPayment` (Telegram Stars payment
 * confirmed by Telegram's authenticated webhook), inside the same transaction
 * that marks the payment processed, so it runs at most once per payment.
 *
 * Billing-cycle policy:
 *  - Every successful payment creates a new subscription with the plan's full
 *    contact allowance, and any currently active subscription is marked
 *    "replaced". Unused credits are dropped unless `creditsRollover` is on.
 *  - Renewing the SAME tier while still active extends from the current end
 *    date, so paying early never loses days.
 *  - Upgrading or downgrading starts the new tier immediately for a full period.
 */
export async function activateSubscriptionForPayment(ctx: MutationCtx, payment: Doc<"payments">) {
  const now = Date.now();
  const settings = await getSettings(ctx);
  const plan = await ctx.db.get(payment.planId);
  const tier = payment.planSnapshot.tier ?? planTierOf(plan) ?? parseTier(payment.planCode) ?? undefined;

  let rollover = 0;
  let extendFrom = now;
  const active = await ctx.db
    .query("subscriptions")
    .withIndex("by_user_status", (q) => q.eq("userId", payment.userId).eq("status", "active"))
    .collect();
  for (const s of active) {
    const live = s.currentPeriodEnd > now;
    if (live && settings.creditsRollover) {
      const c = await ctx.db
        .query("contactCredits")
        .withIndex("by_subscription", (q) => q.eq("subscriptionId", s._id))
        .unique();
      rollover += c?.remainingCredits ?? 0;
    }
    if (live && tier && (await subscriptionTier(ctx, s)) === tier) {
      extendFrom = Math.max(extendFrom, s.currentPeriodEnd);
    }
    await ctx.db.patch(s._id, { status: live ? "replaced" : "expired", updatedAt: now });
  }

  const periodEnd = addInterval(extendFrom, payment.planSnapshot.billingInterval);
  const subscriptionId = await ctx.db.insert("subscriptions", {
    userId: payment.userId,
    planId: payment.planId,
    planCode: payment.planCode,
    planName: plan?.name ?? payment.planSnapshot.name,
    tier,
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
    metadata: {
      userId: payment.userId,
      planCode: payment.planCode,
      tier: tier ?? null,
      paymentReference: payment.reference,
      credits: total,
      rollover,
      extendedFromPreviousEnd: extendFrom > now,
    },
  });
  await ctx.scheduler.runAfter(0, internal.telegram.notify.subscriptionToStaff, { paymentId: payment._id, event: "activated" });
  return subscriptionId;
}

/**
 * Marks a payment refunded and cancels the subscription it created, if that
 * subscription is still active. Used for manual refunds and Telegram Stars refunds.
 */
export async function markRefunded(ctx: MutationCtx, payment: Doc<"payments">, note: string) {
  const now = Date.now();
  await ctx.db.patch(payment._id, { status: "refunded", refundNote: note.slice(0, 500), updatedAt: now });
  if (payment.subscriptionId) {
    const sub = await ctx.db.get(payment.subscriptionId);
    if (sub && sub.status === "active") {
      await ctx.db.patch(sub._id, { status: "cancelled", cancelledAt: now, cancelReason: "refunded", updatedAt: now });
    }
  }
}
