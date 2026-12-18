import { describe, expect, test } from "vitest";
import { api, internal } from "./_generated/api";
import * as accounts from "./lib/accounts";
import { accountLabel, resolveSignInEmail, validateUsername } from "./lib/username";
import { createUser, seedPlans, setup } from "./testHelpers.test-utils";

describe("username validation", () => {
  test("accepts letters, digits and underscores, normalized to lowercase", () => {
    expect(validateUsername("Abebe_21")).toBe("abebe_21");
    expect(validateUsername("  @Selam ")).toBe("selam");
  });

  test("rejects bad characters, lengths and reserved names", () => {
    for (const bad of ["ab", "a".repeat(21), "1abebe", "abebe!", "abe be", "abebe@x.com", "_abebe"]) {
      expect(() => validateUsername(bad), bad).toThrow(/Username must be/);
    }
    for (const reserved of ["admin", "Support", "MEETHABESHA", "telegram"]) {
      expect(() => validateUsername(reserved), reserved).toThrow(/isn't available/);
    }
  });
});

describe("setMyUsername", () => {
  test("is unique across accounts and case-insensitive", async () => {
    const t = setup();
    const a = await createUser(t, { email: "a@example.com" });
    const b = await createUser(t, { email: "b@example.com" });

    expect(await a.as.mutation(api.users.setMyUsername, { username: "Abebe" })).toBe("abebe");
    expect((await a.as.query(api.users.viewer, {}))?.username).toBe("abebe");
    // Re-saving your own name (any case) is fine.
    expect(await a.as.mutation(api.users.setMyUsername, { username: "ABEBE" })).toBe("abebe");

    await expect(b.as.mutation(api.users.setMyUsername, { username: "abebe" })).rejects.toThrow(/taken/);
    await expect(b.as.mutation(api.users.setMyUsername, { username: "AbEbE" })).rejects.toThrow(/taken/);
    await expect(b.as.mutation(api.users.setMyUsername, { username: "admin" })).rejects.toThrow(/isn't available/);
  });

  test("clearing or changing frees the old name", async () => {
    const t = setup();
    const a = await createUser(t, { email: "a@example.com" });
    const b = await createUser(t, { email: "b@example.com" });
    await a.as.mutation(api.users.setMyUsername, { username: "abebe" });
    await a.as.mutation(api.users.setMyUsername, { username: "abebe2" });
    expect(await b.as.mutation(api.users.setMyUsername, { username: "abebe" })).toBe("abebe");
    await a.as.mutation(api.users.setMyUsername, { username: null });
    expect((await a.as.query(api.users.viewer, {}))?.username).toBeNull();
    expect(await b.as.mutation(api.users.setMyUsername, { username: "abebe2" })).toBe("abebe2");
  });

  test("requires sign-in", async () => {
    const t = setup();
    await expect(t.mutation(api.users.setMyUsername, { username: "abebe" })).rejects.toThrow();
  });
});

describe("emailForUsername", () => {
  test("resolves case-insensitively; null for unknown or closed accounts", async () => {
    const t = setup();
    const a = await createUser(t, { email: "a@example.com" });
    await a.as.mutation(api.users.setMyUsername, { username: "abebe" });
    expect(await t.query(internal.users.emailForUsername, { username: "ABEBE" })).toBe("a@example.com");
    expect(await t.query(internal.users.emailForUsername, { username: "nobody" })).toBeNull();
    await a.as.mutation(api.users.closeMyAccount, { confirm: "CLOSE" });
    expect(await t.query(internal.users.emailForUsername, { username: "abebe" })).toBeNull();
  });
});

describe("resolveSignInEmail", () => {
  const lookup = async (u: string) => (u === "abebe" ? "a@example.com" : null);
  test("emails pass through, usernames resolve, unknown usernames look like unknown emails", async () => {
    expect(await resolveSignInEmail(" A@Example.com ", lookup)).toBe("a@example.com");
    expect(await resolveSignInEmail("Abebe", lookup)).toBe("a@example.com");
    await expect(resolveSignInEmail("nobody", lookup)).rejects.toThrow("InvalidAccountId");
    await expect(resolveSignInEmail("x", lookup)).rejects.toThrow("InvalidAccountId");
    await expect(resolveSignInEmail(undefined, lookup)).rejects.toThrow("InvalidAccountId");
  });
});

describe("password sign-in end to end", () => {
  // The routes hash with scrypt (lib/server/password.ts); a stand-in is enough here.
  const hash = (pw: string) => `hashed:${pw}`;
  type T = ReturnType<typeof setup>;

  const signUp = (t: T, email: string, username?: string) =>
    t.run(async (ctx) => {
      const profile = accounts.signUpProfile({ email, adult: "true", name: "Abebe", ...(username ? { username } : {}) });
      return await accounts.createPasswordAccount(ctx, profile, hash("secret123"));
    });
  /** Mirrors lib/server/auth.ts: find the account, then compare the password. Returns the user id. */
  const signIn = async (t: T, identifier: string, password = "secret123") => {
    const c = await t.run((ctx) => accounts.signInCandidate(ctx, identifier));
    if (c.secret !== hash(password)) {
      await t.run((ctx) => accounts.recordSignInFailure(ctx, c.accountId));
      throw new Error("InvalidSecret");
    }
    return c.userId;
  };
  const userByUsername = (t: T, username: string) =>
    t.run((ctx) => ctx.db.query("users").withIndex("by_username", (q) => q.eq("username", username)).unique());

  test("signs in with the username in any case, or the email", async () => {
    const t = setup();
    await signUp(t, "abebe@example.com", "Abebe");
    const user = await t.run((ctx) => ctx.db.query("users").withIndex("email", (q) => q.eq("email", "abebe@example.com")).unique());
    expect(user?.username).toBe("abebe");
    expect(user?.role).toBe("customer");
    expect(user?.status).toBe("active");
    expect(user?.adultConfirmedAt).toBeTypeOf("number");

    expect(await signIn(t, "ABEBE")).toBe(user!._id);
    expect(await signIn(t, "abebe@example.com")).toBe(user!._id);
    await expect(signIn(t, "abebe", "wrong-pass1")).rejects.toThrow();
    await expect(signIn(t, "nobody")).rejects.toThrow("InvalidAccountId");
  });

  test("repeated wrong passwords lock sign-in for a while", async () => {
    const t = setup();
    await signUp(t, "abebe@example.com");
    for (let i = 0; i < 10; i++) await expect(signIn(t, "abebe@example.com", "wrong-pass1")).rejects.toThrow("InvalidSecret");
    await expect(signIn(t, "abebe@example.com")).rejects.toThrow(/Too many attempts/);
  });

  test("sign-up with a taken username or email fails and creates no account", async () => {
    const t = setup();
    await signUp(t, "abebe@example.com", "abebe");
    await expect(signUp(t, "other@example.com", "ABEBE")).rejects.toThrow(/taken/);
    await expect(signUp(t, "abebe@example.com")).rejects.toThrow(/already exists/);
    const other = await t.run((ctx) => ctx.db.query("users").withIndex("email", (q) => q.eq("email", "other@example.com")).first());
    expect(other).toBeNull();
    // Without a username, sign-up still works.
    await signUp(t, "other@example.com");
  });

  test("email is optional: sign up with only a username, sign in with it, rename it, can't remove it", async () => {
    const t = setup();
    await signUp(t, "", "Selam");
    const user = await userByUsername(t, "selam");
    expect(user?.email).toBeUndefined();
    expect(user?.role).toBe("customer");
    expect(await signIn(t, "selam")).toBe(user!._id);
    // The login ID itself can't be typed in to sign in, or used for a password reset.
    await expect(signIn(t, "username:selam")).rejects.toThrow();
    await expect(t.run((ctx) => accounts.startReset(ctx, "username:selam", "x"))).rejects.toThrow(/valid email/);

    // Renaming moves the login; removing is refused.
    const as = t.withIdentity({ subject: `${user!._id}|test-session`, issuer: "test" });
    expect(await as.mutation(api.users.setMyUsername, { username: "selam2" })).toBe("selam2");
    expect(await signIn(t, "selam2")).toBe(user!._id);
    await expect(signIn(t, "selam")).rejects.toThrow("InvalidAccountId");
    await expect(as.mutation(api.users.setMyUsername, { username: null })).rejects.toThrow(/can't|not removed/);
    // The username is free for someone else again.
    await signUp(t, "x@example.com", "selam");
  });

  test("sign-up needs an email or a username, a given email must be valid, and the 21+ confirmation", async () => {
    const t = setup();
    await expect(signUp(t, "")).rejects.toThrow(/email or choose a username/);
    await expect(signUp(t, "not-an-email", "abebe")).rejects.toThrow(/valid email/);
    expect(() => accounts.signUpProfile({ email: "a@b.co" })).toThrow(/21 or older/);
    expect(await t.run((ctx) => ctx.db.query("users").collect())).toHaveLength(0);
  });

  test("password rules", () => {
    for (const bad of ["short1", "allletters", "12345678", "a1".repeat(65)]) expect(() => accounts.validatePassword(bad), bad).toThrow(/8–128/);
    expect(accounts.validatePassword("secret123")).toBe("secret123");
  });

  test("an account without an email can start a payment", async () => {
    const t = setup();
    await signUp(t, "", "selam");
    const user = await userByUsername(t, "selam");
    const plans = await seedPlans(t);
    const as = t.withIdentity({ subject: `${user!._id}|test-session`, issuer: "test" });
    expect((await as.mutation(api.payments.start, { planId: plans.vip })).reference).toBeTruthy();
  });
});

describe("sessions", () => {
  test("a session token signs in until it is deleted or expires; signing out ends it at once", async () => {
    const t = setup();
    const userId = await t.run(async (ctx) => accounts.createPasswordAccount(ctx, accounts.signUpProfile({ email: "a@b.co", adult: "true" }), "h"));
    const sessionId = await t.run((ctx) => accounts.createSession(ctx, userId, "tokenhash1"));
    expect((await t.run((ctx) => accounts.sessionForToken(ctx, "tokenhash1")))?._id).toBe(sessionId);
    expect(await t.run((ctx) => accounts.sessionForToken(ctx, "other"))).toBeNull();

    // The identity functions see is <userId>|<sessionId>; a deleted session no longer counts.
    const as = t.withIdentity({ subject: `${userId}|${sessionId}`, issuer: "test" });
    expect((await as.query(api.users.viewer, {}))?._id).toBe(userId);
    await t.run((ctx) => accounts.deleteSessionByToken(ctx, "tokenhash1"));
    expect(await as.query(api.users.viewer, {})).toBeNull();

    // Expired sessions are refused and removed.
    await t.run((ctx) => ctx.db.insert("authSessions", { userId, expirationTime: Date.now() - 1, tokenHash: "old" }));
    expect(await t.run((ctx) => accounts.sessionForToken(ctx, "old"))).toBeNull();
    expect(await t.run((ctx) => ctx.db.query("authSessions").collect())).toHaveLength(0);
  });
});

describe("password reset", () => {
  test("a reset code works once, wrong codes are limited, and a new password signs out every session", async () => {
    const t = setup();
    const userId = await t.run(async (ctx) => accounts.createPasswordAccount(ctx, accounts.signUpProfile({ email: "a@b.co", adult: "true" }), "old"));
    await t.run((ctx) => accounts.createSession(ctx, userId, "s1"));
    await expect(t.run((ctx) => accounts.startReset(ctx, "nobody@b.co", "c"))).rejects.toThrow("InvalidAccountId");
    expect(await t.run((ctx) => accounts.startReset(ctx, " A@B.co ", "code-hash"))).toEqual({ email: "a@b.co" });

    expect(await t.run((ctx) => accounts.checkResetCode(ctx, "a@b.co", "wrong"))).toEqual({ ok: false });
    const ok = await t.run((ctx) => accounts.checkResetCode(ctx, "a@b.co", "code-hash"));
    expect(ok.ok).toBe(true);
    // Used up.
    expect(await t.run((ctx) => accounts.checkResetCode(ctx, "a@b.co", "code-hash"))).toEqual({ ok: false });

    if (!ok.ok) throw new Error("unreachable");
    await t.run((ctx) => accounts.setPassword(ctx, ok.accountId, "new"));
    expect(await t.run((ctx) => accounts.sessionForToken(ctx, "s1"))).toBeNull();
    expect((await t.run((ctx) => accounts.passwordAccount(ctx, "a@b.co")))?.secret).toBe("new");

    // Five wrong guesses use up a code.
    await t.run((ctx) => accounts.startReset(ctx, "a@b.co", "c2"));
    for (let i = 0; i < 5; i++) await t.run((ctx) => accounts.checkResetCode(ctx, "a@b.co", "nope"));
    expect(await t.run((ctx) => accounts.checkResetCode(ctx, "a@b.co", "c2"))).toEqual({ ok: false });
  });
});

describe("accountLabel", () => {
  test("email, else @username, else closed", () => {
    expect(accountLabel({ email: "a@b.co", username: "abebe" })).toBe("a@b.co");
    expect(accountLabel({ username: "abebe" })).toBe("@abebe");
    expect(accountLabel({ username: "abebe", status: "closed" })).toBe("(closed account)");
    expect(accountLabel(null)).toBe("(closed account)");
  });
});
