import { exportJWK, exportPKCS8, generateKeyPair } from "jose";
import { beforeAll, describe, expect, test } from "vitest";
import { api, internal } from "./_generated/api";
import { resolveSignInEmail, validateUsername } from "./lib/username";
import { createUser, setup } from "./testHelpers.test-utils";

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
  beforeAll(async () => {
    const { privateKey, publicKey } = await generateKeyPair("RS256", { extractable: true });
    process.env.JWT_PRIVATE_KEY = (await exportPKCS8(privateKey)).replace(/\n/g, " ");
    process.env.JWKS = JSON.stringify({ keys: [{ use: "sig", ...(await exportJWK(publicKey)) }] });
  });

  const signUp = (t: ReturnType<typeof setup>, email: string, username?: string) =>
    t.action(api.auth.signIn, {
      provider: "password",
      params: { email, password: "secret123", flow: "signUp", adult: "true", name: "Abebe", ...(username ? { username } : {}) },
    });
  const signIn = (t: ReturnType<typeof setup>, email: string, password = "secret123") =>
    t.action(api.auth.signIn, { provider: "password", params: { email, password, flow: "signIn" } });

  test("signs in with the username in any case, or the email", async () => {
    const t = setup();
    await signUp(t, "abebe@example.com", "Abebe");
    const user = await t.run((ctx) => ctx.db.query("users").withIndex("email", (q) => q.eq("email", "abebe@example.com")).unique());
    expect(user?.username).toBe("abebe");

    expect((await signIn(t, "ABEBE")).tokens).toBeTruthy();
    expect((await signIn(t, "abebe@example.com")).tokens).toBeTruthy();
    await expect(signIn(t, "abebe", "wrong-pass1")).rejects.toThrow();
    await expect(signIn(t, "nobody")).rejects.toThrow("InvalidAccountId");
  });

  test("sign-up with a taken username fails and creates no account", async () => {
    const t = setup();
    await signUp(t, "abebe@example.com", "abebe");
    await expect(signUp(t, "other@example.com", "ABEBE")).rejects.toThrow(/taken/);
    const other = await t.run((ctx) => ctx.db.query("users").withIndex("email", (q) => q.eq("email", "other@example.com")).first());
    expect(other).toBeNull();
    // Without a username, sign-up still works.
    await signUp(t, "other@example.com");
  });
});
