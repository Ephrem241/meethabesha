import { ConvexError } from "convex/values";
import type { Doc, Id } from "../_generated/dataModel";
import type { MutationCtx, QueryCtx } from "../_generated/server";
import { enforceRateLimit, tryRateLimit } from "./rateLimit";
import { assertUsernameAvailable, isUsernameLoginId, normalizeUsername, USERNAME_RE, usernameLoginId, validateUsername } from "./username";

/**
 * Password accounts and login sessions (formerly Convex Auth). The rules are
 * unchanged:
 *
 *  - Email is optional. An account without one is keyed by its username login
 *    ID (`username:<name>`, see ./username.ts), which is never stored as an email.
 *  - Sign-in takes an email or a username. Unknown usernames fail exactly like
 *    unknown emails ("InvalidAccountId").
 *  - New accounts are customers; staff roles are granted by a super admin.
 *  - Passwords are hashed and checked by the caller (Node's scrypt, see
 *    lib/server/password.ts); this module stores and compares hashes only.
 *
 * Sessions: the client keeps a random bearer token; `authSessions.tokenHash`
 * is its SHA-256. `<userId>|<sessionId>` is the identity functions see, so
 * signing out or revoking deletes the session and takes effect at once.
 */

export const PASSWORD_PROVIDER = "password";
export const SESSION_MS = 30 * 24 * 60 * 60 * 1000;
/** Sessions are extended when less than this is left. */
export const SESSION_RENEW_MS = 15 * 24 * 60 * 60 * 1000;
export const RESET_MAX_AGE_MS = 15 * 60 * 1000;
const RESET_MAX_ATTEMPTS = 5;
const SIGNIN_FAILURES = { max: 10, windowMs: 15 * 60 * 1000 };
const RESET_REQUESTS = { max: 5, windowMs: 60 * 60 * 1000 };

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export function authError(message: string, code = "AUTH"): ConvexError<{ code: string; message: string }> {
  return new ConvexError({ code, message });
}

export function validatePassword(password: unknown): string {
  if (typeof password !== "string" || password.length < 8 || password.length > 128 || !/[A-Za-z]/.test(password) || !/\d/.test(password)) {
    throw new ConvexError("Password must be 8–128 characters and include a letter and a number.");
  }
  return password;
}

export function normalizeEmail(raw: unknown): string {
  return String(raw ?? "").trim().toLowerCase();
}

function isValidEmail(email: string) {
  return EMAIL_RE.test(email) && email.length <= 254;
}

export type SignUpProfile = { loginId: string; email?: string; name?: string; username?: string };

/** Checks sign-up details; throws a user-facing error. */
export function signUpProfile(params: Record<string, unknown>): SignUpProfile {
  const email = normalizeEmail(params.email);
  if (email && !isValidEmail(email)) throw new ConvexError("Please enter a valid email address.");
  if (params.adult !== "true" && params.adult !== true) throw new ConvexError("You must be 21 or older to create an account.");
  const username = typeof params.username === "string" && params.username.trim() ? validateUsername(params.username) : undefined;
  if (!email && !username) throw new ConvexError("Enter an email or choose a username.");
  const name = typeof params.name === "string" ? params.name.trim().slice(0, 80) || undefined : undefined;
  return { loginId: email || usernameLoginId(username!), email: email || undefined, name, username };
}

export async function passwordAccount(ctx: QueryCtx, loginId: string) {
  return await ctx.db
    .query("authAccounts")
    .withIndex("providerAndAccountId", (q) => q.eq("provider", PASSWORD_PROVIDER).eq("providerAccountId", loginId))
    .unique();
}

/** Creates the user and its password login. Returns the new user id. */
export async function createPasswordAccount(ctx: MutationCtx, profile: SignUpProfile, secretHash: string): Promise<Id<"users">> {
  if (await passwordAccount(ctx, profile.loginId)) {
    throw authError("An account with this email already exists.");
  }
  if (profile.username) await assertUsernameAvailable(ctx, profile.username, "" as Id<"users">);
  const userId = await ctx.db.insert("users", {
    ...(profile.email ? { email: profile.email } : {}),
    ...(profile.name ? { name: profile.name } : {}),
    ...(profile.username ? { username: profile.username } : {}),
    adultConfirmedAt: Date.now(),
    role: "customer",
    status: "active",
  });
  await ctx.db.insert("authAccounts", { userId, provider: PASSWORD_PROVIDER, providerAccountId: profile.loginId, secret: secretHash });
  return userId;
}

/**
 * The password-login ID for an email-or-username identifier, or throws
 * "InvalidAccountId". The username login ID itself can't be typed in.
 */
export async function loginIdFor(ctx: QueryCtx, identifier: unknown): Promise<string> {
  const raw = typeof identifier === "string" ? identifier.trim() : "";
  if (raw.includes("@") && !isUsernameLoginId(raw)) return raw.toLowerCase();
  const username = normalizeUsername(raw);
  if (!USERNAME_RE.test(username)) throw new Error("InvalidAccountId");
  const user = await ctx.db
    .query("users")
    .withIndex("by_username", (q) => q.eq("username", username))
    .first();
  if (!user || (user.status ?? "active") === "closed") throw new Error("InvalidAccountId");
  return user.email ?? usernameLoginId(username);
}

export type LoginCandidate = { accountId: Id<"authAccounts">; userId: Id<"users">; secret: string; loginId: string };

