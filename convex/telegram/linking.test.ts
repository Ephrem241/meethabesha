import { afterEach, beforeEach, describe, expect, test } from "vitest";
import { api, internal } from "../_generated/api";
import {
  createUser,
  enableTelegram,
  errorCode,
  linkTelegram,
  markAdult,
  setup,
  signInitData,
  stubFetch,
  telegramSignIn,
} from "../testHelpers.test-utils";

const realFetch = globalThis.fetch;
beforeEach(() => {
  enableTelegram();
  stubFetch();
});
afterEach(() => {
  globalThis.fetch = realFetch;
});

const ABEBE = { id: 7001, first_name: "Abebe", username: "abebe" };
const MALLORY = { id: 6666, first_name: "Mallory", username: "mallory" };

async function adultUser(t: ReturnType<typeof setup>, email: string) {
  const u = await createUser(t, { email });
  await markAdult(t, u.id);
  return u;
}

async function token(as: Awaited<ReturnType<typeof createUser>>["as"]) {
  const r = await as.mutation(api.telegram.linking.createLinkToken, {});
  return r.startParam.slice("link_".length);
}

const claim = (t: ReturnType<typeof setup>, tok: string, tg: typeof ABEBE) =>
  t.mutation(internal.telegram.linking.claimLinkToken, { token: tok, telegramUser: tg });

describe("Telegram account linking (website-initiated)", () => {
  test("code -> bot claim -> website confirmation links the accounts", async () => {
    const t = setup();
    const u = await adultUser(t, "u@test.local");
    const { deepLink } = await u.as.mutation(api.telegram.linking.createLinkToken, {});
    expect(deepLink).toMatch(/^https:\/\/t\.me\/meethabesha_test_bot\?start=link_[A-Za-z0-9_-]{43}$/);
    const tok = deepLink!.split("link_")[1];

    expect(await claim(t, tok, ABEBE)).toMatchObject({ status: "claimed", name: "Abebe" });
    // Claiming alone links nothing: the signed-in website user must confirm.
    expect(await t.run((ctx) => ctx.db.query("telegramAccounts").collect())).toHaveLength(0);
    const pending = (await u.as.query(api.telegram.linking.myLink, {})).pending!;
    expect(pending).toMatchObject({ claimed: true, claimedName: "Abebe", claimedUsername: "abebe" });

    await u.as.mutation(api.telegram.linking.confirmLink, { tokenId: pending.tokenId });
    const link = await u.as.query(api.telegram.linking.myLink, {});
    expect(link.linked).toMatchObject({ username: "abebe", linkedVia: "website" });
    const rows = await t.run((ctx) => ctx.db.query("telegramAccounts").collect());
    expect(rows.map((r) => [r.userId, r.telegramUserId])).toEqual([[u.id, "7001"]]);
    // Only a hash of the code is stored.
    const stored = await t.run((ctx) => ctx.db.query("telegramLinkTokens").collect());
    expect(JSON.stringify(stored)).not.toContain(tok);
    const audit = await t.run((ctx) => ctx.db.query("auditLogs").collect());
    expect(audit.some((a) => a.action === "telegram.linked")).toBe(true);
  });

  test("codes are single-use and expire after 10 minutes", async () => {
    const t = setup();
    const u = await adultUser(t, "u@test.local");
    const tok = await token(u.as);
    await claim(t, tok, ABEBE);
    const { pending } = await u.as.query(api.telegram.linking.myLink, {});
    await u.as.mutation(api.telegram.linking.confirmLink, { tokenId: pending!.tokenId });
    expect(await claim(t, tok, ABEBE)).toEqual({ status: "invalid" });
    expect(await errorCode(u.as.mutation(api.telegram.linking.confirmLink, { tokenId: pending!.tokenId }))).toBe("LINK_INVALID");

    const v = await adultUser(t, "v@test.local");
    const tok2 = await token(v.as);
    await t.run(async (ctx) => {
      for (const r of await ctx.db.query("telegramLinkTokens").collect()) if (r.userId === v.id) await ctx.db.patch(r._id, { expiresAt: Date.now() - 1 });
    });
    expect(await claim(t, tok2, { id: 7100, first_name: "V", username: "v" })).toEqual({ status: "invalid" });
  });

  test("a code claimed by one Telegram account can't be taken over by another", async () => {
    const t = setup();
    const u = await adultUser(t, "u@test.local");
    const tok = await token(u.as);
    await claim(t, tok, ABEBE);
    expect(await claim(t, tok, MALLORY)).toEqual({ status: "conflict" });
    // The code is cancelled for everyone.
    expect(await claim(t, tok, ABEBE)).toEqual({ status: "invalid" });
    expect((await u.as.query(api.telegram.linking.myLink, {})).pending).toBeNull();
  });

  test("only the account that created the code can confirm it", async () => {
    const t = setup();
    const u = await adultUser(t, "u@test.local");
    const attacker = await adultUser(t, "attacker@test.local");
    await claim(t, await token(u.as), ABEBE);
    const { pending } = await u.as.query(api.telegram.linking.myLink, {});
    expect(await errorCode(attacker.as.mutation(api.telegram.linking.confirmLink, { tokenId: pending!.tokenId }))).toBe("LINK_INVALID");
  });

  test("duplicate links are prevented in both directions", async () => {
    const t = setup();
    const a = await adultUser(t, "a@test.local");
    const b = await adultUser(t, "b@test.local");
    await linkTelegram(t, a.as, ABEBE);
    // The same Telegram account can't link to a second website account.
    expect(await claim(t, await token(b.as), ABEBE)).toEqual({ status: "telegramTaken" });
    expect(await errorCode(b.as.mutation(api.telegram.linking.linkFromMiniApp, { initData: await signInitData(ABEBE) }))).toBe("TELEGRAM_TAKEN");
    // A linked website account can't link a second Telegram account.
    expect(await errorCode(a.as.mutation(api.telegram.linking.createLinkToken, {}))).toBe("USER_TAKEN");
    expect(await errorCode(a.as.mutation(api.telegram.linking.linkFromMiniApp, { initData: await signInitData(MALLORY) }))).toBe("USER_TAKEN");
  });

  test("accounts must confirm they are 18+ before linking", async () => {
    const t = setup();
    const u = await createUser(t, { email: "young@test.local" });
    expect(await errorCode(u.as.mutation(api.telegram.linking.createLinkToken, {}))).toBe("ADULT_REQUIRED");
    await u.as.mutation(api.users.confirmAdult, { confirm: true });
    expect(await errorCode(u.as.mutation(api.telegram.linking.createLinkToken, {}))).toBeNull();
  });
});

