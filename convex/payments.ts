import { getAuthUserId } from "@convex-dev/auth/server";
import { ConvexError, v } from "convex/values";
import { internal } from "./_generated/api";
import type { Id } from "./_generated/dataModel";
import {
  action,
  internalAction,
  internalMutation,
  internalQuery,
  mutation,
  query,
} from "./_generated/server";
import { logAudit } from "./lib/audit";
import { activateSubscriptionForPayment, sameAmount } from "./lib/billing";
import { emailConfigured, sendEmail } from "./lib/email";
import { getProvider } from "./lib/paymentProviders";
import { requirePermission, requireUser } from "./lib/permissions";
import { enforceRateLimit } from "./lib/rateLimit";
import { getSettings } from "./lib/settings";
import { getActiveSubscription } from "./lib/subscriptions";
import { paymentStatus } from "./lib/validators";
import { paymentMode } from "./settings";

/**
 * Payment lifecycle
 *
 *  1. startCheckout (action)    -> createPending (pending payment, unique reference)
 *                               -> provider.initialize -> hosted checkout URL
 *  2. Customer pays on the provider's page.
 *  3. Any of: return page (verifyMyPayment), provider callback, provider webhook
 *     -> verifyAndApply (action) -> provider.verify (server-to-server)
 *     -> applyVerification (mutation, transactional + idempotent)
 *        -> amount & currency checks -> activateSubscriptionForPayment
 *
 * Nothing the browser sends is trusted as proof of payment: every path ends in
 * a server-side verification call against the provider.
 */

/** Pending, or abandoned by the cleanup job (a late provider success still counts). */
function isOpen(p: { status: string; processedAt?: number; failureReason?: string }) {
  if (p.processedAt) return false;
  return p.status === "pending" || (p.status === "cancelled" && p.failureReason === "abandoned");
}

function newReference() {
  return `hh-${Date.now().toString(36)}-${crypto.randomUUID().replace(/-/g, "").slice(0, 16)}`;
}

// ---------- Checkout ----------

export const startCheckout = action({
  args: { planId: v.id("plans") },
  handler: async (ctx, args): Promise<{ checkoutUrl: string; reference: string }> => {
    const userId = await getAuthUserId(ctx);
    if (!userId) throw new ConvexError({ code: "UNAUTHENTICATED", message: "Please sign in to subscribe." });
    const mode = paymentMode();
    if (mode === "disabled") {
      throw new ConvexError({ code: "PAYMENTS_DISABLED", message: "Online payments are not available yet. Please try again later." });
    }
    const reference = newReference();
    const pending = await ctx.runMutation(internal.payments.createPending, {
      userId,
      planId: args.planId,
      provider: mode,
      reference,
    });
    const site = process.env.SITE_URL ?? "http://localhost:3000";
    const convexSite = process.env.CONVEX_SITE_URL ?? "";
    const [firstName, ...rest] = (pending.name || "Customer").split(" ");
    try {
      const { checkoutUrl } = await getProvider(mode).initialize(ctx, {
        reference,
        amount: pending.amount,
        currency: pending.currency,
        email: pending.email,
        firstName: firstName || "Customer",
        lastName: rest.join(" ") || "-",
        title: process.env.SITE_NAME ?? "Habesha Hookup",
        description: `${pending.planName} subscription`,
        returnUrl: `${site}/checkout/return?ref=${encodeURIComponent(reference)}`,
        callbackUrl: `${convexSite}/payments/chapa/callback`,
      });
      await ctx.runMutation(internal.payments.attachCheckout, { reference, checkoutUrl });
      return { checkoutUrl, reference };
    } catch (err) {
      console.error("Checkout initialization failed", { reference, error: err instanceof Error ? err.message : "unknown" });
      await ctx.runMutation(internal.payments.markInitFailed, { reference });
      throw new ConvexError({ code: "CHECKOUT_FAILED", message: "We couldn't start the payment. Please try again." });
    }
  },
});

