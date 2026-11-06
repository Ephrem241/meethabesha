import { afterEach, beforeEach, describe, expect, test } from "vitest";
import { api, internal } from "../_generated/api";
import {
  createUser,
  enableTelegram,
  insertProfile,
  linkTelegram,
  markAdult,
  seedPlans,
  setup,
  stubFetch,
  subscribe,
  telegramCalls,
  tgCallback,
  tgMessage,
  type T,
} from "../testHelpers.test-utils";
import { encodeCallback } from "../lib/telegram/callbacks";

const realFetch = globalThis.fetch;
let calls: ReturnType<typeof stubFetch>;
beforeEach(() => {
  enableTelegram();
  calls = stubFetch();
});
afterEach(() => {
  globalThis.fetch = realFetch;
});

const TG = { id: 7001, first_name: "Abebe", language_code: "en" };
let n = 1;
const send = (t: T, update: unknown) => t.action(internal.telegram.bot.processUpdate, { update });
const texts = () => telegramCalls(calls).filter((c) => c.method === "sendMessage" || c.method === "sendPhoto").map((c) => String(c.body?.text ?? c.body?.caption ?? ""));
const last = <X,>(xs: X[]) => xs[xs.length - 1];
const lastBody = () => last(telegramCalls(calls).filter((c) => c.method === "sendMessage" || c.method === "sendPhoto")).body!;

describe("Telegram bot commands", () => {
  test("/start welcomes unlinked users in their language and offers linking", async () => {
    const t = setup();
    await send(t, tgMessage(n++, { ...TG, language_code: "am" }, "/start"));
    expect(texts()[0]).toContain("እንኳን ወደ");
    expect(JSON.stringify(lastBody().reply_markup)).toContain(encodeCallback({ k: "link" }));
  });

  test("/start link_<code> claims the code; the website confirms", async () => {
    const t = setup();
    const u = await createUser(t, { email: "u@test.local" });
    await markAdult(t, u.id);
    const { startParam } = await u.as.mutation(api.telegram.linking.createLinkToken, {});
    await send(t, tgMessage(n++, TG, `/start ${startParam}`));
    expect(texts()[0]).toMatch(/confirm this Telegram account \(Abebe\)/);
    expect((await u.as.query(api.telegram.linking.myLink, {})).pending?.claimed).toBe(true);
  });

  test("/discover shows unlinked users the free samples only, with protected content", async () => {
    const t = setup();
    const admin = await createUser(t, { email: "admin@test.local", role: "admin" });
    await insertProfile(t, admin.id, { name: "Sample Sara", featured: true });
    await insertProfile(t, admin.id, { name: "Members Only" });
    await send(t, tgMessage(n++, TG, "/discover"));
    const all = texts().join("\n");
    expect(all).toContain("Sample Sara");
    expect(all).not.toContain("Members Only");
    const cardCall = telegramCalls(calls).find((c) => String(c.body?.text ?? c.body?.caption ?? "").includes("Sample Sara"))!;
    expect(cardCall.body?.protect_content).toBe(true);
  });

  test("unlocking from the bot asks for confirmation, then shows the contact as protected content", async () => {
    const t = setup();
    const plans = await seedPlans(t);
    const admin = await createUser(t, { email: "admin@test.local", role: "admin" });
    const profileId = await insertProfile(t, admin.id, { name: "Hana", phone: "+251911222333" });
    const u = await createUser(t, { email: "u@test.local" });
    await markAdult(t, u.id);
    await linkTelegram(t, u.as, TG);
    await subscribe(t, u.as, plans.vip);

    await send(t, tgCallback(n++, TG, encodeCallback({ k: "unlock", profileId })));
    expect(last(texts())).toMatch(/Unlock Hana's contact\? This uses 1 of your 3/);
    expect(await t.run((ctx) => ctx.db.query("contactUnlocks").collect())).toHaveLength(0);

    await send(t, tgCallback(n++, TG, encodeCallback({ k: "unlockConfirm", profileId })));
    expect(last(texts())).toContain("+251911222333");
    expect(lastBody().protect_content).toBe(true);
    expect((await u.as.query(api.subscriptions.mine, {})).current?.remainingCredits).toBe(2);
    expect(telegramCalls(calls, "answerCallbackQuery")).toHaveLength(2);
  });

  test("actions that need an account explain how to link", async () => {
    const t = setup();
    const admin = await createUser(t, { email: "admin@test.local", role: "admin" });
    const profileId = await insertProfile(t, admin.id, { featured: true });
    await send(t, tgCallback(n++, TG, encodeCallback({ k: "unlock", profileId })));
    await send(t, tgMessage(n++, TG, "/ai"));
    await send(t, tgMessage(n++, TG, "/unlocks"));
    for (const msg of texts()) expect(msg).toMatch(/Link your .* account first/);
  });

  test("forged callback data is ignored", async () => {
    const t = setup();
    await send(t, tgCallback(n++, TG, "u:../../secrets"));
    expect(texts()).toHaveLength(0);
    expect(telegramCalls(calls, "answerCallbackQuery")).toHaveLength(1);
  });

  test("maintenance mode pauses the bot", async () => {
    const t = setup();
    await t.run((ctx) => ctx.db.insert("settings", { key: "telegram.bot", value: { maintenance: true }, updatedAt: Date.now() }));
    await send(t, tgMessage(n++, TG, "/discover"));
    expect(texts()[0]).toMatch(/making improvements/);
  });

  test("a successful Stars payment activates the membership and confirms in chat", async () => {
    const t = setup();
    const plans = await seedPlans(t);
    await t.run((ctx) => ctx.db.patch(plans.vvip, { starsPrice: 1000 }));
    const u = await createUser(t, { email: "u@test.local" });
    await markAdult(t, u.id);
    await linkTelegram(t, u.as, TG);
    await send(t, tgCallback(n++, TG, encodeCallback({ k: "payStars", planId: plans.vvip })));
    const invoice = telegramCalls(calls, "sendInvoice")[0].body!;
    expect(invoice).toMatchObject({ currency: "XTR", prices: [{ amount: 1000 }] });
    await send(t, {
      update_id: n++,
      message: {
        message_id: 9,
        from: { ...TG, is_bot: false },
        chat: { id: TG.id, type: "private" },
        date: 1,
        successful_payment: { currency: "XTR", total_amount: 1000, invoice_payload: invoice.payload, telegram_payment_charge_id: "tg-charge-1" },
      },
    });
    expect(last(texts())).toMatch(/VVIP membership is active with 10 contact unlocks/);
    expect((await u.as.query(api.subscriptions.mine, {})).current?.totalCredits).toBe(10);
  });

  test("groups and other bots are ignored", async () => {
    const t = setup();
    await send(t, { update_id: n++, message: { message_id: 1, from: { id: 5, is_bot: false, first_name: "x" }, chat: { id: -100, type: "group" }, date: 1, text: "/start" } });
    await send(t, { update_id: n++, message: { message_id: 1, from: { id: 6, is_bot: true, first_name: "bot" }, chat: { id: 6, type: "private" }, date: 1, text: "/start" } });
    expect(texts()).toHaveLength(0);
  });
});
