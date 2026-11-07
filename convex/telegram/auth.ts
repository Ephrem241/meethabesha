import { v } from "convex/values";
import { internalMutation } from "../_generated/server";
import { getBotSettings } from "../lib/botConfig";
import { tryRateLimit } from "../lib/rateLimit";
import { linkedUser } from "../lib/telegram/accounts";
import { SIGN_IN_MAX_AGE_S, verifyInitData } from "../lib/telegram/initData";
import { bumpStat } from "../lib/telegram/stats";

/** Lifetime of a session created by Telegram sign-in (shorter than password sessions). */
export const TELEGRAM_SESSION_MS = 7 * 24 * 60 * 60 * 1000;

/**
 * Backs the "telegram" Convex Auth credentials provider (convex/auth.ts).
 *
 * Signs a Mini App user in only when:
 *  - initData carries a valid HMAC for our bot token and is fresh,
 *  - the numeric Telegram id is linked to an account (never by username),
 *  - that account is active and has confirmed it is 21 or older.
 *
 * The session is created here (not by Convex Auth) so it can be recorded in
 * `telegramSessions` and revoked when Telegram is unlinked. Convex Auth's
 * sign-in uses a session id returned by `authorize` as-is.
 */
export const signInWithInitData = internalMutation({
  args: { initData: v.string() },
  handler: async (ctx, args) => {
    const settings = await getBotSettings(ctx);
    if (!settings.miniAppEnabled) return null;
    const res = await verifyInitData(args.initData, process.env.TELEGRAM_BOT_TOKEN, { maxAgeSeconds: SIGN_IN_MAX_AGE_S });
    if (!res.ok) return null;
    const telegramUserId = String(res.user.id);
    if (!(await tryRateLimit(ctx, `tgauth:${telegramUserId}`, { max: 30, windowMs: 10 * 60 * 1000 }))) return null;
    const linked = await linkedUser(ctx, telegramUserId);
    if (!linked || !linked.user.adultConfirmedAt) return null;

    const now = Date.now();
    const sessionId = await ctx.db.insert("authSessions", { userId: linked.user._id, expirationTime: now + TELEGRAM_SESSION_MS });
    await ctx.db.insert("telegramSessions", { sessionId, userId: linked.user._id, telegramUserId, createdAt: now });
    await ctx.db.patch(linked.account._id, { lastSeenAt: now });
    await bumpStat(ctx, "miniapp_signins");
    return { userId: linked.user._id, sessionId };
  },
});
