import { v } from "convex/values";
import { internalMutation } from "../_generated/server";
import { logAudit } from "../lib/audit";
import { localeFromLanguageCode } from "../lib/i18n";
import { hashOwnerLinkToken, isTokenShape, tokenSecretConfigured } from "../lib/meetings/tokens";

/**
 * Telegram for profile owners (who have no accounts). An admin creates a
 * single-use setup link (t.me/<bot>?start=mo_<token>) for one profile and
 * hands it to the owner. When the owner starts the bot with it, the chat id
 * from the authenticated webhook update is bound to that profile. A Telegram
 * username is never used: bots cannot start conversations, and usernames
 * can change hands.
 */

/** Called by the bot for `/start mo_<token>`. */
export const claim = internalMutation({
  args: { token: v.string(), chatId: v.string(), languageCode: v.optional(v.string()) },
  handler: async (ctx, a) => {
    if (!isTokenShape(a.token) || !tokenSecretConfigured() || !/^\d{1,20}$/.test(a.chatId)) return { status: "invalid" as const };
    const tokenHash = await hashOwnerLinkToken(a.token);
    const row = await ctx.db.query("meetingOwnerLinkTokens").withIndex("by_hash", (q) => q.eq("tokenHash", tokenHash)).unique();
    const now = Date.now();
    if (!row || row.usedAt || row.revokedAt || row.expiresAt <= now) return { status: "invalid" as const };
    const profile = await ctx.db.get(row.profileId);
    if (!profile) return { status: "invalid" as const };
    await ctx.db.patch(row._id, { usedAt: now });
    const existing = await ctx.db.query("meetingOwnerChannels").withIndex("by_profile", (q) => q.eq("profileId", row.profileId)).unique();
    const patch = { telegramChatId: a.chatId, telegramLinkedAt: now, telegramBlockedAt: undefined, telegramOptOutAt: undefined, updatedAt: now };
    let locale = localeFromLanguageCode(a.languageCode);
    if (existing) {
      await ctx.db.patch(existing._id, patch);
      locale = existing.locale;
    } else {
      await ctx.db.insert("meetingOwnerChannels", { profileId: row.profileId, locale, ...patch });
    }
    await logAudit(ctx, {
      action: "meeting.owner_telegram_linked",
      targetType: "profile",
      targetId: row.profileId,
      metadata: { chat: `•••${a.chatId.slice(-3)}`, linkCreatedBy: row.createdBy },
    });
    return { status: "linked" as const, locale };
  },
});

/** `/stopmeetings`: the owner withdraws consent to Telegram meeting notifications. */
export const optOut = internalMutation({
  args: { chatId: v.string() },
  handler: async (ctx, { chatId }) => {
    const rows = await ctx.db.query("meetingOwnerChannels").withIndex("by_telegram_chat", (q) => q.eq("telegramChatId", chatId)).collect();
    const now = Date.now();
    for (const r of rows) {
      if (r.telegramOptOutAt) continue;
      await ctx.db.patch(r._id, { telegramOptOutAt: now, updatedAt: now });
      await logAudit(ctx, { action: "meeting.owner_telegram_opted_out", targetType: "profile", targetId: r.profileId });
    }
    return { count: rows.length, locale: rows[0]?.locale ?? null };
  },
});

/** The owner blocked (or unblocked) the bot. */
export const setBlocked = internalMutation({
  args: { chatId: v.string(), blocked: v.boolean() },
  handler: async (ctx, { chatId, blocked }) => {
    const rows = await ctx.db.query("meetingOwnerChannels").withIndex("by_telegram_chat", (q) => q.eq("telegramChatId", chatId)).collect();
    const now = Date.now();
    for (const r of rows) {
      if (!!r.telegramBlockedAt === blocked) continue;
      await ctx.db.patch(r._id, { telegramBlockedAt: blocked ? now : undefined, updatedAt: now });
    }
  },
});
