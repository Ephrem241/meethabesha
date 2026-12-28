import { ConvexError, v } from "convex/values";
import { internal } from "./_generated/api";
import type { Doc, Id } from "./_generated/dataModel";
import { internalAction, internalMutation, mutation, query, type MutationCtx, type QueryCtx } from "./_generated/server";
import { activeAccounts } from "./paymentAccounts";
import { planTierOf } from "./lib/access";
import { logAudit } from "./lib/audit";
import { activateSubscriptionForPayment, markRefunded } from "./lib/billing";
import { currentPrice } from "./lib/discounts";
import { emailConfigured, sendEmail } from "./lib/email";
import { requirePermission, requireUser } from "./lib/permissions";
import { enforceRateLimit } from "./lib/rateLimit";
import { getSettings } from "./lib/settings";
import { validateUploadedImages } from "./lib/storage";
import { getActiveSubscription } from "./lib/subscriptions";
import { paymentStatus } from "./lib/validators";
import { accountLabel } from "./lib/username";

/**
 * Manual payment lifecycle
 *
 *  1. start (customer)         -> pending payment with a short payment code
 *  2. Customer transfers the amount to one of the `paymentAccounts`.
 *  3. submitProof (customer)   -> receipt screenshot + bank/wallet transaction ID
 *  4. approve (admin)          -> success + activateSubscriptionForPayment, in one transaction
 *     or reject (admin)        -> failed ("proof_rejected") with a reason shown to the customer
 *
 * Only staff with `payments.review` can turn a payment into "success". Nothing
 * the customer submits activates a subscription on its own.
 */

/** Transaction IDs already used by a payment in one of these states cannot be reused. */
const BLOCKING_STATUSES = new Set(["pending", "success", "refund_pending", "refunded"]);
const CODE_ALPHABET = "ABCDEFGHJKMNPQRSTUVWXYZ23456789";

export async function newReference(ctx: MutationCtx) {
  for (let attempt = 0; attempt < 10; attempt++) {
    let code = "HH-";
    for (let i = 0; i < 6; i++) code += CODE_ALPHABET[Math.floor(Math.random() * CODE_ALPHABET.length)];
    const taken = await ctx.db.query("payments").withIndex("by_reference", (q) => q.eq("reference", code)).unique();
    if (!taken) return code;
  }
  throw new ConvexError("Could not create a payment code. Please try again.");
}

function normalizeTransactionRef(raw: string) {
  return raw.trim().toUpperCase().replace(/\s+/g, "");
}

function isAwaitingReview(p: Doc<"payments">) {
  return p.status === "pending" && !p.processedAt && p.proofSubmittedAt !== undefined;
}

async function byReference(ctx: QueryCtx, reference: string) {
  return await ctx.db.query("payments").withIndex("by_reference", (q) => q.eq("reference", reference)).unique();
}

function escapeHtml(s: string) {
  return s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);
}

/**
 * Creates (or reuses) a pending payment for a plan. Shared by the manual
 * website checkout and Telegram Stars, so both snapshot the same terms and
 * compute `purpose` the same way. Reuses a fresh unfinished payment for the
 * same plan and provider instead of creating duplicates.
 */
export async function startPayment(
  ctx: MutationCtx,
  user: Doc<"users">,
  plan: Doc<"plans">,
  opts: { provider: "manual" | "telegram_stars"; amount: number; currency: string; telegramUserId?: string },
): Promise<Doc<"payments">> {
  if (!plan.isActive) throw new ConvexError("This plan is not available.");
  const settings = await getSettings(ctx);
  const freshAfter = Date.now() - settings.pendingPaymentTtlHours * 60 * 60 * 1000;
  const recent = await ctx.db
    .query("payments")
    .withIndex("by_user", (q) => q.eq("userId", user._id).gt("createdAt", freshAfter))
    .collect();
  const reusable = recent.find(
    (p) =>
      p.planId === plan._id &&
      p.provider === opts.provider &&
      p.status === "pending" &&
      !p.proofSubmittedAt &&
      !p.processedAt &&
      p.currency === opts.currency &&
      // A Stars invoice is bound to its price and payer. Manual checkouts keep their original terms,
      // unless the plan costs less now (a discount started): then the customer gets the lower price.
      (opts.provider === "manual" ? p.amount <= opts.amount : p.amount === opts.amount && p.telegramUserId === opts.telegramUserId),
  );
  if (reusable) return reusable;

  const tier = planTierOf(plan);
  if (!tier) throw new ConvexError("This plan is not available.");
  await enforceRateLimit(ctx, `checkout:${user._id}`, { max: 10, windowMs: 60 * 60 * 1000 });
  const active = await getActiveSubscription(ctx, user._id);
  const reference = await newReference(ctx);
  const now = Date.now();
  const id = await ctx.db.insert("payments", {
    userId: user._id,
    planId: plan._id,
    planCode: plan.code,
    // Terms (including the membership tier) are fixed when checkout starts.
    planSnapshot: {
      name: plan.name,
      contactAllowance: plan.contactAllowance,
      billingInterval: plan.billingInterval,
      advancedFilters: plan.perks.advancedFilters,
      tier,
    },
    provider: opts.provider,
    reference,
    amount: opts.amount,
    currency: opts.currency,
    status: "pending",
    purpose: !active ? "new" : active.planId === plan._id ? "renewal" : "change",
    telegramUserId: opts.telegramUserId,
    createdAt: now,
    updatedAt: now,
  });
  return (await ctx.db.get(id))!;
}

