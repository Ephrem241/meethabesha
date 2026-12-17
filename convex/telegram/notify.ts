import { v } from "convex/values";
import { internal } from "../_generated/api";
import type { Id } from "../_generated/dataModel";
import { internalAction, internalMutation, internalQuery } from "../_generated/server";
import { emailConfigured, sendEmail } from "../lib/email";
import { t, type Locale } from "../lib/i18n";
import { accountByUser } from "../lib/telegram/accounts";
import { botConfigured, callTelegram, isPublicHttps, siteUrl, TelegramApiError } from "../lib/telegram/api";
import type { InlineKeyboard } from "../lib/telegram/types";

/**
 * Proactive bot messages. All are no-ops when the bot is not configured, the
 * user has no linked Telegram account, or (for non-essential messages) the
 * user turned notifications off. Message text never includes contact details.
 */

const siteName = () => process.env.SITE_NAME ?? "Meethabesha";

export const recipient = internalQuery({
  args: { userId: v.id("users") },
  handler: async (ctx, { userId }) => {
    const account = await accountByUser(ctx, userId);
    const user = await ctx.db.get(userId);
    if (!account || !user) return null;
    return {
      telegramUserId: account.telegramUserId,
      locale: account.locale,
      notifications: account.notifications,
      botBlocked: !!account.botBlocked,
      email: user.email ?? null,
      telegramName: account.username ? `@${account.username}` : (account.firstName ?? "Telegram"),
    };
  },
});

/** Linked Telegram chat for a password reset, looked up by account email. */
export const resetRecipient = internalQuery({
  args: { email: v.string() },
  handler: async (ctx, { email }) => {
    const user = await ctx.db.query("users").withIndex("email", (q) => q.eq("email", email)).first();
    if (!user) return null;
    const account = await accountByUser(ctx, user._id);
    if (!account || account.botBlocked) return null;
    return { telegramUserId: account.telegramUserId, locale: account.locale };
  },
});

export const markBlocked = internalMutation({
  args: { telegramUserId: v.string(), blocked: v.boolean() },
  handler: async (ctx, args) => {
    const account = await ctx.db
      .query("telegramAccounts")
      .withIndex("by_telegram", (q) => q.eq("telegramUserId", args.telegramUserId))
      .unique();
    if (account && !!account.botBlocked !== args.blocked) await ctx.db.patch(account._id, { botBlocked: args.blocked });
  },
});

/** Sends a plain-text message; records when the user has blocked the bot. Returns false on failure. */
export const send = internalAction({
  args: { telegramUserId: v.string(), text: v.string(), keyboard: v.optional(v.any()), protect: v.optional(v.boolean()) },
  handler: async (ctx, a): Promise<boolean> => {
    if (!botConfigured()) return false;
    try {
      await callTelegram("sendMessage", {
        chat_id: a.telegramUserId,
        text: a.text.slice(0, 4096),
        reply_markup: a.keyboard as InlineKeyboard | undefined,
        protect_content: a.protect ?? false,
        link_preview_options: { is_disabled: true },
      });
      return true;
    } catch (e) {
      if (e instanceof TelegramApiError && e.isBlocked) await ctx.runMutation(internal.telegram.notify.markBlocked, { telegramUserId: a.telegramUserId, blocked: true });
      else console.error("Telegram send failed", e instanceof Error ? e.message : "unknown");
      return false;
    }
  },
});

