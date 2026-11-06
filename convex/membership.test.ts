import { describe, expect, test } from "vitest";
import { api } from "./_generated/api";
import type { Id } from "./_generated/dataModel";
import { MEMBERSHIP_TIERS, type MembershipTier } from "./lib/tiers";
import {
  addPhotoPair,
  createUser,
  errorCode,
  expireSubscriptions,
  insertProfile,
  seedPlans,
  setup,
  storageIdsOf,
  subscribe,
  type As,
  type T,
} from "./testHelpers.test-utils";

/**
 * End-to-end membership rules, exercised through the public Convex API exactly
 * as the app calls it. Every viewer is checked against every category.
 */

const firstPage = { paginationOpts: { numItems: 100, cursor: null } };
const ALLOWANCE: Record<MembershipTier, number> = { VIP: 3, VVIP: 10, SUPER_VVIP: 30 };

/** The business rule, written out independently of the code under test. */
const EXPECTED: Record<MembershipTier, MembershipTier[]> = {
  VIP: ["VIP"],
  VVIP: ["VIP", "VVIP"],
  SUPER_VVIP: ["VIP", "VVIP", "SUPER_VVIP"],
};
type Plans = Awaited<ReturnType<typeof seedPlans>>;
const planFor = (plans: Plans, tier: MembershipTier) => (tier === "VIP" ? plans.vip : tier === "VVIP" ? plans.vvip : plans.superVvip);

async function remaining(as: As) {
  return (await as.query(api.subscriptions.mine, {})).current?.remainingCredits ?? null;
}

async function unlockRows(t: T, userId: Id<"users">) {
  return await t.run((ctx) => ctx.db.query("contactUnlocks").withIndex("by_user", (q) => q.eq("userId", userId)).collect());
}

describe("membership × category access matrix", () => {
  type Viewer = { label: string; as: As | null; tier: MembershipTier | null; staff?: boolean; expired?: boolean };

  test("every viewer sees exactly the categories their membership covers, across every API", async () => {
    const t = setup();
    const plans = await seedPlans(t);
    const admin = await createUser(t, { email: "admin@test.local", role: "admin" });
    const profiles = {} as Record<MembershipTier, Id<"profiles">>;
    const photos = {} as Record<MembershipTier, { original: Id<"_storage">; blurred: Id<"_storage"> }>;
    for (const c of MEMBERSHIP_TIERS) {
      profiles[c] = await insertProfile(t, admin.id, { name: `Cat ${c}`, category: c });
      photos[c] = await addPhotoPair(t, profiles[c]);
    }

    const viewers: Viewer[] = [{ label: "anonymous", as: null, tier: null }];
    for (const tier of MEMBERSHIP_TIERS) {
      const u = await createUser(t, { email: `${tier.toLowerCase()}@test.local` });
      await subscribe(t, u.as, planFor(plans, tier));
      viewers.push({ label: tier, as: u.as, tier });
    }
    const lapsed = await createUser(t, { email: "lapsed@test.local" });
    await subscribe(t, lapsed.as, plans.superVvip);
    await expireSubscriptions(t, lapsed.id);
    viewers.push({ label: "expired SUPER_VVIP", as: lapsed.as, tier: null, expired: true });
    viewers.push({ label: "admin (staff)", as: admin.as, tier: null, staff: true });

    for (const viewer of viewers) {
      const as = viewer.as ?? t;
      const discovered = new Set((await as.query(api.profiles.discover, firstPage)).page.map((p) => p._id));

      for (const category of MEMBERSHIP_TIERS) {
        const id = profiles[category];
        const allowed = !!viewer.staff || (viewer.tier !== null && EXPECTED[viewer.tier].includes(category));
        const where = `${viewer.label} → ${category}`;

        const profile = await as.query(api.profiles.get, { id });
        expect(!!profile, `get: ${where}`).toBe(allowed);
        expect(discovered.has(id), `discover: ${where}`).toBe(allowed);
        expect(!!(await as.query(api.unlocks.statusForProfile, { profileId: id })), `status: ${where}`).toBe(allowed);
        // Membership controls which profiles are visible, never the photos: always the blurred derivative.
        if (profile) expect(storageIdsOf(profile.photoUrls), `photos: ${where}`).toEqual([photos[category].blurred]);

        const code = await errorCode(as.mutation(api.unlocks.unlock, { profileId: id }));
        const expectedCode = !viewer.as
          ? "UNAUTHENTICATED"
          : viewer.staff || viewer.expired
            ? "NO_SUBSCRIPTION" // staff browse everything but unlocking needs a paid membership
            : allowed
              ? null
              : "TIER_REQUIRED";
        expect(code, `unlock: ${where}`).toBe(expectedCode);
      }
    }
  });
});