// ---------- Customer ----------

/** Starts a manual payment for a plan. Reuses an unfinished one for the same plan. */
export const start = mutation({
  args: { planId: v.id("plans") },
  handler: async (ctx, args): Promise<{ reference: string }> => {
    const user = await requireUser(ctx);
    const plan = await ctx.db.get(args.planId);
    if (!plan || !plan.isActive) throw new ConvexError("This plan is not available.");
    if ((await activeAccounts(ctx)).length === 0) {
      throw new ConvexError({ code: "PAYMENTS_DISABLED", message: "Payments are not available yet. Please try again later." });
    }
    const p = await startPayment(ctx, user, plan, { provider: "manual", amount: (await currentPrice(ctx, plan)).price, currency: plan.currency });
    return { reference: p.reference };
  },
});

export const generateProofUploadUrl = mutation({
  args: {},
  handler: async (ctx) => {
    const user = await requireUser(ctx);
    await enforceRateLimit(ctx, `proofUpload:${user._id}`, { max: 20, windowMs: 60 * 60 * 1000 });
    return await ctx.storage.generateUploadUrl();
  },
});

export const submitProof = mutation({
  args: {
    reference: v.string(),
    storageId: v.id("_storage"),
    transactionRef: v.optional(v.string()),
    payerName: v.optional(v.string()),
    accountId: v.id("paymentAccounts"),
  },
  handler: async (ctx, args) => {
    const user = await requireUser(ctx);
    await submitProofFor(ctx, user, args);
  },
});

/** The payer's own open payment that still needs a receipt. Throws a friendly error otherwise. */
export async function openPaymentFor(ctx: QueryCtx, user: Doc<"users">, reference: string) {
  const p = await byReference(ctx, reference);
  if (!p || p.userId !== user._id) throw new ConvexError("Payment not found.");
  if (p.status !== "pending" || p.processedAt) throw new ConvexError("This payment is no longer open. Please start again from the plans page.");
  if (p.proofSubmittedAt) throw new ConvexError("Proof was already submitted for this payment.");
  return p;
}

/**
 * Attaches a receipt and transaction ID to the payer's pending payment, putting
 * it in the admin review queue. Shared by website checkout and the Telegram bot.
 */