/** After a link is created: confirm in Telegram and email the account owner (takeover detection). */
export const linked = internalAction({
  args: { userId: v.id("users") },
  handler: async (ctx, { userId }) => {
    const r = await ctx.runQuery(internal.telegram.notify.recipient, { userId });
    if (!r) return;
    await ctx.runAction(internal.telegram.notify.send, {
      telegramUserId: r.telegramUserId,
      text: t(r.locale, "link.success", { email: r.email ?? "", site: siteName() }),
    });
    if (r.email && emailConfigured()) {
      const site = siteName();
      const url = `${process.env.SITE_URL ?? ""}/dashboard/settings`;
      try {
        await sendEmail({
          to: r.email,
          subject: `Telegram connected to your ${site} account`,
          text: `The Telegram account ${r.telegramName} was linked to your ${site} account. If this wasn't you, unlink it now at ${url} and change your password.`,
          html: `<p>The Telegram account <strong>${escapeHtml(r.telegramName)}</strong> was linked to your ${escapeHtml(site)} account.</p><p>If this wasn't you, <a href="${url}">unlink it now</a> and change your password.</p>`,
        });
      } catch (e) {
        console.error("Link email failed", e instanceof Error ? e.message : "unknown");
      }
    }
  },
});

export const paymentInfo = internalQuery({
  args: { paymentId: v.id("payments") },
  handler: async (ctx, { paymentId }) => {
    const p = await ctx.db.get(paymentId);
    if (!p) return null;
    return {
      userId: p.userId,
      status: p.status,
      reference: p.reference,
      planName: p.planSnapshot.name,
      credits: p.planSnapshot.contactAllowance,
      reason: p.reviewNote ?? "",
      failureReason: p.failureReason ?? null,
      amount: p.currency === "XTR" ? `${p.amount} ⭐` : `${p.currency} ${p.amount}`,
      reviewedBy: p.reviewedBy ?? null,
    };
  },
});

/** Manual payment approved or rejected by staff (respects the user's notification setting). */
export const paymentResult = internalAction({
  args: { paymentId: v.id("payments") },
  handler: async (ctx, { paymentId }) => {
    if (!botConfigured()) return;
    const p = await ctx.runQuery(internal.telegram.notify.paymentInfo, { paymentId });
    if (!p) return;
    const r = await ctx.runQuery(internal.telegram.notify.recipient, { userId: p.userId });
    if (!r || !r.notifications || r.botBlocked) return;
    let text: string | null = null;
    if (p.status === "success") text = t(r.locale, "membership.paymentSuccess", { plan: p.planName, credits: p.credits });
    else if (p.status === "failed" && p.failureReason === "proof_rejected")
      text = t(r.locale, "membership.paymentRejected", { plan: p.planName, reference: p.reference, reason: p.reason });
    else if (p.status === "refunded") text = t(r.locale, "membership.paymentRefunded", { reference: p.reference });
    if (text) await ctx.runAction(internal.telegram.notify.send, { telegramUserId: r.telegramUserId, text });
  },
});

// ---------- Super VVIP profile inquiries ----------

/** A URL button, only when the site has a public https address (Telegram rejects others). */
function openButton(locale: Locale, path: string): InlineKeyboard | undefined {
  const url = `${siteUrl()}${path}`;
  return isPublicHttps(url) ? { inline_keyboard: [[{ text: t(locale, "inquiry.open"), url }]] } : undefined;
}

/** Active admins / super admins (the roles with inquiries.manage, support.manage and payments.review) who linked Telegram. */
export const inquiryStaffRecipients = internalQuery({
  args: {},
  handler: async (ctx) => {
    const out: { userId: Id<"users">; telegramUserId: string; locale: Locale }[] = [];
    for (const role of ["admin", "super_admin"] as const) {
      const users = await ctx.db.query("users").withIndex("by_role", (q) => q.eq("role", role)).collect();
      for (const u of users) {
        if ((u.status ?? "active") !== "active") continue;
        const account = await accountByUser(ctx, u._id);
        if (account && !account.botBlocked) out.push({ userId: u._id, telegramUserId: account.telegramUserId, locale: account.locale });
      }
    }
    return out;
  },
});

