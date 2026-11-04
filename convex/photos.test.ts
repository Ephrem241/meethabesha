import { describe, expect, test } from "vitest";
import { api, internal } from "./_generated/api";
import type { Id } from "./_generated/dataModel";
import { createUser, insertProfile, seedPlans, setup, storeTestImage, subscribe, type T } from "./testHelpers.test-utils";

async function urlOf(t: T, id: Id<"_storage">) {
  return await t.run((ctx) => ctx.storage.getUrl(id));
}
async function exists(t: T, id: Id<"_storage">) {
  return (await t.run((ctx) => ctx.db.system.get(id))) !== null;
}
async function setPhotos(t: T, profileId: Id<"profiles">, photos: { storageId: Id<"_storage">; blurredStorageId?: Id<"_storage"> }[]) {
  await t.run((ctx) => ctx.db.patch(profileId, { photos }));
}

describe("face-blurred profile photos", () => {
  test("customers only receive blurred copies; unblurred photos are left out", async () => {
    const t = setup();
    const admin = await createUser(t, { email: "admin@test.local", role: "admin" });
    const profileId = await insertProfile(t, admin.id, { featured: true });
    const [orig1, blur1, orig2] = [await storeTestImage(t), await storeTestImage(t), await storeTestImage(t)];
    await setPhotos(t, profileId, [{ storageId: orig1, blurredStorageId: blur1 }, { storageId: orig2 }]);

    const pub = await t.query(api.profiles.get, { id: profileId });
    expect(pub?.photoUrls).toEqual([await urlOf(t, blur1)]);
    expect(pub?.photoUrls).not.toContain(await urlOf(t, orig1));
    expect(pub?.photoUrls).not.toContain(await urlOf(t, orig2));

    // Staff still see the originals.
    const staffView = await admin.as.query(api.adminProfiles.get, { id: profileId });
    expect(staffView?.photos.map((p) => p.url)).toEqual([await urlOf(t, orig1), await urlOf(t, orig2)]);
    expect(staffView?.photos.map((p) => p.blurredUrl)).toEqual([await urlOf(t, blur1), null]);
  });

  test("unlocked-profile list shows the blurred main photo", async () => {
    const t = setup();
    const plans = await seedPlans(t);
    const admin = await createUser(t, { email: "admin@test.local", role: "admin" });
    const customer = await createUser(t, { email: "c@test.local" });
    const profileId = await insertProfile(t, admin.id);
    const [orig, blur] = [await storeTestImage(t), await storeTestImage(t)];
    await setPhotos(t, profileId, [{ storageId: orig, blurredStorageId: blur }]);
    await subscribe(t, customer.as, plans.vip);
    await customer.as.mutation(api.unlocks.unlock, { profileId });
    const [row] = await customer.as.query(api.unlocks.myUnlocks, {});
    expect(row.photoUrl).toBe(await urlOf(t, blur));
  });

  test("addPhotos stores pairs; setBlurredPhoto blurs or replaces and needs profiles.write", async () => {
    const t = setup();
    const admin = await createUser(t, { email: "admin@test.local", role: "admin" });
    const moderator = await createUser(t, { email: "mod@test.local", role: "moderator" });
    const profileId = await insertProfile(t, admin.id, { featured: true });
    const [orig1, blur1, orig2] = [await storeTestImage(t), await storeTestImage(t), await storeTestImage(t)];
    await admin.as.mutation(api.adminProfiles.addPhotos, { id: profileId, photos: [{ storageId: orig1, blurredStorageId: blur1 }, { storageId: orig2 }] });

    expect((await admin.as.query(api.adminProfiles.photosNeedingBlur, {})).map((p) => p.storageId)).toEqual([orig2]);
    await expect(moderator.as.query(api.adminProfiles.photosNeedingBlur, {})).rejects.toThrow();

    const blur2 = await storeTestImage(t);
    await expect(moderator.as.mutation(api.adminProfiles.setBlurredPhoto, { id: profileId, storageId: orig2, blurredStorageId: blur2 })).rejects.toThrow();
    await admin.as.mutation(api.adminProfiles.setBlurredPhoto, { id: profileId, storageId: orig2, blurredStorageId: blur2 });
    expect(await admin.as.query(api.adminProfiles.photosNeedingBlur, {})).toEqual([]);

    // Re-blurring replaces the old copy and deletes it.
    const blur1b = await storeTestImage(t);
    await admin.as.mutation(api.adminProfiles.setBlurredPhoto, { id: profileId, storageId: orig1, blurredStorageId: blur1b });
    expect(await exists(t, blur1)).toBe(false);
    const pub = await t.query(api.profiles.get, { id: profileId });
    expect(pub?.photoUrls).toEqual([await urlOf(t, blur1b), await urlOf(t, blur2)]);
  });

  test("blurred copies must be images", async () => {
    const t = setup();
    const admin = await createUser(t, { email: "admin@test.local", role: "admin" });
    const profileId = await insertProfile(t, admin.id);
    const orig = await storeTestImage(t);
    const notImage = await storeTestImage(t, "text/html");
    await expect(
      admin.as.mutation(api.adminProfiles.addPhotos, { id: profileId, photos: [{ storageId: orig, blurredStorageId: notImage }] }),
    ).rejects.toThrow(/JPEG, PNG/);
  });

  test("reordering keeps each photo with its blurred copy", async () => {
    const t = setup();
    const admin = await createUser(t, { email: "admin@test.local", role: "admin" });
    const profileId = await insertProfile(t, admin.id, { featured: true });
    const ids = await Promise.all([1, 2, 3, 4].map(() => storeTestImage(t)));
    const [o1, b1, o2, b2] = ids;
    await setPhotos(t, profileId, [{ storageId: o1, blurredStorageId: b1 }, { storageId: o2, blurredStorageId: b2 }]);
    await admin.as.mutation(api.adminProfiles.reorderPhotos, { id: profileId, storageIds: [o2, o1] });
    const pub = await t.query(api.profiles.get, { id: profileId });
    expect(pub?.photoUrls).toEqual([await urlOf(t, b2), await urlOf(t, b1)]);
  });

  test("deleting a photo or a demo profile removes both files", async () => {
    const t = setup();
    const admin = await createUser(t, { email: "admin@test.local", role: "admin" });
    const profileId = await insertProfile(t, admin.id);
    const [o1, b1, o2, b2] = await Promise.all([1, 2, 3, 4].map(() => storeTestImage(t)));
    await setPhotos(t, profileId, [{ storageId: o1, blurredStorageId: b1 }, { storageId: o2, blurredStorageId: b2 }]);
    await admin.as.mutation(api.adminProfiles.removePhoto, { id: profileId, storageId: o1 });
    expect([await exists(t, o1), await exists(t, b1)]).toEqual([false, false]);

    await t.run((ctx) => ctx.db.patch(profileId, { isDemo: true }));
    await t.mutation(internal.seed.removeDemoData, {});
    expect([await exists(t, o2), await exists(t, b2)]).toEqual([false, false]);
  });

  test("seed:attachDemoPhotos only touches demo profiles", async () => {
    const t = setup();
    const admin = await createUser(t, { email: "admin@test.local", role: "admin" });
    const realId = await insertProfile(t, admin.id, { name: "Real", featured: true });
    const demoId = await insertProfile(t, admin.id, { name: "Demo", featured: true });
    await t.run((ctx) => ctx.db.patch(demoId, { isDemo: true }));
    const [o, b] = [await storeTestImage(t), await storeTestImage(t)];
    await expect(t.mutation(internal.seed.attachDemoPhotos, { displayName: "Real", photos: [{ storageId: o, blurredStorageId: b }] })).rejects.toThrow();
    await t.mutation(internal.seed.attachDemoPhotos, { displayName: "Demo", photos: [{ storageId: o, blurredStorageId: b }] });
    expect((await t.query(api.profiles.get, { id: demoId }))?.photoUrls).toEqual([await urlOf(t, b)]);
    expect((await t.query(api.profiles.get, { id: realId }))?.photoUrls).toEqual([]);
  });
});
