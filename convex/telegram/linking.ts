import { getAuthSessionId } from "@convex-dev/auth/server";
import { ConvexError, v } from "convex/values";
import { internalMutation, mutation, query } from "../_generated/server";
import { logAudit } from "../lib/audit";
import { getBotSettings } from "../lib/botConfig";
import { getViewer, requireUser } from "../lib/permissions";
import { enforceRateLimit } from "../lib/rateLimit";
import {
  accountByTelegramId,
  accountByUser,
  createLink,
  hashLinkToken,
  isLinkTokenShape,
  LINK_TOKEN_TTL_MS,
  maskEmail,
  newLinkToken,
  removeLink,
} from "../lib/telegram/accounts";
import { botConfigured, botUsername } from "../lib/telegram/api";
import { LINK_MAX_AGE_S, SIGN_IN_MAX_AGE_S, verifyInitData } from "../lib/telegram/initData";
import { locale } from "../lib/validators";

/**
 * Linking a website account to Telegram.
 *
 * Website-initiated (two authenticated steps, so a leaked code alone is useless):
 *   1. createLinkToken (signed-in user)  -> single-use code, only its hash is stored, 10-minute expiry
 *   2. bot receives /start link_<code>   -> claimLinkToken binds the code to that Telegram id
 *   3. confirmLink (same signed-in user) -> the user confirms the Telegram name shown, link created
 *
 * Mini App-initiated: the user signs in with their password inside the Mini
 * App, then linkFromMiniApp verifies the Telegram-signed initData.
 *
 * Never matches anyone by Telegram username.
 */

const TOKEN_RATE = { max: 6, windowMs: 60 * 60 * 1000 };

/** What the website needs to show Telegram links and buttons. No secrets. */
export const publicConfig = query({
  args: {},
  handler: async (ctx) => {
    const s = await getBotSettings(ctx);
    return { botUsername: botUsername(), botConfigured: botConfigured(), miniAppEnabled: s.miniAppEnabled };
  },
});

export const myLink = query({
  args: {},
  handler: async (ctx) => {
    const user = await requireUser(ctx);
    const account = await accountByUser(ctx, user._id);
    const now = Date.now();
    const latest = await ctx.db
      .query("telegramLinkTokens")
      .withIndex("by_user", (q) => q.eq("userId", user._id))
      .order("desc")
      .first();
    const pending =
      latest && !latest.usedAt && !latest.revokedAt && latest.expiresAt > now
        ? {
            tokenId: latest._id,
            claimed: !!latest.claimedByTelegramId,
            claimedName: latest.claimedName ?? null,
            claimedUsername: latest.claimedUsername ?? null,
            claimedAt: latest.claimedAt ?? null,
            expiresAt: latest.expiresAt,
          }
        : null;
    return {
      botUsername: botUsername(),
      adultConfirmed: !!user.adultConfirmedAt,
      linked: account
        ? {
            username: account.username ?? null,
            firstName: account.firstName ?? null,
            linkedAt: account.linkedAt,
            linkedVia: account.linkedVia,
            notifications: account.notifications,
            locale: account.locale,
            botBlocked: !!account.botBlocked,
          }
        : null,
      pending: account ? null : pending,
    };
  },
});

/** Step 1: a single-use pairing code for the bot's /start deep link. */
export const createLinkToken = mutation({
  args: {},
  handler: async (ctx) => {
    const user = await requireUser(ctx);
    if (await accountByUser(ctx, user._id)) {
      throw new ConvexError({ code: "USER_TAKEN", message: "Your account is already linked to Telegram." });
    }
    if (!user.adultConfirmedAt) {
      throw new ConvexError({ code: "ADULT_REQUIRED", message: "Please confirm you are 18 or older first." });
    }
    await enforceRateLimit(ctx, `tglink:${user._id}`, TOKEN_RATE);
    const now = Date.now();
    // Only one live code per user.
    const open = await ctx.db.query("telegramLinkTokens").withIndex("by_user", (q) => q.eq("userId", user._id)).collect();
    for (const t of open) if (!t.usedAt && !t.revokedAt) await ctx.db.patch(t._id, { revokedAt: now });

    const token = newLinkToken();
    const expiresAt = now + LINK_TOKEN_TTL_MS;
    await ctx.db.insert("telegramLinkTokens", { userId: user._id, tokenHash: await hashLinkToken(token), expiresAt, createdAt: now });
    const bot = botUsername();
    return {
      expiresAt,
      startParam: `link_${token}`,
      deepLink: bot ? `https://t.me/${bot}?start=link_${token}` : null,
    };
  },
});