describe("Telegram account linking (Mini App)", () => {
  test("requires a signed-in account plus fresh initData signed by Telegram", async () => {
    const t = setup();
    const u = await adultUser(t, "u@test.local");
    const stale = await signInitData(ABEBE, { authDate: Math.floor(Date.now() / 1000) - 2 * 60 * 60 });
    expect(await errorCode(u.as.mutation(api.telegram.linking.linkFromMiniApp, { initData: stale }))).toBe("TELEGRAM_INVALID");
    const forged = await signInitData(ABEBE, { botToken: "1:not-our-bot" });
    expect(await errorCode(u.as.mutation(api.telegram.linking.linkFromMiniApp, { initData: forged }))).toBe("TELEGRAM_INVALID");
    expect(await errorCode(t.mutation(api.telegram.linking.linkFromMiniApp, { initData: await signInitData(ABEBE) }))).toBe("UNAUTHENTICATED");
    await u.as.mutation(api.telegram.linking.linkFromMiniApp, { initData: await signInitData(ABEBE) });
    expect((await u.as.query(api.telegram.linking.myLink, {})).linked).toMatchObject({ linkedVia: "miniapp", username: "abebe" });
  });
});

describe("Telegram sign-in (Mini App)", () => {
  test("signs in only a linked, active, 18+ account, identified by Telegram id", async () => {
    const t = setup();
    const u = await adultUser(t, "u@test.local");
    expect(await telegramSignIn(t, ABEBE)).toBeNull(); // not linked yet
    await linkTelegram(t, u.as, ABEBE);

    const s = await telegramSignIn(t, ABEBE);
    expect(s?.userId).toBe(u.id);
    expect((await s!.as.query(api.users.viewer, {}))?.email).toBe("u@test.local");
    expect(await t.run((ctx) => ctx.db.query("telegramSessions").collect())).toHaveLength(1);

    // Same username, different Telegram id: never resolves to the account.
    expect(await telegramSignIn(t, { id: 7999, first_name: "Abebe", username: "abebe" })).toBeNull();
    // Stale or forged initData is rejected.
    expect(await t.mutation(internal.telegram.auth.signInWithInitData, { initData: await signInitData(ABEBE, { authDate: Math.floor(Date.now() / 1000) - 25 * 3600 }) })).toBeNull();
    expect(await t.mutation(internal.telegram.auth.signInWithInitData, { initData: await signInitData(ABEBE, { botToken: "1:x" }) })).toBeNull();

    // Suspended accounts can't sign in.
    await t.run((ctx) => ctx.db.patch(u.id, { status: "suspended" }));
    expect(await telegramSignIn(t, ABEBE)).toBeNull();
  });

  test("the Mini App can be switched off by admins", async () => {
    const t = setup();
    const u = await adultUser(t, "u@test.local");
    await linkTelegram(t, u.as, ABEBE);
    await t.run((ctx) => ctx.db.insert("settings", { key: "telegram.bot", value: { miniAppEnabled: false }, updatedAt: Date.now() }));
    expect(await telegramSignIn(t, ABEBE)).toBeNull();
  });
});

