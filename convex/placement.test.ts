import { describe, expect, test } from "vitest";
import { api, internal } from "./_generated/api";
import type { Id } from "./_generated/dataModel";
import { createUser, insertProfile, seedPlans, setup, subscribe, type As, type T } from "./testHelpers.test-utils";

const firstPage = { paginationOpts: { numItems: 50, cursor: null } };
const HOUR = 3600_000;

/** Pins are stamped with Date.now(); wait so consecutive pins get distinct times. */
const tick = () => new Promise((r) => setTimeout(r, 5));

async function discoverIds(as: As | T, extra: Record<string, unknown> = {}) {
  return (await as.query(api.profiles.discover, { ...firstPage, ...extra })).page.map((p) => p._id);
}

/** Three published profiles, A oldest and C newest, so the default order is [C, B, A]. */
async function seedThree(t: T, opts: { city?: string } = {}) {
  const admin = await createUser(t, { email: "admin@test.local", role: "admin" });
  const now = Date.now();
  const a = await insertProfile(t, admin.id, { name: "Alem", city: opts.city, publishedAt: now - 3 * HOUR });
  const b = await insertProfile(t, admin.id, { name: "Bethel", city: opts.city, publishedAt: now - 2 * HOUR });
  const c = await insertProfile(t, admin.id, { name: "Chaltu", city: opts.city, publishedAt: now - HOUR });
  return { admin, a, b, c };
}

const createInput = {
  displayName: "Liya", dateOfBirth: "1998-02-02", city: "Addis Ababa", bio: "Hello",
  interests: [], languages: [], datingIntentions: [], phone: "+251911223344",
  consentStatus: "granted" as const, consentSource: "Signed form", consentDate: "2026-01-10", photoConsent: true,
  ageVerified: true, ageVerificationMethod: "National ID", category: "VIP" as const, photos: [],
};

