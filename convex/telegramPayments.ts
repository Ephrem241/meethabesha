import { ConvexError, v } from "convex/values";
import { internal } from "./_generated/api";
import type { Doc, Id } from "./_generated/dataModel";
import { action, internalAction, internalMutation, internalQuery, type MutationCtx } from "./_generated/server";
import { logAudit } from "./lib/audit";
import { activateSubscriptionForPayment, markRefunded } from "./lib/billing";
import { currentPrice } from "./lib/discounts";
import { t } from "./lib/i18n";
import { requirePermission, requireUser } from "./lib/permissions";
import { accountByTelegramId, accountByUser, linkedUser } from "./lib/telegram/accounts";
import { botConfigured, callTelegram } from "./lib/telegram/api";
import { bumpStat } from "./lib/telegram/stats";
import { newReference, startPayment } from "./payments";

/**
 * Telegram Stars payments: a second provider ("telegram_stars") next to the
 * manual bank / Telebirr flow, using the same `payments`, `subscriptions` and
 * `contactCredits` records and the same `activateSubscriptionForPayment`, so
 * billing-cycle rules, tiers and contact allowances are identical.
 *
 * Lifecycle:
 *  1. prepare*          -> pending payment (terms snapshotted), invoice payload = our reference
 *  2. pre_checkout      -> checkPreCheckout validates reference, payer, amount, plan, user
 *  3. successful_payment (authenticated webhook)
 *                       -> processSuccessfulPayment: idempotent by Telegram charge id and by
 *                          `processedAt`; activates in the same transaction
 *  Anything inconsistent (amount mismatch, a second charge for a processed
 *  payment, an unknown payload) is marked refund_pending and refunded
 *  automatically with refundStarPayment. Nothing the client sends activates anything.
 */

export const STARS_CURRENCY = "XTR";

const siteName = () => process.env.SITE_NAME ?? "Meethabesha";

type Prepared = {
  paymentId: Id<"payments">;
  reference: string;
  amount: number;
  planName: string;
  credits: number;
  invoiceUrl: string | null;
  telegramUserId: string;
  locale: "en" | "am";
};

async function prepare(ctx: MutationCtx, user: Doc<"users">, planId: Id<"plans">): Promise<Prepared> {
  if (!user.adultConfirmedAt) throw new ConvexError({ code: "ADULT_REQUIRED", message: "Please confirm you are 21 or older first." });
  const account = await accountByUser(ctx, user._id);
  if (!account) throw new ConvexError({ code: "TELEGRAM_REQUIRED", message: "Link your Telegram account to pay with Stars." });
  const plan = await ctx.db.get(planId);
  if (!plan || !plan.isActive) throw new ConvexError("This plan is not available.");
  if (!plan.starsPrice || !Number.isInteger(plan.starsPrice) || plan.starsPrice < 1) {
    throw new ConvexError({ code: "STARS_UNAVAILABLE", message: "This plan can't be bought with Stars yet." });
  }
  const p = await startPayment(ctx, user, plan, {
    provider: "telegram_stars",
    amount: (await currentPrice(ctx, plan)).starsPrice ?? plan.starsPrice,
    currency: STARS_CURRENCY,
    telegramUserId: account.telegramUserId,
  });
  return {
    paymentId: p._id,
    reference: p.reference,
    amount: p.amount,
    planName: p.planSnapshot.name,
    credits: p.planSnapshot.contactAllowance,
    invoiceUrl: p.checkoutUrl ?? null,
    telegramUserId: account.telegramUserId,
    locale: account.locale,
  };
}

/** Mini App: the signed-in user (auth propagates from the calling action). */
export const prepareForMiniApp = internalMutation({
  args: { planId: v.id("plans") },
  handler: async (ctx, args): Promise<Prepared> => await prepare(ctx, await requireUser(ctx), args.planId),
});

