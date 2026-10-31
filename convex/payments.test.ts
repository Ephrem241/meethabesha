import { describe, expect, test } from "vitest";
import { api, internal } from "./_generated/api";
import { createUser, seedPlans, setup, subscribe } from "./testHelpers.test-utils";

describe("payments and subscriptions", () => {
  test("verified payment activates subscription with plan credits", async () => {
    const t = setup();
    const plans = await seedPlans(t);
    const customer = await createUser(t, { email: "c@test.local" });
    const r = await subscribe(customer.as, plans.vvip);
    expect(r.status).toBe("success");
    const mine = await customer.as.query(api.subscriptions.mine, {});
    expect(mine.current?.planName).toBe("VVIP");
    expect(mine.current?.totalCredits).toBe(10);
    expect(mine.current?.remainingCredits).toBe(10);
    const pay = await customer.as.query(api.payments.getMyPayment, { reference: r.reference });
    expect(pay?.status).toBe("success");
  });

  test("starting checkout alone does not activate anything", async () => {
    const t = setup();
    const plans = await seedPlans(t);
    const customer = await createUser(t, { email: "c@test.local" });
    const { reference } = await customer.as.action(api.payments.startCheckout, { planId: plans.vip });
    // Return page visited without paying (e.g. user tampered with redirect)
    const r = await customer.as.action(api.payments.verifyMyPayment, { reference });
    expect(r.status).toBe("pending");
    expect((await customer.as.query(api.subscriptions.mine, {})).current).toBeNull();
  });

  test("failed payment does not activate a subscription", async () => {
    const t = setup();
    const plans = await seedPlans(t);
    const customer = await createUser(t, { email: "c@test.local" });
    const r = await subscribe(customer.as, plans.vip, "failed");
    expect(r.status).toBe("failed");
    expect((await customer.as.query(api.subscriptions.mine, {})).current).toBeNull();
  });

  test("replayed verifications are idempotent (no duplicate subscriptions or credits)", async () => {
    const t = setup();
    const plans = await seedPlans(t);
    const customer = await createUser(t, { email: "c@test.local" });
    const r = await subscribe(customer.as, plans.vip);
    // Webhook, callback and return page all firing again, concurrently.
    await Promise.all([
      t.action(internal.payments.verifyAndApply, { reference: r.reference }),
      t.action(internal.payments.verifyAndApply, { reference: r.reference }),
      customer.as.action(api.payments.verifyMyPayment, { reference: r.reference }),
      t.mutation(internal.payments.applyVerification, { reference: r.reference, status: "success", amount: 99, currency: "ETB" }),
    ]);
    const subs = await t.run((ctx) => ctx.db.query("subscriptions").collect());
    const credits = await t.run((ctx) => ctx.db.query("contactCredits").collect());
    expect(subs).toHaveLength(1);
    expect(credits).toHaveLength(1);
  });

  test("amount or currency mismatch is rejected", async () => {
    const t = setup();
    const plans = await seedPlans(t);
    const customer = await createUser(t, { email: "c@test.local" });
    const { reference } = await customer.as.action(api.payments.startCheckout, { planId: plans.vvip });
    const res = await t.mutation(internal.payments.applyVerification, { reference, status: "success", amount: 1, currency: "ETB" });
    expect(res.status).toBe("failed");
    const { reference: ref2 } = await customer.as.action(api.payments.startCheckout, { planId: plans.vvip });
    const res2 = await t.mutation(internal.payments.applyVerification, { reference: ref2, status: "success", amount: 199, currency: "USD" });
    expect(res2.status).toBe("failed");
    expect((await customer.as.query(api.subscriptions.mine, {})).current).toBeNull();
  });

  test("customers cannot verify or simulate someone else's payment", async () => {
    const t = setup();
    const plans = await seedPlans(t);
    const alice = await createUser(t, { email: "a@test.local" });
    const mallory = await createUser(t, { email: "m@test.local" });
    const { reference } = await alice.as.action(api.payments.startCheckout, { planId: plans.vip });
    await expect(mallory.as.mutation(api.payments.simulateTestPayment, { reference, outcome: "success" })).rejects.toThrow();
    await expect(mallory.as.action(api.payments.verifyMyPayment, { reference })).rejects.toThrow();
    expect(await mallory.as.query(api.payments.getMyPayment, { reference })).toBeNull();
  });

  test("price changes do not affect a checkout already started", async () => {
    const t = setup();
    const plans = await seedPlans(t);
    const sa = await createUser(t, { email: "sa@test.local", role: "super_admin" });
    const customer = await createUser(t, { email: "c@test.local" });
    const { reference } = await customer.as.action(api.payments.startCheckout, { planId: plans.vip });
    const plan = (await sa.as.query(api.plans.listAll, {})).find((p) => p._id === plans.vip)!;
    await sa.as.mutation(api.plans.update, {
      id: plans.vip, name: plan.name, code: plan.code, description: "", price: 150, currency: "ETB", billingInterval: "month",
      contactAllowance: 5, features: [], advancedFilters: false, prioritySupport: false, isPopular: false, isActive: true, displayOrder: 1,
    });
    await customer.as.mutation(api.payments.simulateTestPayment, { reference, outcome: "success" });
    expect((await customer.as.action(api.payments.verifyMyPayment, { reference })).status).toBe("success");
    const mine = await customer.as.query(api.subscriptions.mine, {});
    expect(mine.current?.totalCredits).toBe(3); // sold terms, not the new allowance
  });

  test("renewal starts a new period with fresh credits; unused credits do not roll over by default", async () => {
    const t = setup();
    const plans = await seedPlans(t);
    const admin = await createUser(t, { email: "admin@test.local", role: "admin" });
    const customer = await createUser(t, { email: "c@test.local" });
    const { insertProfile } = await import("./testHelpers.test-utils");
    const profileId = await insertProfile(t, admin.id);
    await subscribe(customer.as, plans.vip);
    await customer.as.mutation(api.unlocks.unlock, { profileId });
    await subscribe(customer.as, plans.vip);
    const mine = await customer.as.query(api.subscriptions.mine, {});
    expect(mine.current?.remainingCredits).toBe(3);
    expect(mine.history.filter((h) => h.status === "replaced")).toHaveLength(1);
    // Reopening the profile unlocked in the previous period is still free.
    const again = await customer.as.mutation(api.unlocks.unlock, { profileId });
    expect(again.alreadyUnlocked).toBe(true);
    expect(again.remainingCredits).toBe(3);
  });

  test("credits roll over when the setting is enabled", async () => {
    const t = setup();
    const plans = await seedPlans(t);
    const sa = await createUser(t, { email: "sa@test.local", role: "super_admin" });
    const customer = await createUser(t, { email: "c@test.local" });
    await sa.as.mutation(api.settings.update, { creditsRollover: true, supportEmail: "", pendingPaymentTtlHours: 24 });
    await subscribe(customer.as, plans.vip);
    await subscribe(customer.as, plans.vvip);
    const mine = await customer.as.query(api.subscriptions.mine, {});
    expect(mine.current?.totalCredits).toBe(13);
  });

  test("checkout is refused when payments are not configured", async () => {
    const t = setup();
    const plans = await seedPlans(t);
    const customer = await createUser(t, { email: "c@test.local" });
    process.env.ALLOW_TEST_PAYMENTS = "false";
    try {
      await expect(customer.as.action(api.payments.startCheckout, { planId: plans.vip })).rejects.toThrow(/not available/);
    } finally {
      process.env.ALLOW_TEST_PAYMENTS = "true";
    }
  });

  test("inactive plans cannot be purchased", async () => {
    const t = setup();
    const plans = await seedPlans(t);
    const sa = await createUser(t, { email: "sa@test.local", role: "super_admin" });
    const customer = await createUser(t, { email: "c@test.local" });
    await sa.as.mutation(api.plans.setActive, { id: plans.vip, isActive: false });
    await expect(customer.as.action(api.payments.startCheckout, { planId: plans.vip })).rejects.toThrow(/not available/);
    expect((await t.query(api.plans.listActive, {})).map((p) => p.code)).toEqual(["vvip"]);
  });

  test("late success after a checkout was marked abandoned still activates once", async () => {
    const t = setup();
    const plans = await seedPlans(t);
    const customer = await createUser(t, { email: "c@test.local" });
    const { reference } = await customer.as.action(api.payments.startCheckout, { planId: plans.vip });
    await t.mutation(internal.payments.markAbandoned, { reference });
    await customer.as.mutation(api.payments.simulateTestPayment, { reference, outcome: "success" });
    expect((await t.action(internal.payments.verifyAndApply, { reference })).status).toBe("success");
    expect((await t.run((ctx) => ctx.db.query("subscriptions").collect())).length).toBe(1);
  });

  test("refund marks payment refunded and cancels the subscription", async () => {
    const t = setup();
    const plans = await seedPlans(t);
    const sa = await createUser(t, { email: "sa@test.local", role: "super_admin" });
    const customer = await createUser(t, { email: "c@test.local" });
    const r = await subscribe(customer.as, plans.vip);
    const pay = (await sa.as.query(api.payments.adminList, {})).find((p) => p.reference === r.reference)!;
    await sa.as.mutation(api.payments.setRefundStatus, { paymentId: pay._id, status: "refunded", note: "Customer request" });
    expect((await customer.as.query(api.subscriptions.mine, {})).current).toBeNull();
  });
});
