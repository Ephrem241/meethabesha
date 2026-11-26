import { ConvexError } from "convex/values";
import type { Id } from "../_generated/dataModel";
import type { QueryCtx } from "../_generated/server";

/**
 * Optional, private usernames. Used only to sign in instead of an email; never
 * shown to other members. Stored lowercased so lookups are case-insensitive.
 */
export const USERNAME_RE = /^[a-z][a-z0-9_]{2,19}$/;
export const USERNAME_RULES = "3–20 characters: letters, numbers and underscores, starting with a letter.";

const RESERVED = new Set([
  "admin", "administrator", "root", "system", "staff", "support", "help", "helpdesk", "moderator", "mod",
  "owner", "official", "security", "team", "meethabesha", "habesha", "habeshahookup", "telegram", "bot",
  "api", "www", "mail", "email", "login", "logout", "register", "signin", "signup", "account", "accounts",
  "settings", "dashboard", "profile", "profiles", "billing", "payments", "null", "undefined", "anonymous",
]);

export function normalizeUsername(raw: string): string {
  return raw.trim().replace(/^@/, "").toLowerCase();
}

/** Normalizes and validates a username; throws a user-facing error when invalid. */
export function validateUsername(raw: string): string {
  const u = normalizeUsername(raw);
  if (!USERNAME_RE.test(u)) throw new ConvexError(`Username must be ${USERNAME_RULES}`);
  if (RESERVED.has(u)) throw new ConvexError("That username isn't available.");
  return u;
}

/** Throws when another account already uses `username` (already normalized). */
export async function assertUsernameAvailable(ctx: QueryCtx, username: string, selfId: Id<"users">) {
  const taken = await ctx.db
    .query("users")
    .withIndex("by_username", (q) => q.eq("username", username))
    .filter((q) => q.neq(q.field("_id"), selfId))
    .first();
  if (taken) throw new ConvexError("That username is taken.");
}

/**
 * Password-login ID of an account created without an email. Convex Auth keys
 * password accounts by `profile.email`; this value is used there instead and
 * is never stored as the user's email. It can't collide with a real email
 * (no "@").
 */
const USERNAME_LOGIN_PREFIX = "username:";
export function usernameLoginId(username: string): string {
  return USERNAME_LOGIN_PREFIX + username;
}
export function isUsernameLoginId(id: string): boolean {
  return id.startsWith(USERNAME_LOGIN_PREFIX) && USERNAME_RE.test(id.slice(USERNAME_LOGIN_PREFIX.length));
}

/** How staff screens name an account: email, else @username, else closed. */
export function accountLabel(u: { email?: string; username?: string; status?: string } | null | undefined): string {
  if (!u || u.status === "closed") return "(closed account)";
  return u.email ?? (u.username ? `@${u.username}` : "(no email)");
}

/**
 * The password-login ID for an "email or username" identifier. Emails pass
 * through; usernames are resolved with `lookup` (to the account's email, or
 * its username login ID when it has no email). An unknown username throws the
 * same error Convex Auth throws for an unknown email, so the two can't be told
 * apart (no account enumeration).
 */
export async function resolveSignInEmail(
  identifier: unknown,
  lookup: (username: string) => Promise<string | null>,
): Promise<string> {
  const raw = typeof identifier === "string" ? identifier.trim() : "";
  if (raw.includes("@")) return raw.toLowerCase();
  const u = normalizeUsername(raw);
  const email = USERNAME_RE.test(u) ? await lookup(u) : null;
  if (!email) throw new Error("InvalidAccountId");
  return email;
}
