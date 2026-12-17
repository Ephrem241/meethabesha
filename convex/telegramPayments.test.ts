import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { api, internal } from "./_generated/api";
import type { Id } from "./_generated/dataModel";
import {
  createUser,
  enableTelegram,
  errorCode,
  expireSubscriptions,
  getPayment,
  insertProfile,
  linkTelegram,
  markAdult,
  seedPlans,
  setup,
  stubFetch,
  submitTestProof,
  subscribe,
  telegramCalls,
  telegramSignIn,
  type T,
} from "./testHelpers.test-utils";

const realFetch = globalThis.fetch;
let calls: ReturnType<typeof stubFetch>;
beforeEach(() => {
  enableTelegram();
  calls = stubFetch();
});
afterEach(() => {
  globalThis.fetch = realFetch;
});

const TG = { id: 7001, first_name: "Abebe" };
const STARS = { vip: 500, vvip: 1000, superVvip: 2500 };

async function world(t: T) {
  const plans = await seedPlans(t);
  await t.run(async (ctx) => {
    await ctx.db.patch(plans.vip, { starsPrice: STARS.vip });
    await ctx.db.patch(plans.vvip, { starsPrice: STARS.vvip });
    await ctx.db.patch(plans.superVvip, { starsPrice: STARS.superVvip });
  });
  const u = await createUser(t, { email: "u@test.local" });
  await markAdult(t, u.id);
  await linkTelegram(t, u.as, TG);
  return { plans, u };
}

async function payWithStars(t: T, planId: Id<"plans">, opts: { chargeId?: string; amount?: number } = {}) {
  const p = await t.mutation(internal.telegramPayments.prepareForBot, { telegramUserId: String(TG.id), planId });
  const res = await t.mutation(internal.telegramPayments.processSuccessfulPayment, {
    reference: p.reference,
    telegramUserId: String(TG.id),
    chargeId: opts.chargeId ?? `charge-${p.reference}`,
    totalAmount: opts.amount ?? p.amount,
    currency: "XTR",
  });
  return { p, res };
}

const activeCredits = async (t: T, as: ReturnType<T["withIdentity"]>) => (await as.query(api.subscriptions.mine, {})).current;

