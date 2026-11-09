import { describe, expect, test } from "vitest";
import { api, internal } from "./_generated/api";
import { createUser, insertProfile, seedPlans, setup, subscribe } from "./testHelpers.test-utils";

async function errorCode(p: Promise<unknown>) {
  try {
    await p;
    return null;
  } catch (e) {
    const data = (e as { data?: { code?: string } }).data;
    return data?.code ?? (e as Error).message;
  }
}

async function creditsOf(t: ReturnType<typeof setup>, userId: string) {
  return await t.run(async (ctx) => {
    const rows = await ctx.db.query("contactCredits").collect();
    return rows.filter((r) => r.userId === userId);
  });
}

describe("contact unlocking", () => {
  test("requires sign-in", async () => {
    const t = setup();
    const admin = await createUser(t, { email: "admin@test.local", role: "admin" });
    const profileId = await insertProfile(t, admin.id);
    expect(await errorCode(t.mutation(api.unlocks.unlock, { profileId }))).toBe("UNAUTHENTICATED");
  });

  test("requires an active subscription", async () => {
    const t = setup();
    const admin = await createUser(t, { email: "admin@test.local", role: "admin" });
    const customer = await createUser(t, { email: "c@test.local" });
    const profileId = await insertProfile(t, admin.id);
    expect(await errorCode(customer.as.mutation(api.unlocks.unlock, { profileId }))).toBe("NO_SUBSCRIPTION");
  });

  test("unlock consumes exactly one credit and reveals contact; reopening is free", async () => {
    const t = setup();
    const plans = await seedPlans(t);
    const admin = await createUser(t, { email: "admin@test.local", role: "admin" });
    const customer = await createUser(t, { email: "c@test.local" });
    const profileId = await insertProfile(t, admin.id, { phone: "+251922333444" });
    await subscribe(t, customer.as, plans.vip);

    const first = await customer.as.mutation(api.unlocks.unlock, { profileId });
    expect(first.alreadyUnlocked).toBe(false);
    expect(first.contact.phone).toBe("+251922333444");
    expect(first.remainingCredits).toBe(2);

    const again = await customer.as.mutation(api.unlocks.unlock, { profileId });
    expect(again.alreadyUnlocked).toBe(true);
    expect(again.remainingCredits).toBe(2);

    const [c] = await creditsOf(t, customer.id);
    expect(c.usedCredits).toBe(1);
    expect(c.remainingCredits).toBe(2);

    const status = await customer.as.query(api.unlocks.statusForProfile, { profileId });
    expect(status && status.signedIn && status.contact?.phone).toBe("+251922333444");

    const unlockRows = await t.run((ctx) => ctx.db.query("contactUnlocks").collect());
    expect(unlockRows).toHaveLength(1);
  });

  test("concurrent unlocks of the same profile deduct only one credit", async () => {
    const t = setup();
    const plans = await seedPlans(t);
    const admin = await createUser(t, { email: "admin@test.local", role: "admin" });
    const customer = await createUser(t, { email: "c@test.local" });
    const profileId = await insertProfile(t, admin.id);
    await subscribe(t, customer.as, plans.vip);
    await Promise.all([
      customer.as.mutation(api.unlocks.unlock, { profileId }),
      customer.as.mutation(api.unlocks.unlock, { profileId }),
      customer.as.mutation(api.unlocks.unlock, { profileId }),
    ]);
    const [c] = await creditsOf(t, customer.id);
    expect(c.usedCredits).toBe(1);
    expect((await t.run((ctx) => ctx.db.query("contactUnlocks").collect())).length).toBe(1);
  });

  test("blocks unlocking when credits run out", async () => {
    const t = setup();
    const plans = await seedPlans(t);
    const admin = await createUser(t, { email: "admin@test.local", role: "admin" });
    const customer = await createUser(t, { email: "c@test.local" });
    const ids = [];
    for (let i = 0; i < 4; i++) ids.push(await insertProfile(t, admin.id, { name: `P${i}` }));
    await subscribe(t, customer.as, plans.vip); // 3 credits
    for (let i = 0; i < 3; i++) await customer.as.mutation(api.unlocks.unlock, { profileId: ids[i] });
    expect(await errorCode(customer.as.mutation(api.unlocks.unlock, { profileId: ids[3] }))).toBe("NO_CREDITS");
    // Already-unlocked profiles remain accessible at zero credits.
    const again = await customer.as.mutation(api.unlocks.unlock, { profileId: ids[0] });
    expect(again.alreadyUnlocked).toBe(true);
    const [c] = await creditsOf(t, customer.id);
    expect(c.remainingCredits).toBe(0);
    expect(c.usedCredits).toBe(3);
  });

  test("unpublished profiles cannot be unlocked", async () => {
    const t = setup();
    const plans = await seedPlans(t);
    const admin = await createUser(t, { email: "admin@test.local", role: "admin" });
    const customer = await createUser(t, { email: "c@test.local" });
    await subscribe(t, customer.as, plans.vip);
    for (const status of ["draft", "hidden", "archived"] as const) {
      const profileId = await insertProfile(t, admin.id, { status });
      expect(await errorCode(customer.as.mutation(api.unlocks.unlock, { profileId }))).toBe("NOT_AVAILABLE");
    }
    const [c] = await creditsOf(t, customer.id);
    expect(c.usedCredits).toBe(0);
  });

  test("profiles without granted consent cannot be unlocked and no credit is used", async () => {
    const t = setup();
    const plans = await seedPlans(t);
    const admin = await createUser(t, { email: "admin@test.local", role: "admin" });
    const customer = await createUser(t, { email: "c@test.local" });
    await subscribe(t, customer.as, plans.vip);
    for (const consent of ["pending", "revoked", "not_requested"] as const) {
      const profileId = await insertProfile(t, admin.id, { consent });
      expect(await errorCode(customer.as.mutation(api.unlocks.unlock, { profileId }))).toBe("CONTACT_UNAVAILABLE");
    }
    const [c] = await creditsOf(t, customer.id);
    expect(c.usedCredits).toBe(0);
  });

  test("revoking consent hides previously unlocked contact details", async () => {
    const t = setup();
    const plans = await seedPlans(t);
    const admin = await createUser(t, { email: "admin@test.local", role: "admin" });
    const customer = await createUser(t, { email: "c@test.local" });
    const profileId = await insertProfile(t, admin.id);
    await subscribe(t, customer.as, plans.vip);
    await customer.as.mutation(api.unlocks.unlock, { profileId });
    await admin.as.mutation(api.adminProfiles.updateConsent, { id: profileId, consentStatus: "revoked", photoConsent: false });
    // Profile is auto-hidden and the contact is no longer served.
    expect(await customer.as.query(api.unlocks.statusForProfile, { profileId })).toBeNull();
    expect(await errorCode(customer.as.mutation(api.unlocks.unlock, { profileId }))).toBe("NOT_AVAILABLE");
  });

  test("expired subscriptions cannot unlock", async () => {
    const t = setup();
    const plans = await seedPlans(t);
    const admin = await createUser(t, { email: "admin@test.local", role: "admin" });
    const customer = await createUser(t, { email: "c@test.local" });
    const profileId = await insertProfile(t, admin.id);
    await subscribe(t, customer.as, plans.vip);
    await t.run(async (ctx) => {
      const sub = (await ctx.db.query("subscriptions").collect())[0];
      await ctx.db.patch(sub._id, { currentPeriodEnd: Date.now() - 1000 });
    });
    expect(await errorCode(customer.as.mutation(api.unlocks.unlock, { profileId }))).toBe("NO_SUBSCRIPTION");
    // The cron marks it expired.
    await t.mutation(internal.subscriptions.expireDue, {});
    const sub = await t.run(async (ctx) => (await ctx.db.query("subscriptions").collect())[0]);
    expect(sub.status).toBe("expired");
  });

  test("cancelled subscriptions cannot unlock", async () => {
    const t = setup();
    const plans = await seedPlans(t);
    const admin = await createUser(t, { email: "admin@test.local", role: "admin" });
    const customer = await createUser(t, { email: "c@test.local" });
    const profileId = await insertProfile(t, admin.id);
    await subscribe(t, customer.as, plans.vip);
    const mine = await customer.as.query(api.subscriptions.mine, {});
    await customer.as.mutation(api.subscriptions.cancelMine, { subscriptionId: mine.current!._id });
    expect(await errorCode(customer.as.mutation(api.unlocks.unlock, { profileId }))).toBe("NO_SUBSCRIPTION");
  });

  test("suspended customers cannot unlock", async () => {
    const t = setup();
    const plans = await seedPlans(t);
    const admin = await createUser(t, { email: "admin@test.local", role: "admin" });
    const customer = await createUser(t, { email: "c@test.local" });
    const profileId = await insertProfile(t, admin.id);
    await subscribe(t, customer.as, plans.vip);
    await admin.as.mutation(api.admin.setCustomerStatus, { userId: customer.id, status: "suspended", reason: "Abuse" });
    expect(await errorCode(customer.as.mutation(api.unlocks.unlock, { profileId }))).toBe("SUSPENDED");
  });

  test("admins see how many unlocks each profile received; repeats don't double count", async () => {
    const t = setup();
    const plans = await seedPlans(t);
    const admin = await createUser(t, { email: "admin@test.local", role: "admin" });
    const a = await insertProfile(t, admin.id, { name: "Profile A" });
    const b = await insertProfile(t, admin.id, { name: "Profile B" });
    const c1 = await createUser(t, { email: "c1@test.local" });
    const c2 = await createUser(t, { email: "c2@test.local" });
    await subscribe(t, c1.as, plans.vip);
    await subscribe(t, c2.as, plans.vip);
    await c1.as.mutation(api.unlocks.unlock, { profileId: a });
    await c1.as.mutation(api.unlocks.unlock, { profileId: a }); // repeat: free, not counted again
    await c2.as.mutation(api.unlocks.unlock, { profileId: a });
    await c2.as.mutation(api.unlocks.unlock, { profileId: b });

    const report = await admin.as.query(api.unlocks.adminByProfile, {});
    expect(report.total).toBe(3);
    expect(report.truncated).toBe(false);
    expect(report.profiles.map((p) => [p.profileName, p.unlocks, p.web])).toEqual([
      ["Profile A", 2, 2],
      ["Profile B", 1, 1],
    ]);

    const list = await admin.as.query(api.adminProfiles.list, {});
    expect(Object.fromEntries(list.map((p) => [p.displayName, p.unlockCount]))).toEqual({ "Profile A": 2, "Profile B": 1 });

    expect(await errorCode(c1.as.query(api.unlocks.adminByProfile, {}))).not.toBeNull();
  });
});