describe("contact allowances", () => {
  for (const tier of MEMBERSHIP_TIERS) {
    test(`${tier} unlocks at most ${ALLOWANCE[tier]} unique profiles; repeats are free`, async () => {
      const t = setup();
      const plans = await seedPlans(t);
      const admin = await createUser(t, { email: "admin@test.local", role: "admin" });
      const member = await createUser(t, { email: "m@test.local" });
      await subscribe(t, member.as, planFor(plans, tier));
      const n = ALLOWANCE[tier];
      // VIP-category profiles are covered by every membership.
      const ids = [];
      for (let i = 0; i <= n; i++) ids.push(await insertProfile(t, admin.id, { name: `P${i}`, category: "VIP" }));

      for (let i = 0; i < n; i++) {
        const r = await member.as.mutation(api.unlocks.unlock, { profileId: ids[i] });
        expect(r.alreadyUnlocked).toBe(false);
        expect(r.remainingCredits).toBe(n - i - 1);
      }
      expect(await errorCode(member.as.mutation(api.unlocks.unlock, { profileId: ids[n] }))).toBe("NO_CREDITS");
      // Duplicate clicks on an unlocked profile never consume credits, even at zero balance.
      for (let k = 0; k < 3; k++) {
        const again = await member.as.mutation(api.unlocks.unlock, { profileId: ids[0] });
        expect(again.alreadyUnlocked).toBe(true);
        expect(again.contact.phone).toBe("+251911000111");
      }
      expect(await remaining(member.as)).toBe(0);
      expect(await unlockRows(t, member.id)).toHaveLength(n);
    });
  }
});

describe("concurrent unlock requests", () => {
  test("racing requests for the same profile consume exactly one credit", async () => {
    const t = setup();
    const plans = await seedPlans(t);
    const admin = await createUser(t, { email: "admin@test.local", role: "admin" });
    const member = await createUser(t, { email: "m@test.local" });
    await subscribe(t, member.as, plans.vvip);
    const profileId = await insertProfile(t, admin.id, { category: "VVIP" });
    const results = await Promise.all(Array.from({ length: 8 }, () => member.as.mutation(api.unlocks.unlock, { profileId })));
    expect(results.filter((r) => !r.alreadyUnlocked)).toHaveLength(1);
    expect(await remaining(member.as)).toBe(9);
    expect(await unlockRows(t, member.id)).toHaveLength(1);
  });

  test("racing requests for different profiles never overspend the allowance", async () => {
    const t = setup();
    const plans = await seedPlans(t);
    const admin = await createUser(t, { email: "admin@test.local", role: "admin" });
    const member = await createUser(t, { email: "m@test.local" });
    await subscribe(t, member.as, plans.vip);
    const ids = await Promise.all([1, 2, 3, 4, 5, 6].map((i) => insertProfile(t, admin.id, { name: `R${i}`, category: "VIP" })));
    const codes = await Promise.all(ids.map((profileId) => errorCode(member.as.mutation(api.unlocks.unlock, { profileId }))));
    expect(codes.filter((c) => c === null)).toHaveLength(3);
    expect(codes.filter((c) => c === "NO_CREDITS")).toHaveLength(3);
    expect(await remaining(member.as)).toBe(0);
    expect(await unlockRows(t, member.id)).toHaveLength(3);
    const credits = await t.run((ctx) => ctx.db.query("contactCredits").collect());
    expect(credits.map((c) => [c.usedCredits, c.remainingCredits])).toEqual([[3, 0]]);
  });
});