export const createPending = internalMutation({
  args: { userId: v.id("users"), planId: v.id("plans"), provider: v.string(), reference: v.string() },
  handler: async (ctx, args) => {
    const user = await ctx.db.get(args.userId);
    if (!user || (user.status ?? "active") !== "active") throw new ConvexError({ code: "FORBIDDEN", message: "Your account cannot make purchases." });
    if (!user.email) throw new ConvexError("An email address is required to subscribe.");
    const plan = await ctx.db.get(args.planId);
    if (!plan || !plan.isActive) throw new ConvexError("This plan is not available.");
    await enforceRateLimit(ctx, `checkout:${args.userId}`, { max: 10, windowMs: 60 * 60 * 1000 });
    const dupe = await ctx.db.query("payments").withIndex("by_reference", (q) => q.eq("reference", args.reference)).unique();
    if (dupe) throw new ConvexError("Duplicate payment reference.");
    const active = await getActiveSubscription(ctx, args.userId);
    const now = Date.now();
    await ctx.db.insert("payments", {
      userId: args.userId,
      planId: plan._id,
      planCode: plan.code,
      planSnapshot: {
        name: plan.name,
        contactAllowance: plan.contactAllowance,
        billingInterval: plan.billingInterval,
        advancedFilters: plan.perks.advancedFilters,
      },
      provider: args.provider,
      reference: args.reference,
      amount: plan.price,
      currency: plan.currency,
      status: "pending",
      purpose: !active ? "new" : active.planId === plan._id ? "renewal" : "change",
      createdAt: now,
      updatedAt: now,
    });
    return { amount: plan.price, currency: plan.currency, email: user.email, name: user.name ?? "", planName: plan.name };
  },
});

export const attachCheckout = internalMutation({
  args: { reference: v.string(), checkoutUrl: v.string() },
  handler: async (ctx, args) => {
    const p = await ctx.db.query("payments").withIndex("by_reference", (q) => q.eq("reference", args.reference)).unique();
    if (p) await ctx.db.patch(p._id, { checkoutUrl: args.checkoutUrl, updatedAt: Date.now() });
  },
});

export const markInitFailed = internalMutation({
  args: { reference: v.string() },
  handler: async (ctx, args) => {
    const p = await ctx.db.query("payments").withIndex("by_reference", (q) => q.eq("reference", args.reference)).unique();
    if (p && p.status === "pending") {
      await ctx.db.patch(p._id, { status: "failed", failureReason: "initialization_failed", updatedAt: Date.now() });
    }
  },
});

// ---------- Verification ----------

export const getByReference = internalQuery({
  args: { reference: v.string() },
  handler: async (ctx, args) =>
    await ctx.db.query("payments").withIndex("by_reference", (q) => q.eq("reference", args.reference)).unique(),
});

/** Server-to-server verification with the provider, then transactional apply. */
export const verifyAndApply = internalAction({
  args: { reference: v.string() },
  handler: async (ctx, args): Promise<{ status: string }> => {
    const payment = await ctx.runQuery(internal.payments.getByReference, { reference: args.reference });
    if (!payment) return { status: "not_found" };
    if (!isOpen(payment)) return { status: payment.status };
    let result;
    try {
      result = await getProvider(payment.provider).verify(ctx, payment.reference);
    } catch (err) {
      console.error("Payment verification error", { reference: payment.reference, error: err instanceof Error ? err.message : "unknown" });
      return { status: "pending" };
    }
    return await ctx.runMutation(internal.payments.applyVerification, {
      reference: payment.reference,
      status: result.status,
      amount: result.amount,
      currency: result.currency,
      providerReference: result.providerReference,
    });
  },
});

/**
 * Idempotent: Convex mutations are serializable transactions, so concurrent
 * callers (webhook + callback + return page) cannot both pass the
 * `processedAt` check — the loser retries, sees it set, and exits.
 */
