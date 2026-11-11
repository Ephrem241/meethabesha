import { afterEach, beforeEach, describe, expect, test } from "vitest";
import { internal } from "../_generated/api";
import {
  createUser,
  enableTelegram,
  linkTelegram,
  markAdult,
  seedPlans,
  setup,
  stubFetch,
  TEST_WEBHOOK_SECRET,
  telegramCalls,
  tgMessage,
  type T,
} from "../testHelpers.test-utils";
import { sanitizeUpdate } from "./webhook";

const realFetch = globalThis.fetch;
let calls: ReturnType<typeof stubFetch>;
beforeEach(() => {
  enableTelegram();
  calls = stubFetch();
});
afterEach(() => {
  globalThis.fetch = realFetch;
});

const post = (t: T, body: unknown, headers: Record<string, string> = { "X-Telegram-Bot-Api-Secret-Token": TEST_WEBHOOK_SECRET }) =>
  t.fetch("/telegram/webhook", { method: "POST", headers: { "Content-Type": "application/json", ...headers }, body: typeof body === "string" ? body : JSON.stringify(body) });

const scheduledBotRuns = async (t: T) =>
  (await t.run((ctx) => ctx.db.system.query("_scheduled_functions").collect())).filter((j) => j.name.includes("telegram/bot"));

describe("Telegram webhook", () => {
  test("rejects requests without the secret token header, before reading anything", async () => {
    const t = setup();
    expect((await post(t, tgMessage(1, { id: 1 }, "/start"), {})).status).toBe(401);
    expect((await post(t, tgMessage(1, { id: 1 }, "/start"), { "X-Telegram-Bot-Api-Secret-Token": "wrong-secret-wrong-secret" })).status).toBe(401);
    expect(await t.run((ctx) => ctx.db.query("telegramUpdates").collect())).toHaveLength(0);
    expect(await scheduledBotRuns(t)).toHaveLength(0);
  });

  test("fails closed when no secret is configured", async () => {
    const t = setup();
    delete process.env.TELEGRAM_WEBHOOK_SECRET;
    expect((await post(t, tgMessage(1, { id: 1 }, "/start"))).status).toBe(503);
  });

  test("accepts a valid update once, even when Telegram retries it", async () => {
    const t = setup();
    const update = tgMessage(42, { id: 7001 }, "/start");
    expect((await post(t, update)).status).toBe(200);
    expect((await post(t, update)).status).toBe(200);
    expect(await t.run((ctx) => ctx.db.query("telegramUpdates").collect())).toHaveLength(1);
    expect(await scheduledBotRuns(t)).toHaveLength(1);
  });

  test("rejects malformed and oversized bodies", async () => {
    const t = setup();
    expect((await post(t, "{not json")).status).toBe(400);
    expect((await post(t, { hello: "world" })).status).toBe(400);
    expect((await post(t, JSON.stringify({ update_id: 1, message: { text: "x".repeat(1_100_000) } }))).status).toBe(413);
  });

  test("rate-limits a flooding user, but never drops payments", async () => {
    const t = setup();
    for (let i = 0; i < 35; i++) await post(t, tgMessage(100 + i, { id: 9 }, "hi"));
    expect((await scheduledBotRuns(t)).length).toBe(30);
    await post(t, {
      update_id: 999,
      message: { message_id: 1, from: { id: 9, is_bot: false, first_name: "x" }, chat: { id: 9, type: "private" }, date: 1, successful_payment: { currency: "XTR", total_amount: 1, invoice_payload: "HH-X", telegram_payment_charge_id: "c" } },
    });
    expect((await scheduledBotRuns(t)).length).toBe(31);
  });

  test("answers pre-checkout queries synchronously from server-side validation", async () => {
    const t = setup();
    const plans = await seedPlans(t);
    await t.run((ctx) => ctx.db.patch(plans.vip, { starsPrice: 500 }));
    const u = await createUser(t, { email: "u@test.local" });
    await markAdult(t, u.id);
    await linkTelegram(t, u.as, { id: 7001 });
    const p = await t.mutation(internal.telegramPayments.prepareForBot, { telegramUserId: "7001", planId: plans.vip });
    const q = (id: number, amount: number, from = 7001) => ({
      update_id: id,
      pre_checkout_query: { id: `q${id}`, from: { id: from, is_bot: false, first_name: "A" }, currency: "XTR", total_amount: amount, invoice_payload: p.reference },
    });
    await post(t, q(1, 500));
    await post(t, q(2, 499));
    await post(t, q(3, 500, 6666));
    const answers = telegramCalls(calls, "answerPreCheckoutQuery").map((c) => c.body);
    expect(answers.map((a) => [a!.pre_checkout_query_id, a!.ok])).toEqual([["q1", true], ["q2", false], ["q3", false]]);
  });

  test("only the fields the bot uses are kept from an update (including receipt media)", () => {
    const clean = sanitizeUpdate({
      update_id: 1,
      message: {
        message_id: 2,
        from: { id: 3, is_bot: false, first_name: "A", phone_number: "+1555" } as never,
        chat: { id: 3, type: "private", photo: "x" } as never,
        date: 1,
        text: "hi",
        caption: "TXN-1234",
        photo: [{ file_id: "f1", file_unique_id: "u1", width: 800, height: 600, file_size: 4096 }],
        document: { file_id: "d1", file_unique_id: "ud1", file_name: "receipt.png", mime_type: "image/png", file_size: 8192 },
        contact: { phone_number: "+1555" },
      } as never,
    });
    expect(JSON.stringify(clean)).not.toContain("+1555");
    expect(clean.message?.text).toBe("hi");
    expect(clean.message?.caption).toBe("TXN-1234");
    expect(clean.message?.photo).toEqual([{ file_id: "f1", file_unique_id: "u1", width: 800, height: 600, file_size: 4096 }]);
    expect(clean.message?.document).toEqual({ file_id: "d1", file_unique_id: "ud1", file_name: "receipt.png", mime_type: "image/png", file_size: 8192 });
  });
});
