import { afterEach, beforeEach, describe, expect, test } from "vitest";
import { api, internal } from "../_generated/api";
import {
  createUser,
  enableTelegram,
  getPayment,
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
import { decodeCallback, encodeCallback } from "../lib/telegram/callbacks";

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

describe("Telegram bot plans and manual payment", () => {
  const bodies = () => telegramCalls(calls).filter((c) => c.method === "sendMessage").map((c) => c.body!);
  const markup = () => JSON.stringify(last(bodies()).reply_markup);

  test("/start lists the plans with a button for each", async () => {
    const t = setup();
    const plans = await seedPlans(t);
    await send(t, tgMessage(n++, TG, "/start"));
    const msg = last(bodies());
    expect(msg.parse_mode).toBe("HTML");
    expect(String(msg.text)).toMatch(/<b>VIP<\/b>[\s\S]*99 Birr[\s\S]*<b>Super VVIP<\/b>/);
    expect(markup()).toContain(encodeCallback({ k: "plan", planId: plans.vip }));
  });

  test("an unlinked user who taps a plan is asked to link first", async () => {
    const t = setup();
    const plans = await seedPlans(t);
    await send(t, tgCallback(n++, TG, encodeCallback({ k: "plan", planId: plans.vip })));
    expect(String(last(bodies()).text)).toMatch(/first link your account/);
    expect(await t.run((ctx) => ctx.db.query("payments").collect())).toHaveLength(0);
  });

  test("plan → method → account details → receipt photo → transaction ID lands in admin review", async () => {
    const t = setup();
    const plans = await seedPlans(t);
    const u = await createUser(t, { email: "payer@test.local" });
    await markAdult(t, u.id);
    await linkTelegram(t, u.as, TG);

    await send(t, tgCallback(n++, TG, encodeCallback({ k: "plan", planId: plans.vvip })));
    expect(String(last(bodies()).text)).toMatch(/VVIP<\/b> selected/);
    expect(markup()).toContain(encodeCallback({ k: "payAcct", planId: plans.vvip, accountIndex: 0 }));

    await send(t, tgCallback(n++, TG, encodeCallback({ k: "payAcct", planId: plans.vvip, accountIndex: 0 })));
    const details = String(last(bodies()).text);
    expect(details).toContain("<code>1000123456789</code>");
    const reference = /HH-[A-Z0-9]{6}/.exec(details)![0];
    expect(markup()).toContain(encodeCallback({ k: "receipt", reference, accountIndex: 0 }));

    await send(t, tgCallback(n++, TG, encodeCallback({ k: "receipt", reference, accountIndex: 0 })));
    expect(String(last(bodies()).text)).toMatch(/screenshot or photo/);

    // Telegram serves the photo through getFile + the file endpoint.
    calls = stubFetch({ telegram: (method) => (method === "getFile" ? { file_id: "f1", file_size: 100, file_path: "photos/file_1.jpg" } : true) });
    await send(t, {
      update_id: n++,
      message: {
        message_id: n,
        from: { is_bot: false, ...TG },
        chat: { id: TG.id, type: "private" },
        date: Math.floor(Date.now() / 1000),
        photo: [{ file_id: "small", file_unique_id: "s", width: 90, height: 90, file_size: 10 }, { file_id: "f1", file_unique_id: "f", width: 900, height: 900, file_size: 100 }],
      },
    });
    expect(telegramCalls(calls).some((c) => c.url.includes("/file/bot") && c.url.endsWith("photos/file_1.jpg"))).toBe(true);
    expect(String(last(bodies()).text)).toMatch(/transaction ID/);

    await send(t, tgMessage(n++, TG, "ab")); // too short: asked again
    expect(String(last(bodies()).text)).toMatch(/Enter the transaction ID/);
    await send(t, tgMessage(n++, TG, "ft24 abc123"));
    expect(String(last(bodies()).text)).toContain(`Receipt received for payment ${reference}`);

    const p = await getPayment(t, reference);
    expect(p.planCode).toBe("vvip");
    expect(p.payerTransactionRef).toBe("FT24ABC123");
    expect(p.proofStorageId).toBeDefined();
    expect(p.paidTo?.accountNumber).toBe("1000123456789");
    expect(p.status).toBe("pending");
  });

  test("a receipt for someone else's payment code is refused", async () => {
    const t = setup();
    const plans = await seedPlans(t);
    const other = await createUser(t, { email: "other@test.local" });
    const { reference } = await other.as.mutation(api.payments.start, { planId: plans.vip });
    const u = await createUser(t, { email: "me@test.local" });
    await markAdult(t, u.id);
    await linkTelegram(t, u.as, TG);
    await send(t, tgCallback(n++, TG, encodeCallback({ k: "receipt", reference, accountIndex: 0 })));
    expect(String(last(bodies()).text)).toMatch(/no longer open/);
  });
});

describe("payment callbacks", () => {
  test("round-trip and fit Telegram's 64-byte limit", () => {
    const planId = "k".repeat(32);
    for (const cb of [
      { k: "plan", planId },
      { k: "payAcct", planId, accountIndex: 12 },
      { k: "receipt", reference: "HH-ABC234", accountIndex: 3 },
    ] as const) {
      const data = encodeCallback(cb);
      expect(data.length).toBeLessThanOrEqual(64);
      expect(decodeCallback(data)).toEqual(cb);
    }
    expect(decodeCallback("rc:not-a-code:0")).toBeNull();
  });
});