/** Bot: the user linked to an authenticated Telegram id. */
export const prepareForBot = internalMutation({
  args: { telegramUserId: v.string(), planId: v.id("plans") },
  handler: async (ctx, args): Promise<Prepared> => {
    const linked = await linkedUser(ctx, args.telegramUserId);
    if (!linked) throw new ConvexError({ code: "TELEGRAM_REQUIRED", message: "Link your account first." });
    return await prepare(ctx, linked.user, args.planId);
  },
});

export const saveInvoiceLink = internalMutation({
  args: { paymentId: v.id("payments"), url: v.string() },
  handler: async (ctx, args) => {
    const p = await ctx.db.get(args.paymentId);
    if (p && p.status === "pending" && !p.checkoutUrl) await ctx.db.patch(p._id, { checkoutUrl: args.url.slice(0, 500), updatedAt: Date.now() });
  },
});

function invoiceParams(p: { reference: string; amount: number; planName: string; credits: number; locale: "en" | "am" }) {
  return {
    title: t(p.locale, "membership.invoiceTitle", { site: siteName(), plan: p.planName }).slice(0, 32),
    description: t(p.locale, "membership.invoiceDescription", { plan: p.planName, credits: p.credits }).slice(0, 255),
    payload: p.reference,
    currency: STARS_CURRENCY,
    prices: [{ label: p.planName.slice(0, 32), amount: p.amount }],
  };
}

/** Mini App: returns an invoice link to open with Telegram.WebApp.openInvoice. */
export const createStarsInvoice = action({
  args: { planId: v.id("plans") },
  handler: async (ctx, args): Promise<{ url: string; reference: string }> => {
    if (!botConfigured()) throw new ConvexError("Telegram payments are not available right now.");
    const p: Prepared = await ctx.runMutation(internal.telegramPayments.prepareForMiniApp, { planId: args.planId });
    if (p.invoiceUrl) return { url: p.invoiceUrl, reference: p.reference };
    const url = await callTelegram<string>("createInvoiceLink", invoiceParams(p));
    await ctx.runMutation(internal.telegramPayments.saveInvoiceLink, { paymentId: p.paymentId, url });
    return { url, reference: p.reference };
  },
});

/** Bot: sends an invoice message in the chat. */
export const sendBotInvoice = internalAction({
  args: { telegramUserId: v.string(), planId: v.id("plans") },
  handler: async (ctx, args): Promise<{ reference: string }> => {
    const p: Prepared = await ctx.runMutation(internal.telegramPayments.prepareForBot, args);
    await callTelegram("sendInvoice", { chat_id: args.telegramUserId, ...invoiceParams(p), protect_content: true });
    return { reference: p.reference };
  },
});

/** Pre-checkout: everything must match the pending payment created by the server. */
export const checkPreCheckout = internalQuery({
  args: { reference: v.string(), telegramUserId: v.string(), totalAmount: v.number(), currency: v.string() },
  handler: async (ctx, a): Promise<{ ok: true } | { ok: false; message: string }> => {
    const fail = (message: string) => ({ ok: false as const, message });
    const p = await ctx.db.query("payments").withIndex("by_reference", (q) => q.eq("reference", a.reference)).unique();
    if (!p || p.provider !== "telegram_stars") return fail("This invoice is not valid.");
    if (p.status !== "pending" || p.processedAt) return fail("This invoice was already paid or has expired. Please start again.");
    if (a.currency !== STARS_CURRENCY || p.currency !== STARS_CURRENCY || a.totalAmount !== p.amount) return fail("The price changed. Please start again.");
    if (!p.telegramUserId || p.telegramUserId !== a.telegramUserId) return fail("This invoice belongs to another account.");
    const account = await accountByTelegramId(ctx, a.telegramUserId);
    if (!account || account.userId !== p.userId) return fail("Please link your account again and retry.");
    const user = await ctx.db.get(p.userId);
    if (!user || (user.status ?? "active") !== "active") return fail("This account can't make purchases.");
    const plan = await ctx.db.get(p.planId);
    if (!plan || !plan.isActive) return fail("This plan is no longer available.");
    return { ok: true };
  },
});

