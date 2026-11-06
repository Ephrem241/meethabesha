import { ConvexCredentials } from "@convex-dev/auth/providers/ConvexCredentials";
import { Password } from "@convex-dev/auth/providers/Password";
import { convexAuth } from "@convex-dev/auth/server";
import { ConvexError } from "convex/values";
import { internal } from "./_generated/api";
import { ResendOTPPasswordReset } from "./passwordReset";

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export const { auth, signIn, signOut, store, isAuthenticated } = convexAuth({
  providers: [
    Password({
      profile(params) {
        const email = String(params.email ?? "").trim().toLowerCase();
        if (!EMAIL_RE.test(email) || email.length > 254) {
          throw new ConvexError("Please enter a valid email address.");
        }
        const name = typeof params.name === "string" ? params.name.trim().slice(0, 80) : undefined;
        const profile: { email: string; name?: string; adultConfirmedAt?: number } = { email };
        if (name) profile.name = name;
        // `profile` runs for every flow; only account creation needs the 18+ confirmation.
        if (params.flow === "signUp") {
          if (params.adult !== "true") throw new ConvexError("You must be 18 or older to create an account.");
          profile.adultConfirmedAt = Date.now();
        }
        return profile as { email: string };
      },
      validatePasswordRequirements(password) {
        if (password.length < 8 || password.length > 128 || !/[A-Za-z]/.test(password) || !/\d/.test(password)) {
          throw new ConvexError("Password must be 8–128 characters and include a letter and a number.");
        }
      },
      reset: ResendOTPPasswordReset,
    }),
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
    async afterUserCreatedOrUpdated(ctx, { userId, existingUserId }) {
      if (existingUserId) return;
      // New accounts are always customers. Staff roles are granted explicitly
      // by a super admin (or the `users:grantRole` internal function).
      await ctx.db.patch(userId, { role: "customer", status: "active" });
    },
  },
});
