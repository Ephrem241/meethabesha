import { createHash, randomBytes } from "node:crypto";
import { ConvexError } from "convex/values";
import { internal } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import type { MutationCtx } from "@/convex/_generated/server";
import * as accounts from "@/convex/lib/accounts";
import { generateResetCode, sendResetCode } from "@/convex/passwordReset";
import { hashPassword, verifyPassword } from "./password";
import { newActionCtx, runMutation, withMutationCtx, type Identity, type RunState } from "./runtime/runtime";
import { database } from "./runtime/sql";

/**
 * Sign-in, sign-up, password reset and sign-out for the /api/auth route, with
 * the rules in convex/lib/accounts.ts. A successful sign-in returns a bearer
 * token the client sends as `Authorization: Bearer <token>`.
 */

export type AuthResult = { token: string } | { token: null };

const sha256 = (s: string) => createHash("sha256").update(s).digest("hex");

function newToken() {
  return randomBytes(32).toString("base64url");
}

// The runtime's ctx has the same shape as Convex's MutationCtx.
const tx = <T>(fn: (ctx: MutationCtx) => Promise<T>, state?: RunState) =>
  withMutationCtx((ctx) => fn(ctx as unknown as MutationCtx), state);

async function startSession(userId: Id<"users">) {
  const token = newToken();
  await tx((ctx) => accounts.createSession(ctx, userId, sha256(token)));
  return token;
}

/** User-facing errors for the failures the sign-in form knows how to show. */
function invalidCredentials() {
  return accounts.authError("Incorrect email or password.");
}

async function signInWithPassword(params: Record<string, unknown>): Promise<AuthResult> {
  const password = typeof params.password === "string" ? params.password : "";
  let candidate: accounts.LoginCandidate;
  try {
    candidate = await tx((ctx) => accounts.signInCandidate(ctx, params.email));
  } catch (e) {
    if (e instanceof Error && e.message === "InvalidAccountId") throw invalidCredentials();
    throw e;
  }
  if (!password || !(await verifyPassword(candidate.secret, password))) {
    await tx((ctx) => accounts.recordSignInFailure(ctx, candidate.accountId));
    throw invalidCredentials();
  }
  await tx((ctx) => accounts.clearSignInFailures(ctx, candidate.accountId));
  return { token: await startSession(candidate.userId) };
}

async function signUp(params: Record<string, unknown>): Promise<AuthResult> {
  const profile = accounts.signUpProfile(params);
  accounts.validatePassword(params.password);
  const secret = await hashPassword(params.password as string);
  const userId = await tx((ctx) => accounts.createPasswordAccount(ctx, profile, secret));
  return { token: await startSession(userId) };
}

async function requestReset(params: Record<string, unknown>): Promise<AuthResult> {
  const code = generateResetCode();
  let email: string;
  try {
    ({ email } = await tx((ctx) => accounts.startReset(ctx, params.email, sha256(code))));
  } catch (e) {
    if (e instanceof Error && e.message === "InvalidAccountId") throw new ConvexError("We couldn't find an account with that email.");
    throw e;
  }
  await sendResetCode(newActionCtx() as never, email, code);
  return { token: null };
}

async function finishReset(params: Record<string, unknown>): Promise<AuthResult> {
  const password = accounts.validatePassword(params.newPassword);
  const code = typeof params.code === "string" ? params.code.trim() : "";
  const result = await tx((ctx) => accounts.checkResetCode(ctx, params.email, sha256(code)));
  if (!result.ok) throw accounts.authError("That code is invalid or has expired.");
  const secret = await hashPassword(password);
  await tx((ctx) => accounts.setPassword(ctx, result.accountId, secret));
  return { token: await startSession(result.userId) };
}

async function signInWithTelegram(params: Record<string, unknown>): Promise<AuthResult> {
  const initData = typeof params.initData === "string" ? params.initData : "";
  if (!initData) throw accounts.authError("Telegram sign-in failed.");
  const res = (await runMutation(internal.telegram.auth.signInWithInitData, { initData })) as { userId: Id<"users">; sessionId: Id<"authSessions"> } | null;
  if (!res) throw accounts.authError("Telegram sign-in failed.");
  const token = newToken();
  await tx((ctx) => ctx.db.patch(res.sessionId, { tokenHash: sha256(token) }));
  return { token };
}

export async function signIn(provider: string, params: Record<string, unknown>): Promise<AuthResult> {
  if (provider === "telegram") return signInWithTelegram(params);
  if (provider !== "password") throw new Error(`Unknown sign-in provider ${provider}`);
  switch (params.flow) {
    case "signIn":
      return signInWithPassword(params);
    case "signUp":
      return signUp(params);
    case "reset":
      return requestReset(params);
    case "reset-verification":
      return finishReset(params);
    default:
      throw new Error("Unknown sign-in flow");
  }
}

export async function signOut(token: string | null) {
  if (!token) return;
  await tx((ctx) => accounts.deleteSessionByToken(ctx, sha256(token)));
}

/** The identity for a request's bearer token, or null. */
export async function identityFromRequest(req: Request): Promise<Identity> {
  const token = bearerToken(req);
  if (!token) return null;
  // One statement per request: finds the live session and extends it when it is getting old
  // (the same rule as accounts.sessionForToken).
  const now = Date.now();
  const rows = await database().exec(
    `update "authSessions" set "expirationTime" = case when "expirationTime" - $2::text::double precision < $3::text::double precision
       then $2::text::double precision + $4::text::double precision else "expirationTime" end
     where "tokenHash" = $1::text and "expirationTime" > $2::text::double precision
     returning "_id", "userId"`,
    [sha256(token), String(now), String(accounts.SESSION_RENEW_MS), String(accounts.SESSION_MS)],
  );
  return rows[0] ? { userId: rows[0].userId as string, sessionId: rows[0]._id as string } : null;
}

export function bearerToken(req: Request): string | null {
  const h = req.headers.get("authorization");
  const m = h?.match(/^Bearer\s+([A-Za-z0-9_-]{20,100})$/);
  return m ? m[1] : null;
}