async function refundRow(ctx: MutationCtx, base: Doc<"payments">, chargeId: string, telegramUserId: string, reason: string) {
  const now = Date.now();
  const id = await ctx.db.insert("payments", {
    userId: base.userId,
    planId: base.planId,
    planCode: base.planCode,
    planSnapshot: base.planSnapshot,
    provider: "telegram_stars",
    reference: await newReference(ctx),
    amount: base.amount,
    currency: base.currency,
    status: "refund_pending",
    purpose: base.purpose,
    failureReason: reason,
    telegramUserId,
    telegramChargeId: chargeId,
    createdAt: now,
    updatedAt: now,
  });
  await ctx.scheduler.runAfter(0, internal.telegramPayments.autoRefund, { paymentId: id });
  return id;
}

/**
 * successful_payment from the authenticated webhook. Idempotent: a charge id
 * is processed at most once, and a payment activates at most once
 * (`processedAt`, set in the same transaction as the activation).
 */
export const processSuccessfulPayment = internalMutation({
  args: { reference: v.string(), telegramUserId: v.string(), chargeId: v.string(), totalAmount: v.number(), currency: v.string() },
  handler: async (ctx, a) => {
    if (!a.chargeId) return { status: "invalid" as const };
    const seen = await ctx.db.query("payments").withIndex("by_telegram_charge", (q) => q.eq("telegramChargeId", a.chargeId)).first();
    if (seen) return { status: "duplicate" as const };

    const p = await ctx.db.query("payments").withIndex("by_reference", (q) => q.eq("reference", a.reference)).unique();
    if (!p || p.provider !== "telegram_stars") {
      await logAudit(ctx, { action: "payment.stars_orphan", targetType: "payment", metadata: { reference: a.reference, telegramUserId: a.telegramUserId } });
      await ctx.scheduler.runAfter(0, internal.telegramPayments.refundOrphan, { telegramUserId: a.telegramUserId, chargeId: a.chargeId });
      return { status: "refund" as const, reference: a.reference };
    }

    const now = Date.now();
    const user = await ctx.db.get(p.userId);
    const problem =
      a.currency !== STARS_CURRENCY || a.totalAmount !== p.amount
        ? "amount_mismatch"
        : p.telegramUserId !== a.telegramUserId
          ? "payer_mismatch"
          : !user || (user.status ?? "active") !== "active"
            ? "account_inactive"
            : null;

    if (p.processedAt || p.status !== "pending") {
      // Paid twice (e.g. two pre-checkouts raced): refund the second charge.
      const id = await refundRow(ctx, p, a.chargeId, a.telegramUserId, "duplicate_charge");
      await logAudit(ctx, { action: "payment.stars_duplicate_charge", targetType: "payment", targetId: id, metadata: { original: p.reference } });
      return { status: "refund" as const, reference: p.reference };
    }
    if (problem) {
      await ctx.db.patch(p._id, { status: "refund_pending", failureReason: problem, telegramChargeId: a.chargeId, updatedAt: now });
      await ctx.scheduler.runAfter(0, internal.telegramPayments.autoRefund, { paymentId: p._id });
      await logAudit(ctx, { action: "payment.stars_rejected", targetType: "payment", targetId: p._id, metadata: { reference: p.reference, problem } });
      return { status: "refund" as const, reference: p.reference };
    }

    await ctx.db.patch(p._id, { status: "success", verifiedAt: now, processedAt: now, telegramChargeId: a.chargeId, updatedAt: now });
    const subscriptionId = await activateSubscriptionForPayment(ctx, (await ctx.db.get(p._id))!);
    await ctx.db.patch(p._id, { subscriptionId });
    await logAudit(ctx, {
      action: "payment.stars_succeeded",
      targetType: "payment",
      targetId: p._id,
      metadata: { reference: p.reference, amount: p.amount, currency: p.currency },
    });
    await bumpStat(ctx, "stars_payments");
    await bumpStat(ctx, "stars_revenue", p.amount);
    return { status: "activated" as const, planName: p.planSnapshot.name, credits: p.planSnapshot.contactAllowance };
  },
});