/** Tells staff on Telegram that a Super VVIP member wrote. Never includes message text. */
export const inquiryToStaff = internalAction({
  args: { conversationId: v.id("profileInquiries"), profileRef: v.string() },
  handler: async (ctx, a) => {
    if (!botConfigured()) return;
    const staff = await ctx.runQuery(internal.telegram.notify.inquiryStaffRecipients, {});
    for (const s of staff) {
      await ctx.runAction(internal.telegram.notify.send, {
        telegramUserId: s.telegramUserId,
        text: t(s.locale, "inquiry.staffNew", { ref: a.profileRef }),
        keyboard: openButton(s.locale, `/admin/inquiries/${a.conversationId}`),
      });
    }
  },
});

/** Tells the member on Telegram that staff replied (respects their notification setting). */
export const inquiryReplyToMember = internalAction({
  args: { conversationId: v.id("profileInquiries"), userId: v.id("users"), profileRef: v.string() },
  handler: async (ctx, a) => {
    if (!botConfigured()) return;
    const r = await ctx.runQuery(internal.telegram.notify.recipient, { userId: a.userId });
    if (!r || !r.notifications || r.botBlocked) return;
    await ctx.runAction(internal.telegram.notify.send, {
      telegramUserId: r.telegramUserId,
      text: t(r.locale, "inquiry.memberReply", { ref: a.profileRef }),
      keyboard: openButton(r.locale, `/dashboard/inquiries/${a.conversationId}`),
    });
  },
});

/** Tells staff on Telegram that someone wrote to customer support. Never includes message text. */
export const supportToStaff = internalAction({
  args: { conversationId: v.id("supportConversations"), topic: v.string() },
  handler: async (ctx, a) => {
    if (!botConfigured()) return;
    const staff = await ctx.runQuery(internal.telegram.notify.inquiryStaffRecipients, {});
    for (const s of staff) {
      await ctx.runAction(internal.telegram.notify.send, {
        telegramUserId: s.telegramUserId,
        text: t(s.locale, "support.staffNew", { topic: a.topic }),
        keyboard: openButton(s.locale, `/admin/support/${a.conversationId}`),
      });
    }
  },
});

/**
 * Tells staff on Telegram that a customer is subscribing: "proof" when a receipt
 * is waiting for review, "activated" when a membership starts (manual approval
 * or Telegram Stars). The admin who approved the payment isn't told about it.
 * Never includes the customer's name, email or transaction ID.
 */
export const subscriptionToStaff = internalAction({
  args: { paymentId: v.id("payments"), event: v.union(v.literal("proof"), v.literal("activated")) },
  handler: async (ctx, { paymentId, event }) => {
    if (!botConfigured()) return;
    const p = await ctx.runQuery(internal.telegram.notify.paymentInfo, { paymentId });
    if (!p) return;
    const staff = await ctx.runQuery(internal.telegram.notify.inquiryStaffRecipients, {});
    for (const s of staff) {
      if (event === "activated" && s.userId === p.reviewedBy) continue;
      await ctx.runAction(internal.telegram.notify.send, {
        telegramUserId: s.telegramUserId,
        text: t(s.locale, event === "proof" ? "payment.staffProof" : "payment.staffActivated", { plan: p.planName, amount: p.amount, reference: p.reference }),
        keyboard: openButton(s.locale, event === "proof" ? "/admin/payments" : `/admin/customers/${p.userId}`),
      });
    }
  },
});

/** Tells the user on Telegram that support replied (respects their notification setting). */
export const supportReplyToMember = internalAction({
  args: { userId: v.id("users") },
  handler: async (ctx, a) => {
    if (!botConfigured()) return;
    const r = await ctx.runQuery(internal.telegram.notify.recipient, { userId: a.userId });
    if (!r || !r.notifications || r.botBlocked) return;
    await ctx.runAction(internal.telegram.notify.send, {
      telegramUserId: r.telegramUserId,
      text: t(r.locale, "support.memberReply"),
      keyboard: openButton(r.locale, "/dashboard/support"),
    });
  },
});

function escapeHtml(s: string) {
  return s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);
}