/**
 * Step 2 (bot, authenticated webhook): binds the code to the Telegram account
 * that sent it. A code claimed by one Telegram id can never be claimed by
 * another; a conflicting claim cancels the code.
 */
export const claimLinkToken = internalMutation({
  args: {
    token: v.string(),
    telegramUser: v.object({ id: v.number(), username: v.optional(v.string()), first_name: v.optional(v.string()), language_code: v.optional(v.string()) }),
  },
  handler: async (ctx, { token, telegramUser }) => {
    if (!isLinkTokenShape(token)) return { status: "invalid" as const };
    const tgId = String(telegramUser.id);
    const tokenHash = await hashLinkToken(token);
    const rec = await ctx.db.query("telegramLinkTokens").withIndex("by_hash", (q) => q.eq("tokenHash", tokenHash)).unique();
    const now = Date.now();
    if (!rec || rec.usedAt || rec.revokedAt || rec.expiresAt <= now) return { status: "invalid" as const };
    if (rec.claimedByTelegramId && rec.claimedByTelegramId !== tgId) {
      await ctx.db.patch(rec._id, { revokedAt: now });
      await logAudit(ctx, { action: "telegram.link_conflict", targetType: "user", targetId: rec.userId, metadata: { first: rec.claimedByTelegramId, second: tgId } });
      return { status: "conflict" as const };
    }
    const existing = await accountByTelegramId(ctx, tgId);
    if (existing && existing.userId !== rec.userId) return { status: "telegramTaken" as const };
    const user = await ctx.db.get(rec.userId);
    if (!user || (user.status ?? "active") !== "active") return { status: "invalid" as const };
    if (existing) return { status: "alreadyLinked" as const, email: maskEmail(user.email) };
    if (await accountByUser(ctx, rec.userId)) return { status: "userTaken" as const };
    const name = [telegramUser.first_name].filter(Boolean).join(" ").slice(0, 64) || "Telegram user";
    await ctx.db.patch(rec._id, {
      claimedByTelegramId: tgId,
      claimedName: name,
      claimedUsername: telegramUser.username?.slice(0, 64),
      claimedLocale: telegramUser.language_code?.toLowerCase().startsWith("am") ? "am" : "en",
      claimedAt: now,
    });
    return { status: "claimed" as const, name, email: maskEmail(user.email) };
  },
});

/** Step 3: the signed-in website user confirms the Telegram account that claimed their code. */
export const confirmLink = mutation({
  args: { tokenId: v.id("telegramLinkTokens") },
  handler: async (ctx, args) => {
    const user = await requireUser(ctx);
    const rec = await ctx.db.get(args.tokenId);
    const now = Date.now();
    if (!rec || rec.userId !== user._id || rec.usedAt || rec.revokedAt || rec.expiresAt <= now || !rec.claimedByTelegramId) {
      throw new ConvexError({ code: "LINK_INVALID", message: "This link request has expired. Please start again." });
    }
    await ctx.db.patch(rec._id, { usedAt: now });
    await createLink(
      ctx,
      user,
      { id: Number(rec.claimedByTelegramId), username: rec.claimedUsername, first_name: rec.claimedName, language_code: rec.claimedLocale },
      "website",
    );
  },
});

