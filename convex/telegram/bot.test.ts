import { afterEach, beforeEach, describe, expect, test } from "vitest";
import { api, internal } from "../_generated/api";
import {
  addPhotoPair,
  createUser,
  enableTelegram,
  getPayment,
  insertProfile,
  linkTelegram,
  markAdult,
  seedPlans,
  setup,
  storageIdsOf,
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

  test("each plan says which profiles it opens and how long it lasts, like the website", async () => {
    const t = setup();
    await seedPlans(t);
    await t.run(async (ctx) => {
      const vip = (await ctx.db.query("plans").collect()).find((p) => p.code === "vip")!;
      await ctx.db.patch(vip._id, { description: "A simple start <for> you." });
    });
    await send(t, tgMessage(n++, TG, "/start"));
    const text = String(last(bodies()).text);
    const block = (name: string) => text.split("\n\n").find((b) => b.includes(`<b>${name}</b>`))!;
    expect(block("VIP")).toContain("<i>A simple start &lt;for&gt; you.</i>");
    expect(block("VIP")).toContain("Opens VIP profiles");
    expect(block("VVIP")).toContain("Opens VIP + VVIP profiles");
    expect(block("Super VVIP")).toContain("Opens VIP + VVIP + Super VVIP profiles");
    expect(block("VIP")).toContain("Valid for 1 month from activation");
    expect(block("VVIP")).not.toContain("<i>");

    await send(t, tgMessage(n++, { ...TG, id: 7002, language_code: "am" }, "/start"));
    const am = String(last(bodies()).text);
    expect(am).toContain("የሚከፍታቸው መገለጫዎች፦ VIP + VVIP");
    expect(am).toContain("ለ1 ወር ያገለግላል");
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

describe("Telegram bot bottom keyboard, sample profiles and how it works", () => {
  const sent = () => telegramCalls(calls).filter((c) => c.method === "sendMessage").map((c) => c.body!);
  const chatState = (t: T) => t.run((ctx) => ctx.db.query("telegramChatState").withIndex("by_telegram", (q) => q.eq("telegramUserId", String(TG.id))).unique());

  test("/start shows the bottom keyboard: Plans, Sample Profiles, How it works, Menu", async () => {
    const t = setup();
    await seedPlans(t);
    await send(t, tgMessage(n++, TG, "/start"));
    const [welcome, plansMsg] = sent();
    expect(String(welcome.text)).toContain("Welcome to");
    expect(welcome.reply_markup).toEqual({
      keyboard: [
        [{ text: "💎 Plans" }, { text: "🔥 Sample Profiles" }],
        [{ text: "ℹ️ How it works" }, { text: "☰ Menu" }],
      ],
      resize_keyboard: true,
      is_persistent: true,
      input_field_placeholder: "Choose an option below",
    });
    // Unlinked users can't pay yet, so the plan list offers linking.
    expect(JSON.stringify(plansMsg.reply_markup)).toContain(encodeCallback({ k: "link" }));
  });

  test("/start without any active plan says so instead of staying silent", async () => {
    const t = setup();
    await send(t, tgMessage(n++, TG, "/start"));
    expect(sent()).toHaveLength(2);
    expect(String(last(sent()).text)).toMatch(/no plans available/);
  });

  test("the Plans key lists the plans, even from a retired mode or while a transaction ID is expected", async () => {
    const t = setup();
    const plans = await seedPlans(t);
    for (const mode of ["ai", "receipt_ref"] as const) {
      await send(t, tgMessage(n++, TG, "/help")); // creates the chat state
      const s = (await chatState(t))!;
      await t.run((ctx) => ctx.db.patch(s._id, { mode }));
      await send(t, tgMessage(n++, TG, "💎 Plans"));
      const msg = last(sent());
      expect(String(msg.text), mode).toMatch(/<b>VIP<\/b>[\s\S]*99 Birr/);
      expect(JSON.stringify(msg.reply_markup)).toContain(encodeCallback({ k: "plan", planId: plans.vip }));
      expect((await chatState(t))!.mode).toBe("menu");
    }
    expect(await t.run((ctx) => ctx.db.query("payments").collect())).toHaveLength(0);
  });

  test("Sample Profiles shows the homepage samples as a protected blurred album and a list", async () => {
    const t = setup();
    await seedPlans(t);
    const admin = await createUser(t, { email: "admin@test.local", role: "admin" });
    const sara = await insertProfile(t, admin.id, { name: "Sample Sara", featured: true });
    const hana = await insertProfile(t, admin.id, { name: "Sample Hana", featured: true });
    const hidden = await insertProfile(t, admin.id, { name: "Members Only" });
    const blurred = [(await addPhotoPair(t, sara)).blurred, (await addPhotoPair(t, hana)).blurred];
    await addPhotoPair(t, hidden);

    await send(t, tgMessage(n++, TG, "🔥 Sample Profiles"));
    const albums = telegramCalls(calls, "sendMediaGroup");
    expect(albums).toHaveLength(1);
    expect(albums[0].body?.protect_content).toBe(true);
    const media = albums[0].body!.media as { type: string; media: string; caption?: string }[];
    expect(media.map((m) => m.type)).toEqual(["photo", "photo"]);
    // Only the face-blurred derivatives, through signed /img URLs.
    expect(storageIdsOf(media.map((m) => m.media)).sort()).toEqual([...blurred].sort());
    expect(media[0].caption).toMatch(/blurred for privacy/);

    const list = last(sent());
    expect(list.parse_mode).toBe("HTML");
    expect(list.protect_content).toBe(true);
    expect(String(list.text)).toContain("Sample Sara");
    expect(String(list.text)).toContain("Sample Hana");
    expect(String(list.text)).not.toContain("Members Only");
    const kb = JSON.stringify(list.reply_markup);
    expect(kb).toContain(encodeCallback({ k: "view", profileId: sara }));
    expect(kb).toContain(encodeCallback({ k: "plans" }));
    expect(kb).not.toContain(hidden);
  });

  test("Sample Profiles in Amharic, and with photos turned off, sends the list only", async () => {
    const t = setup();
    await t.run((ctx) => ctx.db.insert("settings", { key: "telegram.bot", value: { sendPhotos: false }, updatedAt: Date.now() }));
    const admin = await createUser(t, { email: "admin@test.local", role: "admin" });
    const sara = await insertProfile(t, admin.id, { name: "Sample Sara", featured: true });
    await addPhotoPair(t, sara);
    await send(t, tgMessage(n++, { ...TG, language_code: "am" }, "🔥 ናሙና መገለጫዎች"));
    expect(telegramCalls(calls, "sendMediaGroup")).toHaveLength(0);
    expect(telegramCalls(calls, "sendPhoto")).toHaveLength(0);
    expect(String(last(sent()).text)).toContain("Sample Sara");
  });

  test("Sample Profiles with no samples points to the plans", async () => {
    const t = setup();
    await send(t, tgMessage(n++, TG, "🔥 Sample Profiles"));
    expect(String(last(sent()).text)).toMatch(/no sample profiles/);
    expect(JSON.stringify(last(sent()).reply_markup)).toContain(encodeCallback({ k: "plans" }));
  });

  test("How it works explains the steps and common questions; Menu opens the full menu", async () => {
    const t = setup();
    await send(t, tgMessage(n++, TG, "ℹ️ How it works"));
    const how = String(last(sent()).text);
    expect(how).toMatch(/<b>How .* works<\/b>/);
    expect(how).toContain("Telebirr");
    expect(how).toMatch(/<b>❓ How do I pay\?<\/b>/);
    await send(t, tgMessage(n++, TG, "☰ Menu"));
    expect(JSON.stringify(last(sent()).reply_markup)).toContain(encodeCallback({ k: "discover", reset: true }));
  });

  test("typed words work in the menu, and the new commands and buttons reach the same screens", async () => {
    const t = setup();
    await seedPlans(t);
    await send(t, tgMessage(n++, TG, "plans"));
    expect(String(last(sent()).text)).toMatch(/<b>VIP<\/b>/);
    await send(t, tgMessage(n++, TG, "/how"));
    expect(String(last(sent()).text)).toMatch(/<b>How .* works<\/b>/);
    await send(t, tgMessage(n++, TG, "/samples"));
    expect(String(last(sent()).text)).toMatch(/no sample profiles/);
    await send(t, tgCallback(n++, TG, encodeCallback({ k: "how" })));
    expect(String(last(sent()).text)).toMatch(/<b>How .* works<\/b>/);
    await send(t, tgCallback(n++, TG, encodeCallback({ k: "plans" })));
    expect(String(last(sent()).text)).toMatch(/<b>VIP<\/b>/);
  });

  test("changing language re-sends the bottom keyboard in that language", async () => {
    const t = setup();
    await send(t, tgCallback(n++, TG, encodeCallback({ k: "setLocale", locale: "am" })));
    expect(JSON.stringify(sent()[0].reply_markup)).toContain("💎 እቅዶች");
  });

  test("if loading the chat fails, the user still gets an error message instead of silence", async () => {
    const t = setup();
    // Two rows for one settings key make every read of it throw.
    await t.run(async (ctx) => {
      await ctx.db.insert("settings", { key: "telegram.bot", value: {}, updatedAt: Date.now() });
      await ctx.db.insert("settings", { key: "telegram.bot", value: {}, updatedAt: Date.now() });
    });
    await send(t, tgMessage(n++, TG, "/start"));
    expect(sent().map((b) => String(b.text))).toEqual(["Something went wrong. Please try again."]);
    await send(t, tgCallback(n++, TG, encodeCallback({ k: "menu" })));
    expect(telegramCalls(calls, "answerCallbackQuery")).toHaveLength(1);
  });

  test("new callbacks round-trip", () => {
    for (const cb of [{ k: "plans" }, { k: "samples" }, { k: "how" }] as const) expect(decodeCallback(encodeCallback(cb))).toEqual(cb);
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