export async function submitProofFor(
  ctx: MutationCtx,
  user: Doc<"users">,
  args: { reference: string; storageId: Id<"_storage">; transactionRef?: string; payerName?: string; accountId: Id<"paymentAccounts"> },
) {
  const p = await openPaymentFor(ctx, user, args.reference);

  // The website sends only the receipt; the Telegram bot still asks for the transaction ID.
  const transactionRef = args.transactionRef?.trim() ? normalizeTransactionRef(args.transactionRef) : undefined;
  if (transactionRef !== undefined) {
    if (!/^[A-Z0-9\-_/.#]{4,64}$/.test(transactionRef)) {
      throw new ConvexError("Enter the transaction ID exactly as shown on your receipt (4–64 letters or numbers).");
    }
    const sameRef = await ctx.db.query("payments").withIndex("by_transaction_ref", (q) => q.eq("payerTransactionRef", transactionRef)).collect();
    if (sameRef.some((o) => o._id !== p._id && BLOCKING_STATUSES.has(o.status))) {
      throw new ConvexError("This transaction ID has already been submitted. Please check it, or contact support.");
    }
  }

  const account = await ctx.db.get(args.accountId);
  if (!account || !account.isActive) throw new ConvexError("Please choose the account you paid to.");
  const payerName = args.payerName?.trim().slice(0, 80) || undefined;

  await validateUploadedImages(ctx, [args.storageId]);
  const now = Date.now();
  await ctx.db.patch(p._id, {
    proofStorageId: args.storageId,
    payerTransactionRef: transactionRef,
    payerName,
    paidTo: { label: account.label, accountNumber: account.accountNumber },
    proofSubmittedAt: now,
    updatedAt: now,
  });
  await logAudit(ctx, { action: "payment.proof_submitted", targetType: "payment", targetId: p._id, metadata: { reference: p.reference, transactionRef: transactionRef ?? null } });

  await ctx.scheduler.runAfter(0, internal.telegram.notify.subscriptionToStaff, { paymentId: p._id, event: "proof" });
  const { supportEmail } = await getSettings(ctx);
  if (supportEmail) {
    await ctx.scheduler.runAfter(0, internal.payments.sendProofSubmittedEmail, {
      to: supportEmail,
      reference: p.reference,
      planName: p.planSnapshot.name,
      amount: p.amount,
      currency: p.currency,
    });
  }
}

export const getMyPayment = query({
  args: { reference: v.string() },
  handler: async (ctx, args) => {
    const user = await requireUser(ctx);
    const p = await byReference(ctx, args.reference);
    if (!p || p.userId !== user._id) return null;
    return {
      reference: p.reference,
      status: p.status,
      amount: p.amount,
      currency: p.currency,
      planCode: p.planCode,
      planName: p.planSnapshot.name,
      tier: p.planSnapshot.tier ?? null,
      credits: p.planSnapshot.contactAllowance,
      provider: p.provider,
      proofSubmitted: p.proofSubmittedAt !== undefined,
      proofSubmittedAt: p.proofSubmittedAt ?? null,
      proofUrl: p.proofStorageId ? await ctx.storage.getUrl(p.proofStorageId) : null,
      transactionRef: p.payerTransactionRef ?? null,
      payerName: p.payerName ?? null,
      paidTo: p.paidTo ?? null,
      reviewNote: p.reviewNote ?? null,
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
      awaitingReview: isAwaitingReview(p),
      failureReason: p.failureReason ?? null,
      reviewNote: p.reviewNote ?? null,
      createdAt: p.createdAt,
      verifiedAt: p.verifiedAt ?? null,
    }));
  },
});

// ---------- Admin review ----------

/**
 * Approves a manual payment and activates the subscription in the same
 * transaction. `processedAt` makes this idempotent: a second approval (or an
 * approval racing a rejection) finds the payment closed and is refused.
 */
export const approve = mutation({
  args: { paymentId: v.id("payments"), note: v.optional(v.string()) },
  handler: async (ctx, args) => {
    const admin = await requirePermission(ctx, "payments.review");
    const p = await ctx.db.get(args.paymentId);
    if (!p) throw new ConvexError("Payment not found.");
    if (!isAwaitingReview(p)) throw new ConvexError("This payment is not awaiting review.");
    const now = Date.now();
    await ctx.db.patch(p._id, {
      status: "success",
      verifiedAt: now,
      processedAt: now,
      reviewedBy: admin._id,
      reviewedAt: now,
      reviewNote: args.note?.trim().slice(0, 500) || undefined,
      updatedAt: now,
    });
    const subscriptionId = await activateSubscriptionForPayment(ctx, (await ctx.db.get(p._id))!);
    await ctx.db.patch(p._id, { subscriptionId });
    await logAudit(ctx, {
      adminId: admin._id,
      action: "payment.approved",
      targetType: "payment",
      targetId: p._id,
      metadata: { reference: p.reference, amount: p.amount, transactionRef: p.payerTransactionRef ?? null },
    });
    await ctx.scheduler.runAfter(0, internal.telegram.notify.paymentResult, { paymentId: p._id });
    const user = await ctx.db.get(p.userId);
    if (user?.email) {
      await ctx.scheduler.runAfter(0, internal.payments.sendConfirmationEmail, {
        email: user.email,
        planName: p.planSnapshot.name,
        amount: p.amount,
        currency: p.currency,
        credits: p.planSnapshot.contactAllowance,
      });
    }
  },
});

