import { ConvexCredentials } from "@convex-dev/auth/providers/ConvexCredentials";
import { Password } from "@convex-dev/auth/providers/Password";
import { convexAuth } from "@convex-dev/auth/server";
import { ConvexError } from "convex/values";
import { internal } from "./_generated/api";
import type { ActionCtx, MutationCtx } from "./_generated/server";
import { assertUsernameAvailable, resolveSignInEmail, validateUsername } from "./lib/username";
import { ResendOTPPasswordReset } from "./passwordReset";

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

const password = Password({
  profile(params) {
    const email = String(params.email ?? "").trim().toLowerCase();
    if (!EMAIL_RE.test(email) || email.length > 254) {
      throw new ConvexError("Please enter a valid email address.");
    }
    const name = typeof params.name === "string" ? params.name.trim().slice(0, 80) : undefined;
    const profile: { email: string; name?: string; adultConfirmedAt?: number; username?: string } = { email };
    if (name) profile.name = name;
    // `profile` runs for every flow; only account creation needs the 21+ confirmation.
    if (params.flow === "signUp") {
      if (params.adult !== "true") throw new ConvexError("You must be 21 or older to create an account.");
      profile.adultConfirmedAt = Date.now();
      // Optional username; uniqueness is enforced in `afterUserCreatedOrUpdated`.
      if (typeof params.username === "string" && params.username.trim()) {
        profile.username = validateUsername(params.username);
      }
    }
    return profile as { email: string };
  },
  validatePasswordRequirements(password) {
    if (password.length < 8 || password.length > 128 || !/[A-Za-z]/.test(password) || !/\d/.test(password)) {
      throw new ConvexError("Password must be 8–128 characters and include a letter and a number.");
    }
  },
  reset: ResendOTPPasswordReset,
});

// Sign-in accepts an email or a username in the `email` param. Usernames are
// resolved to the account's email before the normal password check runs.
type Authorize = (params: Record<string, unknown>, ctx: ActionCtx) => Promise<unknown>;
const passwordOptions = (password as unknown as { options: { authorize: Authorize } }).options;
const passwordAuthorize = passwordOptions.authorize;
passwordOptions.authorize = async (params, ctx) => {
  if (params.flow !== "signIn") return passwordAuthorize(params, ctx);
  const email = await resolveSignInEmail(params.email, (username) =>
    ctx.runQuery(internal.users.emailForUsername, { username }),
  );
  return passwordAuthorize({ ...params, email }, ctx);
};

export const { auth, signIn, signOut, store, isAuthenticated } = convexAuth({
  providers: [
    password,
    // Telegram Mini App sign-in for accounts that have linked Telegram.
    // initData is verified on the server (see convex/telegram/auth.ts).
    ConvexCredentials({
      id: "telegram",
      authorize: async (credentials, ctx) => {
        const initData = typeof credentials.initData === "string" ? credentials.initData : "";
        if (!initData) return null;
        return await ctx.runMutation(internal.telegram.auth.signInWithInitData, { initData });
      },
    }),
  ],
  callbacks: {
    async afterUserCreatedOrUpdated(anyCtx, { userId, existingUserId }) {
      if (existingUserId) return;
      const ctx = anyCtx as unknown as MutationCtx;
      // Runs inside the account-creating mutation, so a taken username rolls back the sign-up.
      const user = await ctx.db.get(userId);
      if (user?.username) await assertUsernameAvailable(ctx, user.username, userId);
      // New accounts are always customers. Staff roles are granted explicitly
      // by a super admin (or the `users:grantRole` internal function).
      await ctx.db.patch(userId, { role: "customer", status: "active" });
    },
  },
});
