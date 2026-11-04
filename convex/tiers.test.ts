import { describe, expect, test } from "vitest";
import { api } from "./_generated/api";
import { createUser, errorCode, expireSubscriptions, insertProfile, seedPlans, setup, subscribe, type T } from "./testHelpers.test-utils";

const firstPage = { paginationOpts: { numItems: 50, cursor: null } };

/** One profile per category, plus legacy rows saved before categories existed. */
async function seedProfiles(t: T) {
  const admin = await createUser(t, { email: "admin@test.local", role: "admin" });
  return {
    admin,
    untiered: await insertProfile(t, admin.id, { name: "Untiered" }), // counts as VIP
    legacyVvip: await insertProfile(t, admin.id, { name: "LegacyVvip", tier: "vvip" }),
    vip: await insertProfile(t, admin.id, { name: "Vip", category: "VIP" }),
    vvip: await insertProfile(t, admin.id, { name: "Vvip", category: "VVIP" }),
    superVvip: await insertProfile(t, admin.id, { name: "Super", category: "SUPER_VVIP" }),
  };
}

async function discoverIds(as: { query: T["query"] }, extra: Record<string, unknown> = {}) {
  return (await as.query(api.profiles.discover, { ...firstPage, ...extra })).page.map((p) => p._id).sort();
}