export const reject = mutation({
  args: { paymentId: v.id("payments"), reason: v.string() },
  handler: async (ctx, args) => {
    const admin = await requirePermission(ctx, "payments.review");
    const p = await ctx.db.get(args.paymentId);
    if (!p) throw new ConvexError("Payment not found.");
    if (!isAwaitingReview(p)) throw new ConvexError("This payment is not awaiting review.");
    const reason = args.reason.trim().slice(0, 500);
    if (reason.length < 3) throw new ConvexError("Please tell the customer why the proof was rejected.");
    const now = Date.now();
    await ctx.db.patch(p._id, {
      status: "failed",
      failureReason: "proof_rejected",
      reviewedBy: admin._id,
      reviewedAt: now,
      reviewNote: reason,
      updatedAt: now,
    });
    await logAudit(ctx, { adminId: admin._id, action: "payment.rejected", targetType: "payment", targetId: p._id, metadata: { reference: p.reference, reason } });
    await ctx.scheduler.runAfter(0, internal.telegram.notify.paymentResult, { paymentId: p._id });
    const user = await ctx.db.get(p.userId);
    if (user?.email) {
      await ctx.scheduler.runAfter(0, internal.payments.sendRejectionEmail, {
        email: user.email,
        planName: p.planSnapshot.name,
        reference: p.reference,
        reason,
      });
    }
  },
});

export const adminList = query({
  args: { status: v.optional(paymentStatus), needsReview: v.optional(v.boolean()), search: v.optional(v.string()) },
  handler: async (ctx, args) => {
    await requirePermission(ctx, "payments.read");
    let rows: Doc<"payments">[];
    if (args.needsReview) {
      rows = (await ctx.db.query("payments").withIndex("by_status", (q) => q.eq("status", "pending")).order("desc").take(500)).filter(isAwaitingReview);
    } else if (args.status) {
      rows = await ctx.db.query("payments").withIndex("by_status", (q) => q.eq("status", args.status!)).order("desc").take(300);
    } else {
      rows = await ctx.db.query("payments").withIndex("by_created").order("desc").take(300);
    }
    const users = new Map<Id<"users">, { name: string | null; email: string | null }>();
    const userInfo = async (id: Id<"users">) => {
      if (!users.has(id)) {
        const u = await ctx.db.get(id);
        users.set(id, { name: u?.name ?? null, email: u ? accountLabel(u) : null });
      }
      return users.get(id)!;
    };
    const out = [];
    const s = args.search?.trim().toLowerCase();
    for (const p of rows) {
      const u = await userInfo(p.userId);
      if (
        s &&
        !p.reference.toLowerCase().includes(s) &&
        !(u.email ?? "").toLowerCase().includes(s) &&
        !(p.payerTransactionRef ?? "").toLowerCase().includes(s)
      )
        continue;
      out.push({
        _id: p._id,
        reference: p.reference,
        provider: p.provider,
        userId: p.userId,
        customerName: u.name,
        customerEmail: u.email,
        planName: p.planSnapshot.name,
        amount: p.amount,
        currency: p.currency,
        status: p.status,
        purpose: p.purpose,
        awaitingReview: isAwaitingReview(p),
        payerTransactionRef: p.payerTransactionRef ?? null,
        payerName: p.payerName ?? null,
        paidTo: p.paidTo ?? null,
        proofSubmittedAt: p.proofSubmittedAt ?? null,
        reviewerEmail: p.reviewedBy ? (await userInfo(p.reviewedBy)).email : null,
        reviewedAt: p.reviewedAt ?? null,
        reviewNote: p.reviewNote ?? null,
        failureReason: p.failureReason ?? null,
        refundNote: p.refundNote ?? null,
        telegramChargeId: p.telegramChargeId ?? null,
        createdAt: p.createdAt,
        verifiedAt: p.verifiedAt ?? null,
      });
    }
    return out;
  },
});

/** Receipt image plus other payments that used the same transaction ID. */
export const adminProof = query({
  args: { paymentId: v.id("payments") },
  handler: async (ctx, args) => {
    await requirePermission(ctx, "payments.review");
    const p = await ctx.db.get(args.paymentId);
    if (!p) return null;
    const others = p.payerTransactionRef
      ? (await ctx.db.query("payments").withIndex("by_transaction_ref", (q) => q.eq("payerTransactionRef", p.payerTransactionRef)).collect()).filter(
          (o) => o._id !== p._id,
        )
      : [];
    const duplicates = [];
    for (const o of others) {
      const u = await ctx.db.get(o.userId);
      duplicates.push({ reference: o.reference, status: o.status, customerEmail: accountLabel(u), createdAt: o.createdAt });
    }
    return {
      proofUrl: p.proofStorageId ? await ctx.storage.getUrl(p.proofStorageId) : null,
      duplicates,
    };
  },
});

