import { describe, expect, test } from "vitest";
import { api } from "./_generated/api";
import { createUser, insertProfile, seedPlans, setup, subscribe, type T } from "./testHelpers.test-utils";

const firstPage = { paginationOpts: { numItems: 50, cursor: null } };

async function errorCode(p: Promise<unknown>) {
  try {
    await p;
    return null;
  } catch (e) {
    return (e as { data?: { code?: string } }).data?.code ?? String(e);
  }
}

/** One profile per tier, plus a legacy profile saved before tiers existed. */
async function seedTieredProfiles(t: T) {
  const admin = await createUser(t, { email: "admin@test.local", role: "admin" });
  return {
    admin,
    legacy: await insertProfile(t, admin.id, { name: "Legacy" }),
    vip: await insertProfile(t, admin.id, { name: "Vip", tier: "vip" }),
    vvip: await insertProfile(t, admin.id, { name: "Vvip", tier: "vvip" }),
    superVvip: await insertProfile(t, admin.id, { name: "Super", tier: "super-vvip" }),
  };
}

async function discoverIds(as: { query: T["query"] }) {
  return (await as.query(api.profiles.discover, firstPage)).page.map((p) => p._id).sort();
}

describe("profile tiers", () => {
  test("each plan sees its own tier; Super VVIP and staff see every tier", async () => {
    const t = setup();
    const plans = await seedPlans(t);
    const p = await seedTieredProfiles(t);
    const vip = await createUser(t, { email: "vip@test.local" });
    const vvip = await createUser(t, { email: "vvip@test.local" });
    const top = await createUser(t, { email: "top@test.local" });
    await subscribe(t, vip.as, plans.vip);
    await subscribe(t, vvip.as, plans.vvip);
    await subscribe(t, top.as, plans.superVvip);

    // Untiered (legacy) profiles count as VIP.
    expect(await discoverIds(vip.as)).toEqual([p.legacy, p.vip].sort());
    expect(await discoverIds(vvip.as)).toEqual([p.vvip]);
    const all = [p.legacy, p.vip, p.vvip, p.superVvip].sort();
    expect(await discoverIds(top.as)).toEqual(all);
    expect(await discoverIds(p.admin.as)).toEqual(all);

    expect(await vip.as.query(api.profiles.get, { id: p.vvip })).toBeNull();
    expect((await vvip.as.query(api.profiles.get, { id: p.vvip }))?.displayName).toBe("Vvip");
    expect(await vvip.as.query(api.profiles.get, { id: p.vip })).toBeNull();
    expect((await top.as.query(api.profiles.get, { id: p.superVvip }))?.displayName).toBe("Super");

    // Search and filter options respect the tier too.
    const search = await vvip.as.query(api.profiles.discover, { ...firstPage, search: "test" });
    expect(search.page.map((x) => x._id)).toEqual([p.vvip]);
    expect((await vip.as.query(api.users.viewer, {}))?.subscription?.allTiers).toBe(false);
    expect((await top.as.query(api.users.viewer, {}))?.subscription?.allTiers).toBe(true);
  });

  test("members can only unlock or favorite profiles their plan includes, plus the free samples", async () => {
    const t = setup();
    const plans = await seedPlans(t);
    const p = await seedTieredProfiles(t);
    const sample = await insertProfile(t, p.admin.id, { name: "Sample", tier: "vvip", featured: true });
    const vip = await createUser(t, { email: "vip@test.local" });
    await subscribe(t, vip.as, plans.vip);

    expect(await errorCode(vip.as.mutation(api.unlocks.unlock, { profileId: p.vvip }))).toBe("NOT_AVAILABLE");
    expect(await vip.as.query(api.unlocks.statusForProfile, { profileId: p.vvip })).toBeNull();
    await expect(vip.as.mutation(api.favorites.toggle, { profileId: p.vvip })).rejects.toThrow(/not available/);

    // A VVIP free sample is open to everyone, VIP members included.
    expect((await vip.as.query(api.profiles.get, { id: sample }))?.displayName).toBe("Sample");
    expect((await vip.as.mutation(api.unlocks.unlock, { profileId: sample })).alreadyUnlocked).toBe(false);
    expect((await vip.as.mutation(api.unlocks.unlock, { profileId: p.vip })).alreadyUnlocked).toBe(false);
    expect(await vip.as.mutation(api.favorites.toggle, { profileId: p.vip })).toBe(true);
  });

  test("a profile the member unlocked stays viewable after their plan lapses", async () => {
    const t = setup();
    const plans = await seedPlans(t);
    const p = await seedTieredProfiles(t);
    const vip = await createUser(t, { email: "vip@test.local" });
    await subscribe(t, vip.as, plans.vip);
    await vip.as.mutation(api.unlocks.unlock, { profileId: p.vip });

    await t.run(async (ctx) => {
      for (const s of await ctx.db.query("subscriptions").collect()) await ctx.db.patch(s._id, { currentPeriodEnd: Date.now() - 1000 });
    });
    expect((await vip.as.query(api.profiles.get, { id: p.vip }))?.displayName).toBe("Vip");
    expect(await vip.as.query(api.profiles.get, { id: p.legacy })).toBeNull(); // never unlocked
    // Without a plan, discovery falls back to the free samples (none here).
    expect(await discoverIds(vip.as)).toEqual([]);
  });

  test("admins set a valid tier, and at most 4 profiles can be free samples", async () => {
    const t = setup();
    await seedPlans(t);
    const admin = await createUser(t, { email: "admin@test.local", role: "admin" });
    const base = {
      displayName: "Liya", dateOfBirth: "1998-02-02", city: "Addis Ababa", bio: "Hello",
      interests: [], languages: [], datingIntentions: [], phone: "+251911223344",
      consentStatus: "granted" as const, consentSource: "Signed form", consentDate: "2026-01-10", photoConsent: true, photos: [],
    };
    await expect(admin.as.mutation(api.adminProfiles.create, { ...base, tier: "gold" })).rejects.toThrow(/valid tier/);
    const { id } = await admin.as.mutation(api.adminProfiles.create, { ...base, tier: "vvip" });
    expect((await admin.as.query(api.adminProfiles.get, { id }))?.profile.tier).toBe("vvip");
    const { displayName, dateOfBirth, city, bio } = base;
    await admin.as.mutation(api.adminProfiles.update, {
      id, displayName, dateOfBirth, city, bio, interests: [], languages: [], datingIntentions: [], tier: "super-vvip",
    });
    expect((await admin.as.query(api.adminProfiles.get, { id }))?.profile.tier).toBe("super-vvip");

    const ids = await Promise.all([1, 2, 3, 4, 5].map((i) => insertProfile(t, admin.id, { name: `P${i}` })));
    for (const pid of ids.slice(0, 4)) await admin.as.mutation(api.adminProfiles.setFeatured, { id: pid, featured: true });
    await expect(admin.as.mutation(api.adminProfiles.setFeatured, { id: ids[4], featured: true })).rejects.toThrow(/Only 4/);
    await admin.as.mutation(api.adminProfiles.setFeatured, { id: ids[0], featured: false });
    await admin.as.mutation(api.adminProfiles.setFeatured, { id: ids[4], featured: true });
    expect(await t.query(api.profiles.featured, {})).toHaveLength(4);
  });
});