describe("unlinking", () => {
  test("unlinking revokes every Telegram session at once", async () => {
    const t = setup();
    const u = await adultUser(t, "u@test.local");
    await linkTelegram(t, u.as, ABEBE);
    const s = await telegramSignIn(t, ABEBE);
    expect(await s!.as.query(api.users.viewer, {})).not.toBeNull();

    await u.as.mutation(api.telegram.linking.unlink, {});
    expect(await t.run((ctx) => ctx.db.query("telegramAccounts").collect())).toHaveLength(0);
    expect(await t.run((ctx) => ctx.db.query("telegramSessions").collect())).toHaveLength(0);
    expect(await t.run((ctx) => ctx.db.get(s!.sessionId))).toBeNull();
    // The Telegram session's still-unexpired JWT no longer works.
    expect(await s!.as.query(api.users.viewer, {})).toBeNull();
    expect(await errorCode(s!.as.query(api.unlocks.myUnlocks, {}))).toBe("UNAUTHENTICATED");
    // And Telegram can't sign in again until it is re-linked.
    expect(await telegramSignIn(t, ABEBE)).toBeNull();
    expect((await t.run((ctx) => ctx.db.query("auditLogs").collect())).some((a) => a.action === "telegram.unlinked")).toBe(true);
  });

  test("closing the account removes the Telegram link and sessions", async () => {
    const t = setup();
    const u = await adultUser(t, "u@test.local");
    await linkTelegram(t, u.as, ABEBE);
    await telegramSignIn(t, ABEBE);
    await u.as.mutation(api.users.closeMyAccount, { confirm: "CLOSE" });
    expect(await t.run((ctx) => ctx.db.query("telegramAccounts").collect())).toHaveLength(0);
    expect(await t.run((ctx) => ctx.db.query("telegramSessions").collect())).toHaveLength(0);
    expect(await telegramSignIn(t, ABEBE)).toBeNull();
  });
});

describe("Mini App identity check", () => {
  test("the signed-in session must belong to the Telegram user who opened the app", async () => {
    const t = setup();
    const a = await adultUser(t, "a@test.local");
    const b = await adultUser(t, "b@test.local");
    const identity = async (as: typeof a.as, tg: typeof ABEBE) => (await as.query(api.telegram.linking.miniAppIdentity, { initData: await signInitData(tg) })).status;

    expect(await identity(a.as, ABEBE)).toBe("unlinked");
    await linkTelegram(t, a.as, ABEBE);
    expect(await identity(a.as, ABEBE)).toBe("match");
    // Signed in as B (password) while Abebe's Telegram opened the app: sign out.
    expect(await identity(b.as, ABEBE)).toBe("mismatch");
    // A linked account opened from another Telegram user's app: sign out.
    expect(await identity(a.as, MALLORY)).toBe("mismatch");
    // Forged initData.
    expect((await a.as.query(api.telegram.linking.miniAppIdentity, { initData: await signInitData(ABEBE, { botToken: "1:x" }) })).status).toBe("invalid");
    // A revoked Telegram session reads as signed out instead of throwing.
    const s = (await telegramSignIn(t, ABEBE))!;
    await a.as.mutation(api.telegram.linking.unlink, {});
    expect(await identity(s.as, ABEBE)).toBe("signedOut");
  });
});