describe("unlock history across expiry, downgrade and renewal", () => {
  test("unlocks record the member's tier and the profile's category", async () => {
    const t = setup();
    const plans = await seedPlans(t);
    const admin = await createUser(t, { email: "admin@test.local", role: "admin" });
    const member = await createUser(t, { email: "m@test.local" });
    await subscribe(t, member.as, plans.superVvip);
    const profileId = await insertProfile(t, admin.id, { category: "VVIP" });
    await member.as.mutation(api.unlocks.unlock, { profileId });
    const [row] = await unlockRows(t, member.id);
    const sub = (await member.as.query(api.subscriptions.mine, {})).current!;
    expect(row).toMatchObject({ userId: member.id, profileId, subscriptionId: sub._id, membershipTierAtUnlock: "SUPER_VVIP", categoryAtUnlock: "VVIP" });
    expect(typeof row.unlockedAt).toBe("number");
    const [adminRow] = await admin.as.query(api.unlocks.adminList, {});
    expect(adminRow).toMatchObject({ membershipTierAtUnlock: "SUPER_VVIP", categoryAtUnlock: "VVIP", customerEmail: "m@test.local" });
  });

  test("a downgrade hides contacts above the new tier; upgrading again restores them without a credit", async () => {
    const t = setup();
    const plans = await seedPlans(t);
    const admin = await createUser(t, { email: "admin@test.local", role: "admin" });
    const member = await createUser(t, { email: "m@test.local" });
    const top = await insertProfile(t, admin.id, { name: "Top", category: "SUPER_VVIP" });
    const base = await insertProfile(t, admin.id, { name: "Base", category: "VIP" });
    await subscribe(t, member.as, plans.superVvip);
    await member.as.mutation(api.unlocks.unlock, { profileId: top });
    await member.as.mutation(api.unlocks.unlock, { profileId: base });

    await subscribe(t, member.as, plans.vip); // downgrade
    expect(await member.as.query(api.profiles.get, { id: top })).toBeNull();
    expect(await member.as.query(api.unlocks.statusForProfile, { profileId: top })).toBeNull();
    expect(await errorCode(member.as.mutation(api.unlocks.unlock, { profileId: top }))).toBe("TIER_REQUIRED");
    const history = await member.as.query(api.unlocks.myUnlocks, {});
    const byId = Object.fromEntries(history.map((h) => [h.profileId, h]));
    expect(byId[top].contact).toBeNull();
    expect(byId[top].locked).toBe("tier");
    expect(byId[base].contact?.phone).toBe("+251911000111"); // still covered by VIP
    expect((await member.as.mutation(api.unlocks.unlock, { profileId: base })).alreadyUnlocked).toBe(true);
    expect(await remaining(member.as)).toBe(3);

    await subscribe(t, member.as, plans.superVvip); // upgrade back
    const again = await member.as.mutation(api.unlocks.unlock, { profileId: top });
    expect(again.alreadyUnlocked).toBe(true);
    expect(await remaining(member.as)).toBe(30);
    const status = await member.as.query(api.unlocks.statusForProfile, { profileId: top });
    expect(status?.signedIn && status.contact?.phone).toBe("+251911000111");
  });

  test("an expired member re-subscribing gets earlier contacts back for free", async () => {
    const t = setup();
    const plans = await seedPlans(t);
    const admin = await createUser(t, { email: "admin@test.local", role: "admin" });
    const member = await createUser(t, { email: "m@test.local" });
    const profileId = await insertProfile(t, admin.id, { category: "VIP" });
    await subscribe(t, member.as, plans.vip);
    await member.as.mutation(api.unlocks.unlock, { profileId });
    await expireSubscriptions(t, member.id);
    expect(await errorCode(member.as.mutation(api.unlocks.unlock, { profileId }))).toBe("NO_SUBSCRIPTION");
    expect((await member.as.query(api.unlocks.myUnlocks, {}))[0].contact).toBeNull();

    await subscribe(t, member.as, plans.vip);
    expect((await member.as.mutation(api.unlocks.unlock, { profileId })).alreadyUnlocked).toBe(true);
    expect(await remaining(member.as)).toBe(3);
    expect((await member.as.query(api.unlocks.myUnlocks, {}))[0].contact?.phone).toBe("+251911000111");
  });
});

describe("admin subscription management", () => {
  test("admins can extend an active membership; customers cannot", async () => {
    const t = setup();
    const plans = await seedPlans(t);
    const admin = await createUser(t, { email: "admin@test.local", role: "admin" });
    const member = await createUser(t, { email: "m@test.local" });
    await subscribe(t, member.as, plans.vip);
    const before = (await member.as.query(api.subscriptions.mine, {})).current!;
    await expect(member.as.mutation(api.subscriptions.adminExtend, { subscriptionId: before._id, days: 7, reason: "self" })).rejects.toThrow(/permission/);
    await expect(admin.as.mutation(api.subscriptions.adminExtend, { subscriptionId: before._id, days: 0, reason: "x" })).rejects.toThrow(/1–90/);
    await admin.as.mutation(api.subscriptions.adminExtend, { subscriptionId: before._id, days: 7, reason: "Payment delay" });
    const after = (await member.as.query(api.subscriptions.mine, {})).current!;
    expect(after.currentPeriodEnd - before.currentPeriodEnd).toBe(7 * 24 * 60 * 60 * 1000);
    const [row] = await admin.as.query(api.subscriptions.adminList, {});
    expect(row.tier).toBe("VIP");
  });
});
