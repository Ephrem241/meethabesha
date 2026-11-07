import { describe, expect, test } from "vitest";
import { api } from "./_generated/api";
import { addPhotoPair, createUser, decodeImageUrl, insertProfile, seedPlans, setup, subscribe } from "./testHelpers.test-utils";

describe("profiles.related", () => {
  test("only profiles the viewer may browse, never the profile itself, blurred previews only", async () => {
    const t = setup();
    const plans = await seedPlans(t);
    const admin = await createUser(t, { email: "admin@test.local", role: "admin" });
    const base = await insertProfile(t, admin.id, { name: "Base", category: "VIP", city: "Adama" });
    const sameCity = await insertProfile(t, admin.id, { name: "Same city", category: "VIP", city: "Adama" });
    const other = await insertProfile(t, admin.id, { name: "Other", category: "VIP", city: "Bahir Dar" });
    const premium = await insertProfile(t, admin.id, { name: "Premium", category: "SUPER_VVIP", city: "Adama" });
    await insertProfile(t, admin.id, { name: "Draft", category: "VIP", city: "Adama", status: "draft" });
    const { original, blurred } = await addPhotoPair(t, sameCity);

    const vip = await createUser(t, { email: "vip@test.local" });
    await subscribe(t, vip.as, plans.vip);
    const rows = await vip.as.query(api.profiles.related, { id: base });
    expect(rows.map((r) => r._id)).toEqual([sameCity, other]); // same city first; no premium, draft or self
    expect(rows.map((r) => r._id)).not.toContain(premium);
    const url = rows[0].photoUrls[0];
    expect(decodeImageUrl(url)).toMatchObject({ kind: "p", storageId: blurred });
    expect(decodeImageUrl(url).storageId).not.toBe(original);

    // Blocked profiles are left out.
    await t.run((ctx) => ctx.db.insert("blocks", { userId: vip.id, profileId: other, createdAt: Date.now() }));
    expect((await vip.as.query(api.profiles.related, { id: base })).map((r) => r._id)).toEqual([sameCity]);
  });

  test("empty when the viewer cannot see the base profile; visitors only get free samples", async () => {
    const t = setup();
    const plans = await seedPlans(t);
    const admin = await createUser(t, { email: "admin@test.local", role: "admin" });
    const premium = await insertProfile(t, admin.id, { category: "SUPER_VVIP" });
    const sample = await insertProfile(t, admin.id, { featured: true });
    const sample2 = await insertProfile(t, admin.id, { featured: true });
    await insertProfile(t, admin.id, { category: "VIP" });

    const vip = await createUser(t, { email: "vip@test.local" });
    await subscribe(t, vip.as, plans.vip);
    expect(await vip.as.query(api.profiles.related, { id: premium })).toEqual([]);
    expect(await vip.as.query(api.profiles.related, { id: "not-an-id" })).toEqual([]);

    const visitorRows = await t.query(api.profiles.related, { id: sample });
    expect(visitorRows.map((r) => r._id)).toEqual([sample2]);
    expect(await t.query(api.profiles.related, { id: premium })).toEqual([]);
  });
});