describe("Telegram Stars payments", () => {
  test("each tier activates with its exact contact allowance: VIP 3, VVIP 10, Super VVIP 30", async () => {
    for (const [tier, expected] of [["vip", 3], ["vvip", 10], ["superVvip", 30]] as const) {
      const t = setup();
      const { plans, u } = await world(t);
      const { p, res } = await payWithStars(t, plans[tier]);
      expect(p).toMatchObject({ amount: STARS[tier] });
      expect(res.status).toBe("activated");
      const current = await activeCredits(t, u.as);
      expect([current?.totalCredits, current?.remainingCredits]).toEqual([expected, expected]);
      const payment = await t.run((ctx) => ctx.db.get(p.paymentId));
      expect(payment).toMatchObject({ provider: "telegram_stars", currency: "XTR", status: "success", telegramUserId: "7001" });
      expect(payment?.processedAt).toBeDefined();
    }
  });

  test("a repeated delivery of the same charge is processed once", async () => {
    const t = setup();
    const { plans, u } = await world(t);
    const { p } = await payWithStars(t, plans.vip, { chargeId: "charge-1" });
    const again = await t.mutation(internal.telegramPayments.processSuccessfulPayment, {
      reference: p.reference, telegramUserId: "7001", chargeId: "charge-1", totalAmount: p.amount, currency: "XTR",
    });
    expect(again.status).toBe("duplicate");
    expect(await t.run((ctx) => ctx.db.query("subscriptions").collect())).toHaveLength(1);
    expect((await activeCredits(t, u.as))?.totalCredits).toBe(3);
  });

  test("a second charge for an already processed payment is refunded, not activated twice", async () => {
    const t = setup();
    const { plans } = await world(t);
    const { p } = await payWithStars(t, plans.vip, { chargeId: "charge-1" });
    const second = await t.mutation(internal.telegramPayments.processSuccessfulPayment, {
      reference: p.reference, telegramUserId: "7001", chargeId: "charge-2", totalAmount: p.amount, currency: "XTR",
    });
    expect(second.status).toBe("refund");
    expect(await t.run((ctx) => ctx.db.query("subscriptions").collect())).toHaveLength(1);
    const refund = (await t.run((ctx) => ctx.db.query("payments").collect())).find((x) => x.telegramChargeId === "charge-2");
    expect(refund).toMatchObject({ status: "refund_pending", failureReason: "duplicate_charge" });
  });

  test("an amount mismatch never activates", async () => {
    const t = setup();
    const { plans, u } = await world(t);
    const { res, p } = await payWithStars(t, plans.vvip, { amount: 1 });
    expect(res.status).toBe("refund");
    expect(await activeCredits(t, u.as)).toBeNull();
    expect((await t.run((ctx) => ctx.db.get(p.paymentId)))?.status).toBe("refund_pending");
  });

  test("pre-checkout only approves the server-created invoice for its own payer", async () => {
    const t = setup();
    const { plans } = await world(t);
    const p = await t.mutation(internal.telegramPayments.prepareForBot, { telegramUserId: "7001", planId: plans.vip });
    const check = (over: Partial<{ reference: string; telegramUserId: string; totalAmount: number; currency: string }> = {}) =>
      t.query(internal.telegramPayments.checkPreCheckout, { reference: p.reference, telegramUserId: "7001", totalAmount: p.amount, currency: "XTR", ...over });
    expect(await check()).toEqual({ ok: true });
    expect((await check({ totalAmount: p.amount - 1 })).ok).toBe(false);
    expect((await check({ currency: "USD" })).ok).toBe(false);
    expect((await check({ telegramUserId: "6666" })).ok).toBe(false);
    expect((await check({ reference: "HH-NOPE00" })).ok).toBe(false);
    await t.run((ctx) => ctx.db.patch(plans.vip, { isActive: false }));
    expect((await check()).ok).toBe(false);
    await t.run((ctx) => ctx.db.patch(plans.vip, { isActive: true }));
    await t.mutation(internal.telegramPayments.processSuccessfulPayment, { reference: p.reference, telegramUserId: "7001", chargeId: "c1", totalAmount: p.amount, currency: "XTR" });
    expect((await check()).ok).toBe(false); // already paid
  });

  test("Stars needs a linked Telegram account, an 21+ confirmation and a Stars price", async () => {
    const t = setup();
    const plans = await seedPlans(t);
    const u = await createUser(t, { email: "u@test.local" });
    expect(await errorCode(t.mutation(internal.telegramPayments.prepareForBot, { telegramUserId: "7001", planId: plans.vip }))).toBe("TELEGRAM_REQUIRED");
    await markAdult(t, u.id);
    await linkTelegram(t, u.as, TG);
    expect(await errorCode(t.mutation(internal.telegramPayments.prepareForBot, { telegramUserId: "7001", planId: plans.vip }))).toBe("STARS_UNAVAILABLE");
  });

  test("renewing the same tier early with Stars extends from the current end date (same billing rules as manual payments)", async () => {
    const t = setup();
    const { plans, u } = await world(t);
    await payWithStars(t, plans.vip, { chargeId: "c1" });
    const firstEnd = (await activeCredits(t, u.as))!.currentPeriodEnd;
    await payWithStars(t, plans.vip, { chargeId: "c2" });
    const second = (await activeCredits(t, u.as))!;
    expect(second.currentPeriodEnd).toBeGreaterThan(firstEnd + 27 * 24 * 3600 * 1000);
    const subs = await t.run((ctx) => ctx.db.query("subscriptions").collect());
    expect(subs.map((s) => s.status).sort()).toEqual(["active", "replaced"]);
  });

  test("website (manual) and Telegram (Stars) payments share the same subscription records", async () => {
    const t = setup();
    const { plans, u } = await world(t);
    await subscribe(t, u.as, plans.vip); // manual, approved by staff
    await payWithStars(t, plans.vvip, { chargeId: "c1" }); // upgrade inside Telegram
    const current = (await activeCredits(t, u.as))!;
    expect([current.tier, current.totalCredits]).toEqual(["VVIP", 10]);
    expect((await t.run((ctx) => ctx.db.query("subscriptions").collect())).filter((s) => s.status === "active")).toHaveLength(1);
  });

  test("the Mini App gets an invoice link and reuses it for the same pending payment", async () => {
    const t = setup();
    const { plans } = await world(t);
    const s = await telegramSignIn(t, TG);
    const a = await s!.as.action(api.telegramPayments.createStarsInvoice, { planId: plans.vip });
    const b = await s!.as.action(api.telegramPayments.createStarsInvoice, { planId: plans.vip });
    expect(a).toEqual(b);
    expect(telegramCalls(calls, "createInvoiceLink")).toHaveLength(1);
    const body = telegramCalls(calls, "createInvoiceLink")[0].body!;
    expect(body).toMatchObject({ currency: "XTR", payload: a.reference, prices: [{ amount: STARS.vip }] });
  });

  test("staff refunds go through Telegram and cancel the subscription; only payments.manage may refund", async () => {
    const t = setup();
    const { plans, u } = await world(t);
    const { p } = await payWithStars(t, plans.vip, { chargeId: "c1" });
    const admin = await createUser(t, { email: "admin@test.local", role: "admin" });
    const superAdmin = await createUser(t, { email: "super@test.local", role: "super_admin" });
    expect(await errorCode(admin.as.action(api.telegramPayments.refundStars, { paymentId: p.paymentId, note: "Customer asked" }))).toBe("FORBIDDEN");
    await superAdmin.as.action(api.telegramPayments.refundStars, { paymentId: p.paymentId, note: "Customer asked" });
    expect(telegramCalls(calls, "refundStarPayment")[0].body).toEqual({ user_id: 7001, telegram_payment_charge_id: "c1" });
    expect((await t.run((ctx) => ctx.db.get(p.paymentId)))?.status).toBe("refunded");
    expect(await activeCredits(t, u.as)).toBeNull();
  });

  test("expired memberships stop unlocks on every platform", async () => {
    const t = setup();
    const { plans, u } = await world(t);
    const admin = await createUser(t, { email: "admin@test.local", role: "admin" });
    const profileId = await insertProfile(t, admin.id);
    await payWithStars(t, plans.vip, { chargeId: "c1" });
    await expireSubscriptions(t, u.id);
    expect(await errorCode(t.mutation(internal.telegram.botData.unlock, { telegramUserId: "7001", profileId }))).toBe("NO_SUBSCRIPTION");
    expect(await errorCode(u.as.mutation(api.unlocks.unlock, { profileId }))).toBe("NO_SUBSCRIPTION");
  });
});