export const cancelLink = mutation({
  args: { tokenId: v.id("telegramLinkTokens") },
  handler: async (ctx, args) => {
    const user = await requireUser(ctx);
    const rec = await ctx.db.get(args.tokenId);
    if (rec && rec.userId === user._id && !rec.usedAt && !rec.revokedAt) await ctx.db.patch(rec._id, { revokedAt: Date.now() });
  },
});

/**
 * Mini App linking: the caller is signed in with their password inside the
 * Mini App, and proves control of the Telegram account with initData signed by
 * Telegram for our bot. The current session is then tracked as a Telegram
 * session, so unlinking signs the Mini App out.
 */
export const linkFromMiniApp = mutation({
  args: { initData: v.string() },
  handler: async (ctx, args) => {
    const user = await requireUser(ctx);
    await enforceRateLimit(ctx, `tglink:${user._id}`, TOKEN_RATE);
    const res = await verifyInitData(args.initData, process.env.TELEGRAM_BOT_TOKEN, { maxAgeSeconds: LINK_MAX_AGE_S });
    if (!res.ok) throw new ConvexError({ code: "TELEGRAM_INVALID", message: "Please reopen the app from Telegram and try again." });
    const account = await createLink(ctx, user, res.user, "miniapp");
    const raw = await getAuthSessionId(ctx);
    const sessionId = raw ? ctx.db.normalizeId("authSessions", raw) : null;
    if (sessionId) {
      const tracked = await ctx.db.query("telegramSessions").withIndex("by_session", (q) => q.eq("sessionId", sessionId)).first();
      if (!tracked) await ctx.db.insert("telegramSessions", { sessionId, userId: user._id, telegramUserId: account.telegramUserId, createdAt: Date.now() });
    }
    return { linked: true };
  },
});

export const unlink = mutation({
  args: {},
  handler: async (ctx) => {
    const user = await requireUser(ctx);
    const removed = await removeLink(ctx, user._id, { adminId: user._id, reason: "user_request" });
    if (!removed) throw new ConvexError("Telegram is not linked.");
  },
});

export const updateTelegramSettings = mutation({
  args: { notifications: v.optional(v.boolean()), locale: v.optional(locale) },
  handler: async (ctx, args) => {
    const user = await requireUser(ctx);
    const account = await accountByUser(ctx, user._id);
    if (!account) throw new ConvexError("Telegram is not linked.");
    const patch: { notifications?: boolean; locale?: "en" | "am" } = {};
    if (args.notifications !== undefined) patch.notifications = args.notifications;
    if (args.locale) patch.locale = args.locale;
    await ctx.db.patch(account._id, patch);
  },
});

/**
 * Mini App start-up check: does the signed-in session belong to the Telegram
 * user who opened the app? initData is verified here on the server.
 *  - match:    linked to this Telegram account
 *  - unlinked: signed in (e.g. with a password) but not linked yet
 *  - mismatch: signed in as an account linked to a different Telegram user -> sign out
 *  - invalid:  initData missing, forged or stale
 *  - signedOut: the session was revoked (e.g. Telegram unlinked) or the account closed
 */
export const miniAppIdentity = query({
  args: { initData: v.string() },
  handler: async (ctx, args) => {
    const res = await verifyInitData(args.initData, process.env.TELEGRAM_BOT_TOKEN, { maxAgeSeconds: SIGN_IN_MAX_AGE_S });
    if (!res.ok) return { status: "invalid" as const };
    // A revoked or expired session reads as signed out (the shell then signs in again via Telegram).
    const user = await getViewer(ctx);
    if (!user) return { status: "signedOut" as const };
    const account = await accountByUser(ctx, user._id);
    if (!account) {
      const other = await accountByTelegramId(ctx, String(res.user.id));
      return { status: other ? ("mismatch" as const) : ("unlinked" as const), adultConfirmed: !!user.adultConfirmedAt };
    }
    return { status: account.telegramUserId === String(res.user.id) ? ("match" as const) : ("mismatch" as const), adultConfirmed: !!user.adultConfirmedAt };
  },
});