describe("discovery pins", () => {
  test("admins pin profiles to the top or bottom of Discover; unpinning restores newest first", async () => {
    const t = setup();
    const plans = await seedPlans(t);
    const { admin, a, b, c } = await seedThree(t);
    const member = await createUser(t, { email: "member@test.local" });
    await subscribe(t, member.as, plans.vip);

    expect(await discoverIds(member.as)).toEqual([c, b, a]);

    await admin.as.mutation(api.adminProfiles.setPlacement, { id: a, placement: "top" });
    await admin.as.mutation(api.adminProfiles.setPlacement, { id: c, placement: "bottom" });
    expect(await discoverIds(member.as)).toEqual([a, b, c]);
    expect(await discoverIds(admin.as)).toEqual([a, b, c]);

    // The latest top pin comes first; pinning an already-pinned profile again moves it back to #1.
    await tick();
    await admin.as.mutation(api.adminProfiles.setPlacement, { id: b, placement: "top" });
    expect(await discoverIds(member.as)).toEqual([b, a, c]);
    await tick();
    await admin.as.mutation(api.adminProfiles.setPlacement, { id: a, placement: "top" });
    expect(await discoverIds(member.as)).toEqual([a, b, c]);

    for (const id of [a, b, c]) await admin.as.mutation(api.adminProfiles.setPlacement, { id, placement: "none" });
    expect(await discoverIds(member.as)).toEqual([c, b, a]);
  });

  test("the city filter respects pins", async () => {
    const t = setup();
    const { admin, a, b, c } = await seedThree(t, { city: "Gondar" });
    await insertProfile(t, admin.id, { name: "Elsewhere", city: "Hawassa" });
    await admin.as.mutation(api.adminProfiles.setPlacement, { id: a, placement: "top" });
    await admin.as.mutation(api.adminProfiles.setPlacement, { id: c, placement: "bottom" });
    expect(await discoverIds(admin.as, { city: "Gondar" })).toEqual([a, b, c]);
  });

  test("a pin can be set when creating a profile", async () => {
    const t = setup();
    const { admin, a, b, c } = await seedThree(t);
    // Newer than the profile created below, but unpinned.
    const newer = await insertProfile(t, admin.id, { name: "Newer", publishedAt: Date.now() + HOUR });

    const { id, published } = await admin.as.mutation(api.adminProfiles.create, { ...createInput, placement: "top" });
    expect(published).toBe(true);
    expect(await discoverIds(admin.as)).toEqual([id, newer, c, b, a]);
    const detail = await admin.as.query(api.adminProfiles.get, { id });
    expect(detail?.profile.placement).toBe("top");
    expect(detail?.profile.pinnedAt).toBeGreaterThan(0);
    const created = (await admin.as.query(api.adminProfiles.history, { id })).find((h) => h.action === "profile.created");
    expect(created?.metadata).toMatchObject({ placement: "top" });

    const { id: last } = await admin.as.mutation(api.adminProfiles.create, { ...createInput, displayName: "Mahi", placement: "bottom" });
    const order = await discoverIds(admin.as);
    expect(order[order.length - 1]).toBe(last);

    // Without a placement, a new profile is unpinned.
    const { id: plain } = await admin.as.mutation(api.adminProfiles.create, { ...createInput, displayName: "Saba" });
    expect((await t.run((ctx) => ctx.db.get(plain)))?.listRank).toBe(0);
    expect((await admin.as.query(api.adminProfiles.list, {})).find((r) => r._id === plain)?.placement).toBe("none");
  });

  test("a pin survives unpublishing, and a draft pinned to the top goes live at the top", async () => {
    const t = setup();
    const { admin, a, b, c } = await seedThree(t);
    const draft = await insertProfile(t, admin.id, { name: "Draft", status: "draft" });
    await admin.as.mutation(api.adminProfiles.setPlacement, { id: draft, placement: "top" });
    expect(await discoverIds(admin.as)).toEqual([c, b, a]);
    await admin.as.mutation(api.adminProfiles.setPublication, { id: draft, status: "published" });
    expect(await discoverIds(admin.as)).toEqual([draft, c, b, a]);

    await admin.as.mutation(api.adminProfiles.setPublication, { id: draft, status: "hidden" });
    expect((await admin.as.query(api.adminProfiles.get, { id: draft }))?.profile.placement).toBe("top");
    await admin.as.mutation(api.adminProfiles.setPublication, { id: draft, status: "published" });
    expect((await discoverIds(admin.as))[0]).toBe(draft);
  });

  test("editing a profile keeps its pin unless the pin itself changes", async () => {
    const t = setup();
    const { admin, a } = await seedThree(t);
    await admin.as.mutation(api.adminProfiles.setPlacement, { id: a, placement: "top" });
    const rank = async () => (await t.run((ctx) => ctx.db.get(a)))!.listRank;
    const pinnedRank = await rank();
    const edit = { id: a, displayName: "Alem", dateOfBirth: "1995-05-05", city: "Addis Ababa", bio: "New bio", interests: [], languages: [], datingIntentions: [], category: "VIP" as const };

    await tick();
    await admin.as.mutation(api.adminProfiles.update, { ...edit, placement: "top" });
    expect(await rank()).toBe(pinnedRank);
    await admin.as.mutation(api.adminProfiles.update, edit); // placement omitted
    expect(await rank()).toBe(pinnedRank);

    await admin.as.mutation(api.adminProfiles.update, { ...edit, placement: "bottom" });
    expect(await rank()).toBeLessThan(0);
    const updated = (await admin.as.query(api.adminProfiles.history, { id: a })).find((h) => h.action === "profile.updated");
    expect(updated?.metadata).toMatchObject({ placementFrom: "top", placementTo: "bottom" });
  });

  test("pin changes are audit-logged", async () => {
    const t = setup();
    const { admin, b } = await seedThree(t);
    await admin.as.mutation(api.adminProfiles.setPlacement, { id: b, placement: "bottom" });
    const [entry] = await admin.as.query(api.adminProfiles.history, { id: b });
    expect(entry.action).toBe("profile.placement_changed");
    expect(entry.metadata).toEqual({ from: "none", to: "bottom" });
  });

  test("a sample pinned to the top is shown first on the homepage", async () => {
    const t = setup();
    const admin = await createUser(t, { email: "admin@test.local", role: "admin" });
    const now = Date.now();
    const [s1, s2, s3] = await Promise.all(
      [3, 2, 1].map((h) => insertProfile(t, admin.id, { name: `S${h}`, featured: true, publishedAt: now - h * HOUR })),
    );
    const sampleIds = async () => (await t.query(api.profiles.featured, {})).map((p) => p._id);
    expect(await sampleIds()).toEqual([s3, s2, s1]);
    await admin.as.mutation(api.adminProfiles.setPlacement, { id: s1, placement: "top" });
    await admin.as.mutation(api.adminProfiles.setPlacement, { id: s3, placement: "bottom" });
    expect(await sampleIds()).toEqual([s1, s2, s3]);
  });

  test("personalized lists keep relevance, with pins breaking ties", async () => {
    const t = setup();
    const plans = await seedPlans(t);
    const admin = await createUser(t, { email: "admin@test.local", role: "admin" });
    const publishedAt = Date.now() - HOUR; // identical profiles score the same
    const [x, y, z] = await Promise.all(["X", "Y", "Z"].map((name) => insertProfile(t, admin.id, { name, publishedAt })));
    const member = await createUser(t, { email: "member@test.local" });
    await subscribe(t, member.as, plans.vip);
    await admin.as.mutation(api.adminProfiles.setPlacement, { id: z, placement: "top" });
    await admin.as.mutation(api.adminProfiles.setPlacement, { id: x, placement: "bottom" });
    const ids = (await member.as.query(api.profiles.recommended, {})).items.map((i) => i.profile._id);
    expect(ids).toEqual([z, y, x]);
  });

  test("the backfill marks rows saved before pins as unpinned", async () => {
    const t = setup();
    const { admin, a, b, c } = await seedThree(t);
    const now = Date.now();
    // Newest of all, but saved before pins existed: listRank unset sorts after every pinned or unpinned row.
    const legacy = await insertProfile(t, admin.id, { name: "Legacy", listRank: null, publishedAt: now });
    await admin.as.mutation(api.adminProfiles.setPlacement, { id: a, placement: "bottom" });
    expect(await discoverIds(admin.as)).toEqual([c, b, a, legacy]);

    expect(await t.mutation(internal.migrations.backfillListRank, {})).toMatch(/^Done: updated 1 /); // one page: nothing scheduled
    expect((await t.run((ctx) => ctx.db.get(legacy)))?.listRank).toBe(0);
    expect((await t.run((ctx) => ctx.db.get(a)))!.listRank!).toBeLessThan(0); // existing pins untouched
    expect(await discoverIds(admin.as)).toEqual([legacy, c, b, a]);
  });

  test("setPlacement rejects unknown profiles", async () => {
    const t = setup();
    const { admin, a } = await seedThree(t);
    await t.run((ctx) => ctx.db.delete(a));
    await expect(admin.as.mutation(api.adminProfiles.setPlacement, { id: a as Id<"profiles">, placement: "top" })).rejects.toThrow(/not found/);
  });
});