export const applyVerification = internalMutation({
  args: {
    reference: v.string(),
    status: v.union(v.literal("success"), v.literal("failed"), v.literal("pending")),
    amount: v.optional(v.number()),
    currency: v.optional(v.string()),
    providerReference: v.optional(v.string()),
  },
  handler: async (ctx, args): Promise<{ status: string }> => {
    const payment = await ctx.db.query("payments").withIndex("by_reference", (q) => q.eq("reference", args.reference)).unique();
    if (!payment) return { status: "not_found" };
    if (!isOpen(payment)) return { status: payment.status };
    const now = Date.now();
    if (args.status === "pending") return { status: payment.status };

    if (args.status === "failed") {
      await ctx.db.patch(payment._id, { status: "failed", failureReason: "provider_reported_failure", providerReference: args.providerReference, updatedAt: now });
      await logAudit(ctx, { action: "payment.failed", targetType: "payment", targetId: payment._id, metadata: { reference: payment.reference } });
      return { status: "failed" };
    }

    if (args.amount === undefined || !sameAmount(args.amount, payment.amount) || (args.currency ?? "").toUpperCase() !== payment.currency) {
      await ctx.db.patch(payment._id, { status: "failed", failureReason: "amount_or_currency_mismatch", providerReference: args.providerReference, updatedAt: now });
      await logAudit(ctx, {
        action: "payment.mismatch",
        targetType: "payment",
        targetId: payment._id,
        metadata: { reference: payment.reference, expected: payment.amount, received: args.amount ?? null, currency: args.currency ?? null },
      });
      return { status: "failed" };
    }

    const user = await ctx.db.get(payment.userId);
    await ctx.db.patch(payment._id, { status: "success", verifiedAt: now, processedAt: now, providerReference: args.providerReference, updatedAt: now });
    const fresh = (await ctx.db.get(payment._id))!;
    const subscriptionId = await activateSubscriptionForPayment(ctx, fresh);
    await ctx.db.patch(payment._id, { subscriptionId });
    await logAudit(ctx, { action: "payment.verified", targetType: "payment", targetId: payment._id, metadata: { reference: payment.reference, amount: payment.amount } });
    if (user?.email) {
      await ctx.scheduler.runAfter(0, internal.payments.sendConfirmationEmail, {
        email: user.email,
        planName: payment.planSnapshot.name,
        amount: payment.amount,
        currency: payment.currency,
        credits: payment.planSnapshot.contactAllowance,
      });
    }
    return { status: "success" };
  },
});

export const sendConfirmationEmail = internalAction({
  args: { email: v.string(), planName: v.string(), amount: v.number(), currency: v.string(), credits: v.number() },
  handler: async (_ctx, a) => {
    if (!emailConfigured()) return;
    const site = process.env.SITE_NAME ?? "Habesha Hookup";
    try {
      await sendEmail({
        to: a.email,
        subject: `Your ${site} ${a.planName} subscription is active`,
        text: `Thank you! Your ${a.planName} subscription is active. Amount paid: ${a.currency} ${a.amount}. Contact credits: ${a.credits}.`,
        html: `<p>Thank you! Your <strong>${a.planName}</strong> subscription is active.</p><p>Amount paid: ${a.currency} ${a.amount}<br/>Contact credits: ${a.credits}</p>`,
      });
    } catch (err) {
      console.error("Confirmation email failed", err instanceof Error ? err.message : "unknown");
    }
  },
});

/** Called by the return page. Only the payment's owner may trigger it. */
export const verifyMyPayment = action({
  args: { reference: v.string() },
  handler: async (ctx, args): Promise<{ status: string }> => {
    const userId = await getAuthUserId(ctx);
    if (!userId) throw new ConvexError({ code: "UNAUTHENTICATED", message: "Please sign in." });
    const payment = await ctx.runQuery(internal.payments.getByReference, { reference: args.reference });
    if (!payment || payment.userId !== userId) throw new ConvexError("Payment not found.");
    return await ctx.runAction(internal.payments.verifyAndApply, { reference: args.reference });
  },
});