/** The account to check a password against. Throws when it doesn't exist or has too many recent failures. */
export async function signInCandidate(ctx: QueryCtx, identifier: unknown): Promise<LoginCandidate> {
  const loginId = await loginIdFor(ctx, identifier);
  const account = await passwordAccount(ctx, loginId);
  if (!account || !account.secret) throw new Error("InvalidAccountId");
  const limit = await ctx.db
    .query("rateLimits")
    .withIndex("by_key", (q) => q.eq("key", `signin:${account._id}`))
    .unique();
  if (limit && Date.now() - limit.windowStart < SIGNIN_FAILURES.windowMs && limit.count >= SIGNIN_FAILURES.max) {
    throw authError("Too many attempts. Please wait a moment and try again.", "RATE");
  }
  return { accountId: account._id, userId: account.userId, secret: account.secret, loginId };
}

/** Counts a wrong password (in its own transaction, so it isn't rolled back). */
export async function recordSignInFailure(ctx: MutationCtx, accountId: Id<"authAccounts">) {
  await tryRateLimit(ctx, `signin:${accountId}`, SIGNIN_FAILURES);
}

export async function clearSignInFailures(ctx: MutationCtx, accountId: Id<"authAccounts">) {
  const row = await ctx.db
    .query("rateLimits")
    .withIndex("by_key", (q) => q.eq("key", `signin:${accountId}`))
    .unique();
  if (row) await ctx.db.delete(row._id);
}

export async function createSession(ctx: MutationCtx, userId: Id<"users">, tokenHash: string): Promise<Id<"authSessions">> {
  return await ctx.db.insert("authSessions", { userId, expirationTime: Date.now() + SESSION_MS, tokenHash });
}

/** The live session for a token hash, extended when it is getting old. */
export async function sessionForToken(ctx: MutationCtx, tokenHash: string): Promise<Doc<"authSessions"> | null> {
  const s = await ctx.db
    .query("authSessions")
    .withIndex("tokenHash", (q) => q.eq("tokenHash", tokenHash))
    .unique();
  if (!s) return null;
  const now = Date.now();
  if (s.expirationTime <= now) {
    await ctx.db.delete(s._id);
    return null;
  }
  if (s.expirationTime - now < SESSION_RENEW_MS) await ctx.db.patch(s._id, { expirationTime: now + SESSION_MS });
  return s;
}

export async function deleteSessionByToken(ctx: MutationCtx, tokenHash: string) {
  const s = await ctx.db
    .query("authSessions")
    .withIndex("tokenHash", (q) => q.eq("tokenHash", tokenHash))
    .unique();
  if (s) await ctx.db.delete(s._id);
}

export async function deleteUserSessions(ctx: MutationCtx, userId: Id<"users">) {
  for (const s of await ctx.db.query("authSessions").withIndex("userId", (q) => q.eq("userId", userId)).collect()) {
    await ctx.db.delete(s._id);
  }
}

// Password reset.

/**
 * Starts a reset for a real email address: stores the code's hash (replacing
 * any earlier code) and returns the email to send it to.
 */
export async function startReset(ctx: MutationCtx, rawEmail: unknown, codeHash: string): Promise<{ email: string }> {
  const email = normalizeEmail(rawEmail);
  if (!isValidEmail(email)) throw new ConvexError("Please enter a valid email address.");
  const account = await passwordAccount(ctx, email);
  if (!account) throw new Error("InvalidAccountId");
  await enforceRateLimit(ctx, `reset:${account._id}`, RESET_REQUESTS);
  for (const r of await ctx.db.query("passwordResets").withIndex("by_account", (q) => q.eq("accountId", account._id)).collect()) {
    await ctx.db.delete(r._id);
  }
  await ctx.db.insert("passwordResets", { accountId: account._id, codeHash, expiresAt: Date.now() + RESET_MAX_AGE_MS, attempts: 0 });
  return { email };
}

/**
 * Checks a reset code. A wrong code counts an attempt (and is committed, so
 * the caller must not throw in the same transaction); returns the account on
 * success.
 */
export async function checkResetCode(
  ctx: MutationCtx,
  rawEmail: unknown,
  codeHash: string,
): Promise<{ ok: true; accountId: Id<"authAccounts">; userId: Id<"users"> } | { ok: false }> {
  const account = await passwordAccount(ctx, normalizeEmail(rawEmail));
  if (!account) return { ok: false };
  const reset = await ctx.db
    .query("passwordResets")
    .withIndex("by_account", (q) => q.eq("accountId", account._id))
    .first();
  if (!reset || reset.expiresAt <= Date.now() || reset.attempts >= RESET_MAX_ATTEMPTS) return { ok: false };
  if (reset.codeHash !== codeHash) {
    await ctx.db.patch(reset._id, { attempts: reset.attempts + 1 });
    return { ok: false };
  }
  await ctx.db.delete(reset._id);
  return { ok: true, accountId: account._id, userId: account.userId };
}

/** Sets a new password and signs out every session of the account. */
export async function setPassword(ctx: MutationCtx, accountId: Id<"authAccounts">, secretHash: string) {
  const account = await ctx.db.get(accountId);
  if (!account) throw new Error("InvalidAccountId");
  await ctx.db.patch(accountId, { secret: secretHash });
  await deleteUserSessions(ctx, account.userId);
  await clearSignInFailures(ctx, accountId);
}