/** Number of proofs waiting for a decision (admin nav badge). */
export const reviewCount = query({
  args: {},
  handler: async (ctx) => {
    await requirePermission(ctx, "payments.review");
    const pending = await ctx.db.query("payments").withIndex("by_status", (q) => q.eq("status", "pending")).take(500);
    return pending.filter(isAwaitingReview).length;
  },
});

/**
 * Records refund status (the money is returned to the customer outside the
 * app). Marking a payment refunded cancels the subscription it created.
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
    if (args.status === "refunded") await markRefunded(ctx, p, note);
    else await ctx.db.patch(p._id, { status: args.status, refundNote: note.slice(0, 500), updatedAt: Date.now() });
    await logAudit(ctx, { adminId: admin._id, action: `payment.${args.status}`, targetType: "payment", targetId: p._id, metadata: { reference: p.reference, note } });
  },
});

// ---------- Emails ----------

export const sendConfirmationEmail = internalAction({
  args: { email: v.string(), planName: v.string(), amount: v.number(), currency: v.string(), credits: v.number() },
  handler: async (_ctx, a) => {
    if (!emailConfigured()) return;
    const site = process.env.SITE_NAME ?? "Meethabesha";
    try {
      await sendEmail({
        to: a.email,
        subject: `Your ${site} ${a.planName} subscription is active`,
        text: `Thank you! We confirmed your payment and your ${a.planName} subscription is active. Amount paid: ${a.currency} ${a.amount}. Contact credits: ${a.credits}.`,
        html: `<p>Thank you! We confirmed your payment and your <strong>${escapeHtml(a.planName)}</strong> subscription is active.</p><p>Amount paid: ${a.currency} ${a.amount}<br/>Contact credits: ${a.credits}</p>`,
      });
    } catch (err) {
      console.error("Confirmation email failed", err instanceof Error ? err.message : "unknown");
    }
  },
});

export const sendRejectionEmail = internalAction({
  args: { email: v.string(), planName: v.string(), reference: v.string(), reason: v.string() },
  handler: async (_ctx, a) => {
    if (!emailConfigured()) return;
    const site = process.env.SITE_NAME ?? "Meethabesha";
    try {
      await sendEmail({
        to: a.email,
        subject: `We couldn't confirm your ${site} payment`,
        text: `We couldn't confirm your payment ${a.reference} for ${a.planName}. Reason: ${a.reason}. You can start again from the plans page or reply to contact support.`,
        html: `<p>We couldn't confirm your payment <strong>${escapeHtml(a.reference)}</strong> for ${escapeHtml(a.planName)}.</p><p>Reason: ${escapeHtml(a.reason)}</p><p>You can start again from the plans page or contact support.</p>`,
      });
    } catch (err) {
      console.error("Rejection email failed", err instanceof Error ? err.message : "unknown");
    }
  },
});

export const sendProofSubmittedEmail = internalAction({
  args: { to: v.string(), reference: v.string(), planName: v.string(), amount: v.number(), currency: v.string() },
  handler: async (_ctx, a) => {
    if (!emailConfigured()) return;
    const site = process.env.SITE_URL ?? "http://localhost:3000";
    try {
      await sendEmail({
        to: a.to,
        subject: `Payment proof to review: ${a.reference}`,
        text: `A customer submitted payment proof for ${a.planName} (${a.currency} ${a.amount}), payment ${a.reference}. Review it at ${site}/admin/payments`,
        html: `<p>A customer submitted payment proof for <strong>${escapeHtml(a.planName)}</strong> (${a.currency} ${a.amount}), payment ${escapeHtml(a.reference)}.</p><p><a href="${site}/admin/payments">Review it in the admin dashboard</a></p>`,
      });
    } catch (err) {
      console.error("Proof notification email failed", err instanceof Error ? err.message : "unknown");
    }
  },
});

// ---------- Maintenance (cron) ----------

/** Cancels pending payments that never received proof. Proofs awaiting review are left alone. */
export const cleanupStalePending = internalMutation({
  args: {},
  handler: async (ctx): Promise<number> => {
    const settings = await getSettings(ctx);
    const cutoff = Date.now() - settings.pendingPaymentTtlHours * 60 * 60 * 1000;
    const stale = await ctx.db
      .query("payments")
      .withIndex("by_status", (q) => q.eq("status", "pending").lt("createdAt", cutoff))
      .filter((q) => q.eq(q.field("proofSubmittedAt"), undefined))
      .take(200);
    const now = Date.now();
    for (const p of stale) {
      if (p.processedAt) continue;
      await ctx.db.patch(p._id, { status: "cancelled", failureReason: "abandoned", updatedAt: now });
    }
    return stale.length;
  },
});