export const paymentForRefund = internalQuery({
  args: { paymentId: v.id("payments") },
  handler: async (ctx, { paymentId }) => await ctx.db.get(paymentId),
});

export const markStarsRefunded = internalMutation({
  args: { paymentId: v.id("payments"), note: v.string(), adminId: v.optional(v.id("users")) },
  handler: async (ctx, a) => {
    const p = await ctx.db.get(a.paymentId);
    if (!p || p.status === "refunded") return;
    await markRefunded(ctx, p, a.note);
    await logAudit(ctx, { adminId: a.adminId, action: "payment.refunded", targetType: "payment", targetId: p._id, metadata: { reference: p.reference, note: a.note, provider: "telegram_stars" } });
  },
});

/** Refunds a refund_pending Stars charge through Telegram, then records it. */
export const autoRefund = internalAction({
  args: { paymentId: v.id("payments") },
  handler: async (ctx, { paymentId }) => {
    const p = await ctx.runQuery(internal.telegramPayments.paymentForRefund, { paymentId });
    if (!p || p.status !== "refund_pending" || !p.telegramChargeId || !p.telegramUserId) return;
    if (!botConfigured()) return; // stays refund_pending for staff to handle
    try {
      await callTelegram("refundStarPayment", { user_id: Number(p.telegramUserId), telegram_payment_charge_id: p.telegramChargeId });
    } catch (e) {
      console.error("Automatic Stars refund failed", e instanceof Error ? e.message : "unknown");
      return; // stays refund_pending, visible in /admin/payments
    }
    await ctx.runMutation(internal.telegramPayments.markStarsRefunded, { paymentId, note: `Automatic refund (${p.failureReason ?? "problem"})` });
    await ctx.runAction(internal.telegram.notify.paymentResult, { paymentId });
  },
});

export const refundOrphan = internalAction({
  args: { telegramUserId: v.string(), chargeId: v.string() },
  handler: async (_ctx, a) => {
    if (!botConfigured()) return;
    try {
      await callTelegram("refundStarPayment", { user_id: Number(a.telegramUserId), telegram_payment_charge_id: a.chargeId });
    } catch (e) {
      console.error("Orphan Stars refund failed", e instanceof Error ? e.message : "unknown");
    }
  },
});

export const refundCheck = internalQuery({
  args: { paymentId: v.id("payments") },
  handler: async (ctx, { paymentId }) => {
    const admin = await requirePermission(ctx, "payments.manage");
    const p = await ctx.db.get(paymentId);
    return { adminId: admin._id, payment: p };
  },
});

/** Staff refund of a successful Stars payment: refunds through Telegram, then cancels the subscription. */
export const refundStars = action({
  args: { paymentId: v.id("payments"), note: v.string() },
  handler: async (ctx, args) => {
    const { adminId, payment: p } = await ctx.runQuery(internal.telegramPayments.refundCheck, { paymentId: args.paymentId });
    const note = args.note.trim();
    if (note.length < 3) throw new ConvexError("Please add a short note explaining the refund.");
    if (!p || p.provider !== "telegram_stars") throw new ConvexError("Only Telegram Stars payments can be refunded here.");
    if (p.status !== "success" && p.status !== "refund_pending") throw new ConvexError("Only successful payments can be refunded.");
    if (!p.telegramChargeId || !p.telegramUserId) throw new ConvexError("This payment has no Telegram charge to refund.");
    try {
      await callTelegram("refundStarPayment", { user_id: Number(p.telegramUserId), telegram_payment_charge_id: p.telegramChargeId });
    } catch (e) {
      throw new ConvexError(`Telegram refused the refund: ${e instanceof Error ? e.message.slice(0, 200) : "unknown error"}`);
    }
    await ctx.runMutation(internal.telegramPayments.markStarsRefunded, { paymentId: p._id, note, adminId });
    await ctx.runAction(internal.telegram.notify.paymentResult, { paymentId: p._id });
  },
});
