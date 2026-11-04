import { afterEach, describe, expect, test, vi } from "vitest";
import { api, internal } from "./_generated/api";
import { createUser, insertProfile, setup, subscribe } from "./testHelpers.test-utils";

afterEach(() => {
  vi.useRealTimers();
});

describe("migrations:backfillMembershipTiers", () => {
  test("fills tier fields on rows saved before tiers existed, and is safe to re-run", async () => {
    vi.useFakeTimers();
    const t = setup();
    // Legacy data: plans identified only by code, a profile with a plan-code tier.
    await t.run(async (ctx) => {
      const now = Date.now();
      const base = { currency: "ETB", billingInterval: "month" as const, isActive: true, isPopular: false, features: [], updatedAt: now };
      await ctx.db.insert("plans", { ...base, name: "VIP", code: "vip", price: 99, contactAllowance: 3, displayOrder: 1, perks: { advancedFilters: false, prioritySupport: false } });
      await ctx.db.insert("plans", { ...base, name: "Super VVIP", code: "super-vvip", price: 349, contactAllowance: 30, displayOrder: 3, perks: { advancedFilters: true, prioritySupport: true, allTiers: true } });
      await ctx.db.insert("paymentAccounts", { label: "Test Bank", accountName: "M", accountNumber: "1", isActive: true, displayOrder: 1, updatedAt: now });
    });
    const admin = await createUser(t, { email: "admin@test.local", role: "admin" });
    const member = await createUser(t, { email: "m@test.local" });
    const legacyProfile = await insertProfile(t, admin.id, { tier: "super-vvip" });
    const untiered = await insertProfile(t, admin.id);
    const superPlan = (await t.query(api.plans.listActive, {})).find((p) => p.code === "super-vvip")!;
    await subscribe(t, member.as, superPlan._id);
    await member.as.mutation(api.unlocks.unlock, { profileId: legacyProfile });
    // Strip the snapshots new code writes, to look like pre-migration rows.
    await t.run(async (ctx) => {
      for (const s of await ctx.db.query("subscriptions").collect()) await ctx.db.patch(s._id, { tier: undefined });
      for (const u of await ctx.db.query("contactUnlocks").collect()) await ctx.db.patch(u._id, { membershipTierAtUnlock: undefined });
      for (const p of await ctx.db.query("payments").collect()) await ctx.db.patch(p._id, { planSnapshot: { ...p.planSnapshot, tier: undefined } });
    });

    // Reads already work before the migration (legacy fallbacks)...
    expect((await member.as.query(api.profiles.get, { id: legacyProfile }))?.category).toBe("SUPER_VVIP");

    await t.mutation(internal.migrations.backfillMembershipTiers, {});
    await t.finishAllScheduledFunctions(vi.runAllTimers);

    const rows = await t.run(async (ctx) => ({
      plans: await ctx.db.query("plans").collect(),
      profiles: await ctx.db.query("profiles").collect(),
      subs: await ctx.db.query("subscriptions").collect(),
      unlocks: await ctx.db.query("contactUnlocks").collect(),
      payments: await ctx.db.query("payments").collect(),
    }));
    expect(rows.plans.map((p) => [p.code, p.tier])).toEqual([["vip", "VIP"], ["super-vvip", "SUPER_VVIP"]]);
    const byId = Object.fromEntries(rows.profiles.map((p) => [p._id, p]));
    expect(byId[legacyProfile].category).toBe("SUPER_VVIP");
    expect("tier" in byId[legacyProfile]).toBe(false); // legacy field cleared
    expect(byId[untiered]).toMatchObject({ category: "VIP" });
    expect(rows.subs.map((s) => s.tier)).toEqual(["SUPER_VVIP"]);
    expect(rows.unlocks.map((u) => u.membershipTierAtUnlock)).toEqual(["SUPER_VVIP"]);
    expect(rows.payments.map((p) => p.planSnapshot.tier)).toEqual(["SUPER_VVIP"]);

    // ...and keep working after it. Re-running changes nothing.
    expect((await member.as.query(api.profiles.get, { id: legacyProfile }))?.category).toBe("SUPER_VVIP");
    await t.mutation(internal.migrations.backfillMembershipTiers, {});
    await t.finishAllScheduledFunctions(vi.runAllTimers);
    expect((await t.run((ctx) => ctx.db.query("profiles").collect())).map((p) => p.category).sort()).toEqual(["SUPER_VVIP", "VIP"]);
  });
});