export const getMyPayment = query({
  args: { reference: v.string() },
  handler: async (ctx, args) => {
    const user = await requireUser(ctx);
    const p = await ctx.db.query("payments").withIndex("by_reference", (q) => q.eq("reference", args.reference)).unique();
    if (!p || p.userId !== user._id) return null;
    return {
      reference: p.reference,
      status: p.status,
      amount: p.amount,
      currency: p.currency,
      planName: p.planSnapshot.name,
      credits: p.planSnapshot.contactAllowance,
      provider: p.provider,
      checkoutUrl: p.status === "pending" ? (p.checkoutUrl ?? null) : null,
      failureReason: p.failureReason ?? null,
      createdAt: p.createdAt,
    };
  },
});

export const myPayments = query({
  args: {},
  handler: async (ctx) => {
    const user = await requireUser(ctx);
    const rows = await ctx.db.query("payments").withIndex("by_user", (q) => q.eq("userId", user._id)).order("desc").take(100);
    return rows.map((p) => ({
      _id: p._id,
      reference: p.reference,
      planName: p.planSnapshot.name,
      amount: p.amount,
      currency: p.currency,
      status: p.status,
      provider: p.provider,
      purpose: p.purpose,
      createdAt: p.createdAt,
      verifiedAt: p.verifiedAt ?? null,
    }));
  },
});

// ---------- Test mode ----------

export const createTestCheckout = internalMutation({
  args: { reference: v.string(), amount: v.number(), currency: v.string() },
  handler: async (ctx, args) => {
    await ctx.db.insert("testCheckouts", { ...args, status: "pending" });
  },
});

export const getTestCheckout = internalQuery({
  args: { reference: v.string() },
  handler: async (ctx, args) =>
    await ctx.db.query("testCheckouts").withIndex("by_reference", (q) => q.eq("reference", args.reference)).unique(),
});

/** Data for the simulated checkout page (test mode only). */
export const testCheckoutInfo = query({
  args: { reference: v.string() },
  handler: async (ctx, args) => {
    if (paymentMode() !== "test") return null;
    const user = await requireUser(ctx);
    const p = await ctx.db.query("payments").withIndex("by_reference", (q) => q.eq("reference", args.reference)).unique();
    if (!p || p.userId !== user._id || p.provider !== "test") return null;
    return { reference: p.reference, amount: p.amount, currency: p.currency, planName: p.planSnapshot.name, status: p.status };
  },
});

/**
 * Simulates the customer's action on the provider's hosted page. This only
 * changes the simulated provider's record; activation still goes through
 * verifyAndApply exactly like a real payment.
 */
export const simulateTestPayment = mutation({
  args: { reference: v.string(), outcome: v.union(v.literal("success"), v.literal("failed")) },
  handler: async (ctx, args) => {
    if (paymentMode() !== "test") throw new ConvexError("Test payments are disabled.");
    const user = await requireUser(ctx);
    const p = await ctx.db.query("payments").withIndex("by_reference", (q) => q.eq("reference", args.reference)).unique();
    if (!p || p.userId !== user._id || p.provider !== "test") throw new ConvexError("Payment not found.");
    const tc = await ctx.db.query("testCheckouts").withIndex("by_reference", (q) => q.eq("reference", args.reference)).unique();
    if (!tc || tc.status !== "pending") throw new ConvexError("This test checkout is already completed.");
    await ctx.db.patch(tc._id, { status: args.outcome });
  },
});

// ---------- Admin ----------

export const adminList = query({
  args: { status: v.optional(paymentStatus), search: v.optional(v.string()) },
  handler: async (ctx, args) => {
    await requirePermission(ctx, "payments.read");
    const rows = args.status
      ? await ctx.db.query("payments").withIndex("by_status", (q) => q.eq("status", args.status!)).order("desc").take(300)
      : await ctx.db.query("payments").withIndex("by_created").order("desc").take(300);
    const users = new Map<Id<"users">, { name: string | null; email: string | null }>();
    const out = [];
    const s = args.search?.trim().toLowerCase();
    for (const p of rows) {
      if (!users.has(p.userId)) {
        const u = await ctx.db.get(p.userId);
        users.set(p.userId, { name: u?.name ?? null, email: u?.email ?? null });
      }
      const u = users.get(p.userId)!;
      if (s && !p.reference.toLowerCase().includes(s) && !(u.email ?? "").includes(s)) continue;
      out.push({
        _id: p._id,
        reference: p.reference,
        providerReference: p.providerReference ?? null,
        provider: p.provider,
        userId: p.userId,
        customerName: u.name,
        customerEmail: u.email,
        planName: p.planSnapshot.name,
        amount: p.amount,
        currency: p.currency,
        status: p.status,
        purpose: p.purpose,
        failureReason: p.failureReason ?? null,
        refundNote: p.refundNote ?? null,
        createdAt: p.createdAt,
        verifiedAt: p.verifiedAt ?? null,
      });
    }
    return out;
  },
});

