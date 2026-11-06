import { ConvexError } from "convex/values";
import { internal } from "../../_generated/api";
import type { Doc, Id } from "../../_generated/dataModel";
import type { MutationCtx, QueryCtx } from "../../_generated/server";
import { logAudit } from "../audit";
import { localeFromLanguageCode } from "../i18n";
import { bumpStat } from "./stats";

/**
 * Telegram <-> website account links. Identity is always the numeric Telegram
 * user id taken from an authenticated source (the secret-token webhook or
 * HMAC-verified Mini App initData). Usernames are display-only and are never
 * used to find or authenticate anyone.
 */

export type VerifiedTelegramUser = {
  id: number;
  username?: string;
  first_name?: string;
  language_code?: string;
};

export async function accountByTelegramId(ctx: QueryCtx, telegramUserId: string) {
  return await ctx.db
    .query("telegramAccounts")
    .withIndex("by_telegram", (q) => q.eq("telegramUserId", telegramUserId))
    .unique();
}

export async function accountByUser(ctx: QueryCtx, userId: Id<"users">) {
  return await ctx.db
    .query("telegramAccounts")
    .withIndex("by_user", (q) => q.eq("userId", userId))
    .unique();
}

/** The linked, active website user for a Telegram id, or null. */
export async function linkedUser(ctx: QueryCtx, telegramUserId: string): Promise<{ account: Doc<"telegramAccounts">; user: Doc<"users"> } | null> {
  const account = await accountByTelegramId(ctx, telegramUserId);
  if (!account) return null;
  const user = await ctx.db.get(account.userId);
  if (!user || (user.status ?? "active") !== "active") return null;
  return { account, user };
}

/**
 * Creates the link. Uniqueness is checked both ways inside the calling
 * mutation (a serializable transaction), so two concurrent links for the same
 * Telegram id or the same user cannot both commit.
 */
export async function createLink(
  ctx: MutationCtx,
  user: Doc<"users">,
  tg: VerifiedTelegramUser,
  via: "website" | "miniapp",
): Promise<Doc<"telegramAccounts">> {
  const telegramUserId = String(tg.id);
  const byTelegram = await accountByTelegramId(ctx, telegramUserId);
  const byUser = await accountByUser(ctx, user._id);
  if (byTelegram && byUser && byTelegram._id === byUser._id) return byTelegram; // already linked to each other
  if (byTelegram) throw new ConvexError({ code: "TELEGRAM_TAKEN", message: "This Telegram account is already linked to another account." });
  if (byUser) throw new ConvexError({ code: "USER_TAKEN", message: "Your account is already linked to another Telegram account." });
  if (!user.adultConfirmedAt) throw new ConvexError({ code: "ADULT_REQUIRED", message: "Please confirm you are 18 or older first." });

  const now = Date.now();
  const id = await ctx.db.insert("telegramAccounts", {
    userId: user._id,
    telegramUserId,
    username: tg.username?.slice(0, 64),
    firstName: tg.first_name?.slice(0, 64),
    locale: localeFromLanguageCode(tg.language_code),
    notifications: true,
    linkedVia: via,
    linkedAt: now,
    lastSeenAt: now,
  });
  await logAudit(ctx, {
    adminId: user._id,
    action: "telegram.linked",
    targetType: "user",
    targetId: user._id,
    metadata: { via, telegramUserId },
  });
  await bumpStat(ctx, "links");
  // Tell both sides: a bot message, and an email so an unexpected link is noticed.
  await ctx.scheduler.runAfter(0, internal.telegram.notify.linked, { userId: user._id });
  return (await ctx.db.get(id))!;
}

/** Deletes the Convex Auth sessions (and refresh tokens) created through Telegram for this user. */
export async function revokeTelegramSessions(ctx: MutationCtx, userId: Id<"users">) {
  const rows = await ctx.db.query("telegramSessions").withIndex("by_user", (q) => q.eq("userId", userId)).collect();
  for (const r of rows) {
    const tokens = await ctx.db
      .query("authRefreshTokens")
      .withIndex("sessionId", (q) => q.eq("sessionId", r.sessionId))
      .collect();
    for (const t of tokens) await ctx.db.delete(t._id);
    if (await ctx.db.get(r.sessionId)) await ctx.db.delete(r.sessionId);
    await ctx.db.delete(r._id);
  }
  return rows.length;
}

/**
 * Unlinks Telegram from a user: removes the link, revokes every Telegram
 * session (the Mini App is signed out at once, see `authUserId`), and clears
 * bot chat state and unused pairing tokens.
 */
export async function removeLink(
  ctx: MutationCtx,
  userId: Id<"users">,
  actor: { adminId?: Id<"users">; reason: string },
) {
  const account = await accountByUser(ctx, userId);
  const sessions = await revokeTelegramSessions(ctx, userId);
  const tokens = await ctx.db.query("telegramLinkTokens").withIndex("by_user", (q) => q.eq("userId", userId)).collect();
  for (const t of tokens) await ctx.db.delete(t._id);
  if (!account) return false;
  const state = await ctx.db
    .query("telegramChatState")
    .withIndex("by_telegram", (q) => q.eq("telegramUserId", account.telegramUserId))
    .unique();
  if (state) await ctx.db.delete(state._id);
  await ctx.db.delete(account._id);
  await logAudit(ctx, {
    adminId: actor.adminId,
    action: "telegram.unlinked",
    targetType: "user",
    targetId: userId,
    metadata: { reason: actor.reason.slice(0, 200), sessionsRevoked: sessions },
  });
  await bumpStat(ctx, "unlinks");
  return true;
}

// ---------- Pairing tokens ----------

export const LINK_TOKEN_TTL_MS = 10 * 60 * 1000;

function toBase64Url(bytes: Uint8Array) {
  let bin = "";
  for (const b of bytes) bin += String.fromCharCode(b);
  return btoa(bin).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

export function newLinkToken() {
  return toBase64Url(crypto.getRandomValues(new Uint8Array(32)));
}

export async function hashLinkToken(token: string) {
  const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(`tg-link:${token}`)));
  return [...digest].map((b) => b.toString(16).padStart(2, "0")).join("");
}

export function isLinkTokenShape(token: string) {
  return /^[A-Za-z0-9_-]{43}$/.test(token);
}

export function maskEmail(email: string | undefined | null) {
  if (!email) return "your account";
  const [name, domain] = email.split("@");
  if (!domain) return "your account";
  return `${name.slice(0, 1)}${"•".repeat(Math.max(2, Math.min(6, name.length - 1)))}@${domain}`;
}
