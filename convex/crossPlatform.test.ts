import { afterEach, beforeEach, describe, expect, test } from "vitest";
import { api, internal } from "./_generated/api";
import {
  createUser,
  enableTelegram,
  errorCode,
  insertProfile,
  linkTelegram,
  markAdult,
  seedPlans,
  setup,
  stubFetch,
  subscribe,
  telegramSignIn,
} from "./testHelpers.test-utils";

const realFetch = globalThis.fetch;
beforeEach(() => {
  enableTelegram();
  stubFetch();
});
afterEach(() => {
  globalThis.fetch = realFetch;
});

const TG = { id: 7001, first_name: "Abebe" };
const PHONE = "+251911000111";

async function world() {
  const t = setup();
  const plans = await seedPlans(t);
  const admin = await createUser(t, { email: "admin@test.local", role: "admin" });
  const u = await createUser(t, { email: "u@test.local" });
  await markAdult(t, u.id);
  await linkTelegram(t, u.as, TG);
  const profiles = [];
  for (let i = 0; i < 4; i++) profiles.push(await insertProfile(t, admin.id, { name: `VIP ${i}`, category: "VIP", phone: PHONE }));
  const vvip = await insertProfile(t, admin.id, { name: "VVIP one", category: "VVIP", phone: PHONE });
  return { t, plans, admin, u, profiles, vvip };
}

describe("one set of credits across the website, the bot and the Mini App", () => {
  test("VIP's 3 unlocks are shared: spending them on three platforms leaves none anywhere", async () => {
    const { t, plans, u, profiles } = await world();
    await subscribe(t, u.as, plans.vip);
    const mini = (await telegramSignIn(t, TG))!;

    await u.as.mutation(api.unlocks.unlock, { profileId: profiles[0] }); // website
    await t.mutation(internal.telegram.botData.unlock, { telegramUserId: "7001", profileId: profiles[1] }); // bot
    const third = await mini.as.mutation(api.unlocks.unlock, { profileId: profiles[2] }); // Mini App
    expect(third.remainingCredits).toBe(0);

    for (const attempt of [
      () => u.as.mutation(api.unlocks.unlock, { profileId: profiles[3] }),
      () => t.mutation(internal.telegram.botData.unlock, { telegramUserId: "7001", profileId: profiles[3] }),
      () => mini.as.mutation(api.unlocks.unlock, { profileId: profiles[3] }),
    ]) {
      expect(await errorCode(attempt())).toBe("NO_CREDITS");
    }

    const rows = await t.run((ctx) => ctx.db.query("contactUnlocks").collect());
    expect(rows.map((r) => r.source)).toEqual(["web", "telegram_bot", "telegram_miniapp"]);
    expect((await u.as.query(api.subscriptions.mine, {})).current).toMatchObject({ usedCredits: 3, remainingCredits: 0 });
  });

  test("reopening a profile already unlocked is free on any platform", async () => {
    const { t, plans, u, profiles } = await world();
    await subscribe(t, u.as, plans.vip);
    await u.as.mutation(api.unlocks.unlock, { profileId: profiles[0] });
    const again = await t.mutation(internal.telegram.botData.unlock, { telegramUserId: "7001", profileId: profiles[0] });
    expect(again).toMatchObject({ alreadyUnlocked: true, remainingCredits: 2 });
    expect(await t.run((ctx) => ctx.db.query("contactUnlocks").collect())).toHaveLength(1);
  });

  test("tier rules apply in the bot exactly as on the website", async () => {
    const { t, plans, u, vvip } = await world();
    await subscribe(t, u.as, plans.vip);
    expect(await errorCode(t.mutation(internal.telegram.botData.unlock, { telegramUserId: "7001", profileId: vvip }))).toBe("TIER_REQUIRED");
    expect((await t.query(internal.telegram.botData.unlockPreview, { telegramUserId: "7001", profileId: vvip })).kind).toBe("unavailable");
  });

  test("an unlinked Telegram user is treated as an anonymous visitor", async () => {
    const { t, profiles } = await world();
    expect(await errorCode(t.mutation(internal.telegram.botData.unlock, { telegramUserId: "5555", profileId: profiles[0] }))).toBe("LINK_REQUIRED");
    // Non-sample profiles are not even viewable.
    expect(await t.query(internal.telegram.botData.card, { telegramUserId: "5555", profileId: profiles[0] })).toBeNull();
  });
});

describe("contact privacy in Telegram", () => {
  test("cards, discovery and the unlock list never carry contact details", async () => {
    const { t, plans, u, profiles } = await world();
    await subscribe(t, u.as, plans.vip);
    await u.as.mutation(api.unlocks.unlock, { profileId: profiles[0] });
    const card = await t.query(internal.telegram.botData.card, { telegramUserId: "7001", profileId: profiles[0] });
    const step = await t.mutation(internal.telegram.botData.step, { telegramUserId: "7001", direction: "reset" });
    const list = await t.query(internal.telegram.botData.unlocks, { telegramUserId: "7001" });
    for (const payload of [card, step, list]) {
      const json = JSON.stringify(payload);
      expect(json).not.toContain(PHONE);
      expect(json).not.toMatch(/whatsapp|consent|dateOfBirth/i);
    }
    expect(card).toMatchObject({ unlocked: true, covered: true });
  });

  test("Telegram and AI flows never modify profiles (admins alone manage them)", async () => {
    const { t, plans, u, profiles } = await world();
    await subscribe(t, u.as, plans.vip);
    const before = JSON.stringify(await t.run((ctx) => ctx.db.query("profiles").collect()));
    await t.mutation(internal.telegram.botData.step, { telegramUserId: "7001", direction: "reset" });
    await t.mutation(internal.telegram.botData.toggleFav, { telegramUserId: "7001", profileId: profiles[0] });
    await t.mutation(internal.telegram.botData.block, { telegramUserId: "7001", profileId: profiles[1] });
    await t.mutation(internal.telegram.botData.startReport, { telegramUserId: "7001", profileId: profiles[2], reason: "fake_profile" });
    await t.mutation(internal.telegram.botData.finishReport, { telegramUserId: "7001", note: "looks fake" });
    await t.mutation(internal.telegram.botData.unlock, { telegramUserId: "7001", profileId: profiles[3] });
    expect(JSON.stringify(await t.run((ctx) => ctx.db.query("profiles").collect()))).toBe(before);
    const report = (await t.run((ctx) => ctx.db.query("reports").collect()))[0];
    expect(report).toMatchObject({ source: "telegram_bot", reason: "fake_profile", description: "looks fake" });
  });
});