/** Staff can re-run provider verification for a pending payment. */
export const adminReverify = action({
  args: { reference: v.string() },
  handler: async (ctx, args): Promise<{ status: string }> => {
    await ctx.runQuery(internal.payments.assertPermission, { permission: "payments.read" });
    return await ctx.runAction(internal.payments.verifyAndApply, { reference: args.reference });
  },
});

export const assertPermission = internalQuery({
  args: { permission: v.literal("payments.read") },
  handler: async (ctx, args) => {
    await requirePermission(ctx, args.permission);
    return true;
  },
});

/**
 * Records refund status (refunds themselves are issued in the provider's
 * dashboard). Marking a payment refunded cancels the subscription it created.
 */
export const setRefundStatus = mutation({
  args: { paymentId: v.id("payments"), status: v.union(v.literal("refund_pending"), v.literal("refunded")), note: v.string() },
  handler: async (ctx, args) => {
    const admin = await requirePermission(ctx, "payments.manage");
    const p = await ctx.db.get(args.paymentId);
    if (!p) throw new ConvexError("Payment not found.");
    if (p.status !== "success" && p.status !== "refund_pending") throw new ConvexError("Only successful payments can be refunded.");
    const note = args.note.trim();
    if (note.length < 3) throw new ConvexError("Please add a short note explaining the refund.");
    const now = Date.now();
    await ctx.db.patch(p._id, { status: args.status, refundNote: note.slice(0, 500), updatedAt: now });
    if (args.status === "refunded" && p.subscriptionId) {
      const sub = await ctx.db.get(p.subscriptionId);
      if (sub && sub.status === "active") {
        await ctx.db.patch(sub._id, { status: "cancelled", cancelledAt: now, cancelReason: "refunded", updatedAt: now });
      }
    }
    await logAudit(ctx, { adminId: admin._id, action: `payment.${args.status}`, targetType: "payment", targetId: p._id, metadata: { reference: p.reference, note } });
  },
});

// ---------- Maintenance (cron) ----------

export const listStalePending = internalQuery({
  args: {},
  handler: async (ctx) => {
    const settings = await getSettings(ctx);
    const cutoff = Date.now() - settings.pendingPaymentTtlHours * 60 * 60 * 1000;
    const stale = await ctx.db
      .query("payments")
      .withIndex("by_status", (q) => q.eq("status", "pending").lt("createdAt", cutoff))
      .take(100);
    return stale.map((p) => p.reference);
  },
});

export const markAbandoned = internalMutation({
  args: { reference: v.string() },
  handler: async (ctx, args) => {
    const p = await ctx.db.query("payments").withIndex("by_reference", (q) => q.eq("reference", args.reference)).unique();
    if (p && p.status === "pending" && !p.processedAt) {
      await ctx.db.patch(p._id, { status: "cancelled", failureReason: "abandoned", updatedAt: Date.now() });
    }
  },
});

/** Re-verifies stale pending payments once more, then marks the rest abandoned. */
export const cleanupStalePending = internalAction({
  args: {},
  handler: async (ctx): Promise<number> => {
    const refs: string[] = await ctx.runQuery(internal.payments.listStalePending, {});
    for (const reference of refs) {
      const r = await ctx.runAction(internal.payments.verifyAndApply, { reference });
      if (r.status === "pending") await ctx.runMutation(internal.payments.markAbandoned, { reference });
    }
    return refs.length;
  },
});