describe("cumulative profile categories", () => {
  test("each membership sees its own category and every lower one; staff see all", async () => {
    const t = setup();
    const plans = await seedPlans(t);
    const p = await seedProfiles(t);
    const vip = await createUser(t, { email: "vip@test.local" });
    const vvip = await createUser(t, { email: "vvip@test.local" });
    const top = await createUser(t, { email: "top@test.local" });
    await subscribe(t, vip.as, plans.vip);
    await subscribe(t, vvip.as, plans.vvip);
    await subscribe(t, top.as, plans.superVvip);

    const vipSet = [p.untiered, p.vip].sort();
    const vvipSet = [p.untiered, p.vip, p.legacyVvip, p.vvip].sort();
    const all = [...vvipSet, p.superVvip].sort();
    expect(await discoverIds(vip.as)).toEqual(vipSet);
    expect(await discoverIds(vvip.as)).toEqual(vvipSet);
    expect(await discoverIds(top.as)).toEqual(all);
    expect(await discoverIds(p.admin.as)).toEqual(all);

    // Search applies the same rule.
    expect(await discoverIds(vvip.as, { search: "test" })).toEqual(vvipSet);
    expect(await discoverIds(vip.as, { search: "test" })).toEqual(vipSet);

    expect(await vip.as.query(api.profiles.get, { id: p.vvip })).toBeNull();
    expect((await vvip.as.query(api.profiles.get, { id: p.vip }))?.category).toBe("VIP");
    expect(await vvip.as.query(api.profiles.get, { id: p.superVvip })).toBeNull();
    expect((await top.as.query(api.profiles.get, { id: p.superVvip }))?.category).toBe("SUPER_VVIP");
    expect((await vvip.as.query(api.profiles.get, { id: p.legacyVvip }))?.category).toBe("VVIP");

    expect((await vip.as.query(api.users.viewer, {}))?.subscription?.accessibleCategories).toEqual(["VIP"]);
    expect((await vvip.as.query(api.users.viewer, {}))?.subscription?.accessibleCategories).toEqual(["VIP", "VVIP"]);
    expect((await top.as.query(api.users.viewer, {}))?.subscription?.tier).toBe("SUPER_VVIP");
  });

  test("samples are viewable by everyone, but only unlockable within the member's tier", async () => {
    const t = setup();
    const plans = await seedPlans(t);
    const p = await seedProfiles(t);
    const sample = await insertProfile(t, p.admin.id, { name: "Sample", category: "SUPER_VVIP", featured: true });
    const vip = await createUser(t, { email: "vip@test.local" });
    await subscribe(t, vip.as, plans.vip);

    expect(await errorCode(vip.as.mutation(api.unlocks.unlock, { profileId: p.vvip }))).toBe("TIER_REQUIRED");
    expect(await vip.as.query(api.unlocks.statusForProfile, { profileId: p.vvip })).toBeNull();
    await expect(vip.as.mutation(api.favorites.toggle, { profileId: p.vvip })).rejects.toThrow(/not available/);

    // The Super VVIP sample is visible to the VIP member (blurred), but not unlockable.
    expect((await vip.as.query(api.profiles.get, { id: sample }))?.displayName).toBe("Sample");
    const status = await vip.as.query(api.unlocks.statusForProfile, { profileId: sample });
    expect(status?.signedIn && status.covered).toBe(false);
    expect(status?.signedIn && status.requiredTier).toBe("SUPER_VVIP");
    expect(await errorCode(vip.as.mutation(api.unlocks.unlock, { profileId: sample }))).toBe("TIER_REQUIRED");
    // No credit was spent by the refused attempts.
    expect((await vip.as.query(api.subscriptions.mine, {})).current?.remainingCredits).toBe(3);

    expect((await vip.as.mutation(api.unlocks.unlock, { profileId: p.vip })).alreadyUnlocked).toBe(false);
    expect(await vip.as.mutation(api.favorites.toggle, { profileId: p.vip })).toBe(true);
  });

  test("an expired membership loses premium access, including previously unlocked profiles", async () => {
    const t = setup();
    const plans = await seedPlans(t);
    const p = await seedProfiles(t);
    const vip = await createUser(t, { email: "vip@test.local" });
    await subscribe(t, vip.as, plans.vip);
    await vip.as.mutation(api.unlocks.unlock, { profileId: p.vip });

    await expireSubscriptions(t, vip.id);
    expect(await vip.as.query(api.profiles.get, { id: p.vip })).toBeNull();
    expect(await errorCode(vip.as.mutation(api.unlocks.unlock, { profileId: p.vip }))).toBe("NO_SUBSCRIPTION");
    // Without a plan, discovery falls back to the free samples (none here).
    expect(await discoverIds(vip.as)).toEqual([]);
    // The unlock stays in their history, without the contact.
    const [row] = await vip.as.query(api.unlocks.myUnlocks, {});
    expect(row.profileId).toBe(p.vip);
    expect(row.contact).toBeNull();
    expect(row.locked).toBe("expired");
  });

  test("admins assign one of the three categories, and at most 4 profiles can be free samples", async () => {
    const t = setup();
    await seedPlans(t);
    const admin = await createUser(t, { email: "admin@test.local", role: "admin" });
    const base = {
      displayName: "Liya", dateOfBirth: "1998-02-02", city: "Addis Ababa", bio: "Hello",
      interests: [], languages: [], datingIntentions: [], phone: "+251911223344",
      consentStatus: "granted" as const, consentSource: "Signed form", consentDate: "2026-01-10", photoConsent: true,
      ageVerified: true, photos: [],
    };
    await expect(
      admin.as.mutation(api.adminProfiles.create, { ...base, category: "GOLD" as unknown as "VIP" }),
    ).rejects.toThrow();
    const { id } = await admin.as.mutation(api.adminProfiles.create, { ...base, category: "VVIP" });
    expect((await admin.as.query(api.adminProfiles.get, { id }))?.profile.category).toBe("VVIP");
    const { displayName, dateOfBirth, city, bio } = base;
    await admin.as.mutation(api.adminProfiles.update, {
      id, displayName, dateOfBirth, city, bio, interests: [], languages: [], datingIntentions: [], category: "SUPER_VVIP",
    });
    expect((await admin.as.query(api.adminProfiles.get, { id }))?.profile.category).toBe("SUPER_VVIP");

    const ids = await Promise.all([1, 2, 3, 4, 5].map((i) => insertProfile(t, admin.id, { name: `P${i}` })));
    for (const pid of ids.slice(0, 4)) await admin.as.mutation(api.adminProfiles.setFeatured, { id: pid, featured: true });
    await expect(admin.as.mutation(api.adminProfiles.setFeatured, { id: ids[4], featured: true })).rejects.toThrow(/Only 4/);
    await admin.as.mutation(api.adminProfiles.setFeatured, { id: ids[0], featured: false });
    await admin.as.mutation(api.adminProfiles.setFeatured, { id: ids[4], featured: true });
    expect(await t.query(api.profiles.featured, {})).toHaveLength(4);
  });

  test("hiding a sample clears it, so re-publishing can never exceed the 4-sample cap", async () => {
    const t = setup();
    const admin = await createUser(t, { email: "admin@test.local", role: "admin" });
    const ids = await Promise.all([1, 2, 3, 4].map((i) => insertProfile(t, admin.id, { name: `S${i}` })));
    for (const pid of ids) await admin.as.mutation(api.adminProfiles.setFeatured, { id: pid, featured: true });
    // Consent withdrawal auto-hides the sample...
    await admin.as.mutation(api.adminProfiles.updateConsent, { id: ids[0], consentStatus: "revoked", photoConsent: false });
    const hidden = await t.run((ctx) => ctx.db.get(ids[0]));
    expect(hidden?.publicationStatus).toBe("hidden");
    expect(hidden?.featured).toBe(false);
    // ...so a replacement sample fits, and re-publishing the old one doesn't make five.
    const replacement = await insertProfile(t, admin.id, { name: "S5" });
    await admin.as.mutation(api.adminProfiles.setFeatured, { id: replacement, featured: true });
    await admin.as.mutation(api.adminProfiles.updateConsent, {
      id: ids[0], consentStatus: "granted", consentSource: "New form", consentDate: "2026-02-01", photoConsent: true,
    });
    await admin.as.mutation(api.adminProfiles.setPublication, { id: ids[0], status: "published" });
    const featuredCount = (await t.run((ctx) => ctx.db.query("profiles").collect())).filter((p) => p.featured).length;
    expect(featuredCount).toBe(4);
  });
});
