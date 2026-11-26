import { describe, expect, test } from "vitest";
import { api, internal } from "./_generated/api";
import {
  createUser,
  getPayment,
  insertProfile,
  reviewer,
  seedPlans,
  setup,
  storeTestImage,
  submitTestProof,
  subscribe,
} from "./testHelpers.test-utils";

describe("manual payments and subscriptions", () => {
  test("approved payment activates subscription with plan credits", async () => {
    const t = setup();
    const plans = await seedPlans(t);
    const customer = await createUser(t, { email: "c@test.local" });
    const r = await subscribe(t, customer.as, plans.vvip);
    expect(r.status).toBe("success");
    const mine = await customer.as.query(api.subscriptions.mine, {});
    expect(mine.current?.planName).toBe("VVIP");
    expect(mine.current?.tier).toBe("VVIP");
    expect(mine.current?.accessibleCategories).toEqual(["VIP", "VVIP"]);
    expect(mine.current?.totalCredits).toBe(10);
    expect(mine.current?.remainingCredits).toBe(10);
    const pay = await customer.as.query(api.payments.getMyPayment, { reference: r.reference });
    expect(pay?.status).toBe("success");
    expect(pay?.tier).toBe("VVIP");
    expect(pay?.paidTo?.label).toBe("Test Bank");
  });

  test("the membership tier is fixed when checkout starts", async () => {
    const t = setup();
    const plans = await seedPlans(t);
    const customer = await createUser(t, { email: "c@test.local" });
    const { reference } = await customer.as.mutation(api.payments.start, { planId: plans.vip });
    // The plan is re-tiered after checkout started (e.g. a data fix); the sale stands as sold.
    await t.run((ctx) => ctx.db.patch(plans.vip, { tier: "SUPER_VVIP" }));
    await submitTestProof(t, customer.as, reference);
    await (await reviewer(t)).mutation(api.payments.approve, { paymentId: (await getPayment(t, reference))._id });
    expect((await customer.as.query(api.subscriptions.mine, {})).current?.tier).toBe("VIP");
  });

  test("each membership tier is sold by exactly one plan", async () => {
    const t = setup();
    const plans = await seedPlans(t);
    const sa = await createUser(t, { email: "sa@test.local", role: "super_admin" });
    const vip = (await sa.as.query(api.plans.listAll, {})).find((p) => p._id === plans.vip)!;
    const input = {
      name: "Gold", code: "gold", description: "", price: 500, currency: "ETB", billingInterval: "month" as const, tier: "VVIP" as const,
      contactAllowance: 50, features: [], advancedFilters: false, prioritySupport: false, isPopular: false, isActive: true, displayOrder: 4,
    };
    await expect(sa.as.mutation(api.plans.create, input)).rejects.toThrow(/already sells/);
    await expect(sa.as.mutation(api.plans.update, { ...input, id: vip._id, code: "vip", name: "VIP" })).rejects.toThrow(/already sells/);
    expect((await t.query(api.plans.listActive, {})).map((p) => p.tier)).toEqual(["VIP", "VVIP", "SUPER_VVIP"]);
  });

  test("a rejected (failed) payment grants no membership and no profile access", async () => {
    const t = setup();
    const plans = await seedPlans(t);
    const admin = await createUser(t, { email: "admin@test.local", role: "admin" });
    const customer = await createUser(t, { email: "c@test.local" });
    const profileId = await insertProfile(t, admin.id, { category: "VIP" });
    const r = await subscribe(t, customer.as, plans.superVvip, "failed");
    expect(r.status).toBe("failed");
    expect((await customer.as.query(api.subscriptions.mine, {})).current).toBeNull();
    expect(await customer.as.query(api.profiles.get, { id: profileId })).toBeNull();
    await expect(customer.as.mutation(api.unlocks.unlock, { profileId })).rejects.toThrow(/membership is required/);
    const [pay] = await customer.as.query(api.payments.myPayments, {});
    expect(pay.status).toBe("failed");
    expect(pay.failureReason).toBe("proof_rejected");
  });

  test("starting a payment and submitting proof do not activate anything", async () => {
    const t = setup();
    const plans = await seedPlans(t);
    const customer = await createUser(t, { email: "c@test.local" });
    const { reference } = await customer.as.mutation(api.payments.start, { planId: plans.vip });
    expect(reference).toMatch(/^HH-[A-Z0-9]{6}$/);
    expect((await customer.as.query(api.subscriptions.mine, {})).current).toBeNull();
    await submitTestProof(t, customer.as, reference);
    const pay = await customer.as.query(api.payments.getMyPayment, { reference });
    expect(pay?.status).toBe("pending");
    expect(pay?.proofSubmitted).toBe(true);
    expect(pay?.transactionRef).toBe(`TX-${reference}`);
    expect((await customer.as.query(api.subscriptions.mine, {})).current).toBeNull();
  });

  test("starting again for the same plan reuses the unfinished payment", async () => {
    const t = setup();
    const plans = await seedPlans(t);
    const customer = await createUser(t, { email: "c@test.local" });
    const a = await customer.as.mutation(api.payments.start, { planId: plans.vip });
    const b = await customer.as.mutation(api.payments.start, { planId: plans.vip });
    const c = await customer.as.mutation(api.payments.start, { planId: plans.vvip });
    expect(b.reference).toBe(a.reference);
    expect(c.reference).not.toBe(a.reference);
  });

  test("rejected proof does not activate, and the customer sees the reason", async () => {
    const t = setup();
    const plans = await seedPlans(t);
    const customer = await createUser(t, { email: "c@test.local" });
    const r = await subscribe(t, customer.as, plans.vip, "failed");
    expect(r.status).toBe("failed");
    expect((await customer.as.query(api.subscriptions.mine, {})).current).toBeNull();
    const pay = await customer.as.query(api.payments.getMyPayment, { reference: r.reference });
    expect(pay?.failureReason).toBe("proof_rejected");
    expect(pay?.reviewNote).toBe("Receipt does not match");
  });

  test("a payment can only be decided once (no duplicate subscriptions or credits)", async () => {
    const t = setup();
    const plans = await seedPlans(t);
    const customer = await createUser(t, { email: "c@test.local" });
    const r = await subscribe(t, customer.as, plans.vip);
    const admin = await reviewer(t);
    await expect(admin.mutation(api.payments.approve, { paymentId: r.paymentId })).rejects.toThrow(/not awaiting review/);
    await expect(admin.mutation(api.payments.reject, { paymentId: r.paymentId, reason: "Too late" })).rejects.toThrow(/not awaiting review/);
    expect(await t.run((ctx) => ctx.db.query("subscriptions").collect())).toHaveLength(1);
    expect(await t.run((ctx) => ctx.db.query("contactCredits").collect())).toHaveLength(1);

    const rejected = await subscribe(t, customer.as, plans.vvip, "failed");
    await expect(admin.mutation(api.payments.approve, { paymentId: rejected.paymentId })).rejects.toThrow(/not awaiting review/);
  });

  test("payments without proof cannot be approved", async () => {
    const t = setup();
    const plans = await seedPlans(t);
    const customer = await createUser(t, { email: "c@test.local" });
    const { reference } = await customer.as.mutation(api.payments.start, { planId: plans.vip });
    const { _id } = await getPayment(t, reference);
    await expect((await reviewer(t)).mutation(api.payments.approve, { paymentId: _id })).rejects.toThrow(/not awaiting review/);
  });

  test("only admins and super admins can approve or reject", async () => {
    const t = setup();
    const plans = await seedPlans(t);
    const customer = await createUser(t, { email: "c@test.local" });
    const moderator = await createUser(t, { email: "mod@test.local", role: "moderator" });
    const superAdmin = await createUser(t, { email: "sa@test.local", role: "super_admin" });
    const { reference } = await customer.as.mutation(api.payments.start, { planId: plans.vip });
    await submitTestProof(t, customer.as, reference);
    const { _id: paymentId } = await getPayment(t, reference);
    await expect(customer.as.mutation(api.payments.approve, { paymentId })).rejects.toThrow();
    await expect(moderator.as.mutation(api.payments.approve, { paymentId })).rejects.toThrow();
    await expect(moderator.as.mutation(api.payments.reject, { paymentId, reason: "nope" })).rejects.toThrow();
    await superAdmin.as.mutation(api.payments.approve, { paymentId });
    expect((await getPayment(t, reference)).status).toBe("success");
  });

  test("customers cannot submit proof for or view someone else's payment", async () => {
    const t = setup();
    const plans = await seedPlans(t);
    const alice = await createUser(t, { email: "a@test.local" });
    const mallory = await createUser(t, { email: "m@test.local" });
    const { reference } = await alice.as.mutation(api.payments.start, { planId: plans.vip });
    await expect(submitTestProof(t, mallory.as, reference)).rejects.toThrow(/not found/);
    expect(await mallory.as.query(api.payments.getMyPayment, { reference })).toBeNull();
  });

  test("a transaction ID cannot be reused on another payment", async () => {
    const t = setup();
    const plans = await seedPlans(t);
    const alice = await createUser(t, { email: "a@test.local" });
    const bob = await createUser(t, { email: "b@test.local" });
    const a = await alice.as.mutation(api.payments.start, { planId: plans.vip });
    await submitTestProof(t, alice.as, a.reference, "FT24ABC123");
    const b = await bob.as.mutation(api.payments.start, { planId: plans.vip });
    // Same ID with different spacing / case is still a duplicate.
    await expect(submitTestProof(t, bob.as, b.reference, " ft24abc 123 ")).rejects.toThrow(/already been submitted/);
    // A rejected payment's transaction ID may be resubmitted on a new payment.
    await (await reviewer(t)).mutation(api.payments.reject, { paymentId: (await getPayment(t, a.reference))._id, reason: "Blurry image" });
    await submitTestProof(t, bob.as, b.reference, "FT24ABC123");
    expect((await getPayment(t, b.reference)).payerTransactionRef).toBe("FT24ABC123");
  });

  test("proof must be an image and a plausible transaction ID", async () => {
    const t = setup();
    const plans = await seedPlans(t);
    const customer = await createUser(t, { email: "c@test.local" });
    const { reference } = await customer.as.mutation(api.payments.start, { planId: plans.vip });
    const [account] = await t.query(api.paymentAccounts.listActive, {});
    const pdf = await storeTestImage(t, "application/pdf");
    await expect(
      customer.as.mutation(api.payments.submitProof, { reference, storageId: pdf, transactionRef: "FT123456", accountId: account._id }),
    ).rejects.toThrow(/JPEG, PNG/);
    const png = await storeTestImage(t);
    await expect(
      customer.as.mutation(api.payments.submitProof, { reference, storageId: png, transactionRef: "ab", accountId: account._id }),
    ).rejects.toThrow(/transaction ID/);
    expect((await getPayment(t, reference)).proofSubmittedAt).toBeUndefined();
  });

  test("a receipt can be submitted without a transaction ID or sender name", async () => {
    const t = setup();
    const plans = await seedPlans(t);
    const customer = await createUser(t, { email: "c@test.local" });
    const { reference } = await customer.as.mutation(api.payments.start, { planId: plans.vip });
    const [account] = await t.query(api.paymentAccounts.listActive, {});
    const png = await storeTestImage(t);
    await customer.as.mutation(api.payments.submitProof, { reference, storageId: png, accountId: account._id });
    const pay = await getPayment(t, reference);
    expect(pay.proofSubmittedAt).toBeDefined();
    expect(pay.payerTransactionRef).toBeUndefined();
    expect(pay.payerName).toBeUndefined();
  });

  test("payments are refused when no payment account is active", async () => {
    const t = setup();
    const plans = await seedPlans(t);
    const sa = await createUser(t, { email: "sa@test.local", role: "super_admin" });
    const customer = await createUser(t, { email: "c@test.local" });
    const [account] = await t.query(api.paymentAccounts.listActive, {});
    await sa.as.mutation(api.paymentAccounts.setActive, { id: account._id, isActive: false });
    expect((await t.query(api.settings.publicSettings, {})).paymentsOpen).toBe(false);
    await expect(customer.as.mutation(api.payments.start, { planId: plans.vip })).rejects.toThrow(/not available/);
  });

  test("only super admins manage payment accounts", async () => {
    const t = setup();
    await seedPlans(t);
    const admin = await createUser(t, { email: "admin@test.local", role: "admin" });
    const sa = await createUser(t, { email: "sa@test.local", role: "super_admin" });
    const input = { label: "Telebirr", accountName: "Meethabesha", accountNumber: "0911000000", isActive: true, displayOrder: 2 };
    await expect(admin.as.mutation(api.paymentAccounts.upsert, input)).rejects.toThrow();
    await sa.as.mutation(api.paymentAccounts.upsert, input);
    expect((await t.query(api.paymentAccounts.listActive, {})).map((a) => a.label)).toEqual(["Test Bank", "Telebirr"]);
  });

  test("inactive plans cannot be purchased", async () => {
    const t = setup();
    const plans = await seedPlans(t);
    const sa = await createUser(t, { email: "sa@test.local", role: "super_admin" });
    const customer = await createUser(t, { email: "c@test.local" });
    await sa.as.mutation(api.plans.setActive, { id: plans.vip, isActive: false });
    await expect(customer.as.mutation(api.payments.start, { planId: plans.vip })).rejects.toThrow(/not available/);
    expect((await t.query(api.plans.listActive, {})).map((p) => p.code)).toEqual(["vvip", "super-vvip"]);
  });

  test("price changes do not affect a payment already started", async () => {
    const t = setup();
    const plans = await seedPlans(t);
    const sa = await createUser(t, { email: "sa@test.local", role: "super_admin" });
    const customer = await createUser(t, { email: "c@test.local" });
    const { reference } = await customer.as.mutation(api.payments.start, { planId: plans.vip });
    const plan = (await sa.as.query(api.plans.listAll, {})).find((p) => p._id === plans.vip)!;
    await sa.as.mutation(api.plans.update, {
      id: plans.vip, name: plan.name, code: plan.code, description: "", price: 150, currency: "ETB", billingInterval: "month", tier: "VIP",
      contactAllowance: 5, features: [], advancedFilters: false, prioritySupport: false, isPopular: false, isActive: true, displayOrder: 1,
    });
    await submitTestProof(t, customer.as, reference);
    await sa.as.mutation(api.payments.approve, { paymentId: (await getPayment(t, reference))._id });
    const mine = await customer.as.query(api.subscriptions.mine, {});
    expect(mine.current?.totalCredits).toBe(3); // sold terms, not the new allowance
    expect((await getPayment(t, reference)).amount).toBe(99);
  });

  test("renewal starts a new period with fresh credits; unused credits do not roll over by default", async () => {
    const t = setup();
    const plans = await seedPlans(t);
    const admin = await createUser(t, { email: "admin@test.local", role: "admin" });
    const customer = await createUser(t, { email: "c@test.local" });
    const profileId = await insertProfile(t, admin.id);
    await subscribe(t, customer.as, plans.vip);
    await customer.as.mutation(api.unlocks.unlock, { profileId });
    const firstEnd = (await customer.as.query(api.subscriptions.mine, {})).current!.currentPeriodEnd;
    await subscribe(t, customer.as, plans.vip);
    const mine = await customer.as.query(api.subscriptions.mine, {});
    expect(mine.current?.remainingCredits).toBe(3);
    expect(mine.history.filter((h) => h.status === "replaced")).toHaveLength(1);
    // Renewing early extends from the old end date: no paid days are lost.
    expect(mine.current!.currentPeriodEnd).toBeGreaterThan(firstEnd + 27 * 24 * 60 * 60 * 1000);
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
    await subscribe(t, customer.as, plans.vip);
    await subscribe(t, customer.as, plans.vvip);
    const mine = await customer.as.query(api.subscriptions.mine, {});
    expect(mine.current?.totalCredits).toBe(13);
  });

  test("cleanup cancels stale payments without proof but keeps proofs awaiting review", async () => {
    const t = setup();
    const plans = await seedPlans(t);
    const customer = await createUser(t, { email: "c@test.local" });
    const unpaid = await customer.as.mutation(api.payments.start, { planId: plans.vip });
    const proofed = await customer.as.mutation(api.payments.start, { planId: plans.vvip });
    await submitTestProof(t, customer.as, proofed.reference);
    const old = Date.now() - 48 * 60 * 60 * 1000;
    await t.run(async (ctx) => {
      for (const p of await ctx.db.query("payments").collect()) await ctx.db.patch(p._id, { createdAt: old });
    });
    await t.mutation(internal.payments.cleanupStalePending, {});
    expect((await getPayment(t, unpaid.reference)).status).toBe("cancelled");
    expect((await getPayment(t, proofed.reference)).status).toBe("pending");
    expect(await (await reviewer(t)).query(api.payments.reviewCount, {})).toBe(1);
  });

  test("refund marks payment refunded and cancels the subscription", async () => {
    const t = setup();
    const plans = await seedPlans(t);
    const sa = await createUser(t, { email: "sa@test.local", role: "super_admin" });
    const customer = await createUser(t, { email: "c@test.local" });
    const r = await subscribe(t, customer.as, plans.vip);
    await sa.as.mutation(api.payments.setRefundStatus, { paymentId: r.paymentId, status: "refunded", note: "Customer request" });
    expect((await customer.as.query(api.subscriptions.mine, {})).current).toBeNull();
  });
});