describe("staff Telegram alerts about subscriptions", () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  async function staffWorld() {
    const t = setup();
    enableTelegram(); // setup() resets SITE_URL; buttons need a public https one
    const { plans, u } = await world(t);
    const staff = async (role: "moderator" | "admin" | "super_admin", tgId: number) => {
      const s = await createUser(t, { email: `${role}@test.local`, role });
      await t.run((ctx) =>
        ctx.db.insert("telegramAccounts", { userId: s.id, telegramUserId: String(tgId), locale: "en", notifications: true, linkedVia: "website", linkedAt: Date.now() }),
      );
      return s;
    };
    const admin = await staff("admin", 1001);
    await staff("super_admin", 1002);
    await staff("moderator", 1003);
    const flush = () => t.finishAllScheduledFunctions(vi.runAllTimers);
    await flush();
    calls.length = 0;
    const sent = (chat: number, text: string) => telegramCalls(calls, "sendMessage").filter((c) => String(c.body?.chat_id) === String(chat) && c.raw.includes(text));
    return { t, plans, u, admin, flush, sent };
  }

  test("a submitted receipt alerts admins to review; approval alerts every admin but the approver", async () => {
    const { t, plans, u, admin, flush, sent } = await staffWorld();
    const { reference } = await u.as.mutation(api.payments.start, { planId: plans.vvip });
    await flush();
    expect(telegramCalls(calls, "sendMessage")).toHaveLength(0); // opening checkout is not subscribing

    await submitTestProof(t, u.as, reference, "TXSECRET1");
    await flush();
    for (const chat of [1001, 1002]) {
      const [msg, ...rest] = sent(chat, "to review");
      expect(rest).toHaveLength(0);
      expect(msg.body?.text).toContain(`VVIP, ETB 199 (payment ${reference})`);
      expect(msg.raw).toContain("https://meethabesha.test/admin/payments");
      expect(msg.raw).not.toContain("u@test.local");
      expect(msg.raw).not.toContain("TXSECRET1");
    }

    await admin.as.mutation(api.payments.approve, { paymentId: (await getPayment(t, reference))._id });
    await flush();
    expect(sent(1001, "Membership activated")).toHaveLength(0);
    expect(sent(1002, "Membership activated")).toHaveLength(1);
    expect(sent(1002, `/admin/customers/${u.id}`)).toHaveLength(1);
    expect(sent(1003, "")).toHaveLength(0); // moderators have no payment access
  });

  test("a Stars payment alerts admins once, even if Telegram repeats the delivery", async () => {
    const { t, plans, flush, sent } = await staffWorld();
    const { p } = await payWithStars(t, plans.vip, { chargeId: "c1" });
    await t.mutation(internal.telegramPayments.processSuccessfulPayment, { reference: p.reference, telegramUserId: "7001", chargeId: "c1", totalAmount: p.amount, currency: "XTR" });
    await flush();
    for (const chat of [1001, 1002]) {
      expect(sent(chat, "Membership activated")).toHaveLength(1);
      expect(sent(chat, "Membership activated")[0].body?.text).toContain("VIP, 500 ⭐");
    }
  });

  test("a rejected payment sends no activation alert", async () => {
    const { t, plans, u, flush, sent } = await staffWorld();
    await subscribe(t, u.as, plans.vip, "failed");
    await flush();
    expect(sent(1002, "to review")).toHaveLength(1);
    expect(sent(1002, "Membership activated")).toHaveLength(0);
  });
});

describe("default plans", () => {
  test("seeded memberships keep the exact unlock limits: VIP 3, VVIP 10, Super VVIP 30", async () => {
    const t = setup();
    await t.mutation(internal.plans.seedDefaults, {});
    const plans = await t.query(api.plans.listActive, {});
    expect(plans.map((p) => [p.tier, p.contactAllowance])).toEqual([["VIP", 3], ["VVIP", 10], ["SUPER_VVIP", 30]]);
  });
});
