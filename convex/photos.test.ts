import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { api, internal } from "./_generated/api";
import type { Id } from "./_generated/dataModel";
import * as adminProfiles from "./adminProfiles";
import { BLUR_VERSION, STUCK_AFTER_MS } from "./lib/photos";
import {
  addPhotoPair,
  createUser,
  decodeImageUrl,
  fetchImage,
  finishPhoto,
  insertProfile,
  rawStorageUrl,
  scheduledPhotoJobs,
  seedPlans,
  setPhotos,
  setup,
  storageIdsOf,
  storeTestImage,
  subscribe,
  type T,
} from "./testHelpers.test-utils";
import { imageUrl, signImageGrant } from "./lib/imageTokens";

/**
 * Global face blurring: every photo customers can see is a derivative made by
 * the server pipeline (convex/imaging, whose image processing is tested in
 * imaging/engine.test.ts). These tests cover the rules around it: nothing is
 * shown before processing, failures quarantine, every upload path goes through
 * it, and it re-runs when the blur changes.
 */

const bucket = () => Math.floor(Date.now() / 300_000);

async function exists(t: T, id: Id<"_storage">) {
  return (await t.run((ctx) => ctx.db.system.get(id))) !== null;
}

async function photosOf(t: T, id: Id<"profiles">) {
  return (await t.run((ctx) => ctx.db.get(id)))!.photos;
}

async function publicPhotos(t: T, id: Id<"profiles">) {
  return (await t.query(api.profiles.get, { id }))?.photoUrls ?? [];
}

const createInput = {
  displayName: "Liya",
  dateOfBirth: "1998-02-02",
  city: "Addis Ababa",
  bio: "Hello",
  interests: ["Music"],
  languages: ["Amharic"],
  datingIntentions: ["Friendship"],
  phone: "+251911223344",
  consentStatus: "granted" as const,
  consentSource: "Signed form #12",
  consentDate: "2026-01-10",
  photoConsent: true,
  ageVerified: true,
  category: "VIP" as const,
};

describe("server face-blur pipeline", () => {
  // Keep scheduled pipeline runs queued (the Node action isn't loaded here); tests finish them explicitly.
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  test("an uploaded photo is hidden until the server has blurred it, then only the derivative is public", async () => {
    const t = setup();
    const admin = await createUser(t, { email: "admin@test.local", role: "admin" });
    const id = await insertProfile(t, admin.id, { featured: true });
    const [o1, o2] = [await storeTestImage(t), await storeTestImage(t)];
    await admin.as.mutation(api.adminProfiles.addPhotos, { id, photos: [{ storageId: o1 }, { storageId: o2 }] });

    const queued = await photosOf(t, id);
    expect(queued.map((p) => p.status)).toEqual(["processing", "processing"]);
    expect(queued.every((p) => !p.blurredStorageId)).toBe(true);
    const jobs = await scheduledPhotoJobs(t);
    expect(jobs.map((j) => j.storageId).sort()).toEqual([o1, o2].sort());
    expect(await publicPhotos(t, id)).toEqual([]);
    // Even a correctly signed preview token for the not-yet-processed original is refused.
    expect((await fetchImage(t, imageUrl(await signImageGrant({ kind: "p", profileId: id, storageId: o1 })))).status).toBe(404);

    const d1 = (await finishPhoto(t, jobs.find((j) => j.storageId === o1)!, "ready"))!;
    const urls = await publicPhotos(t, id);
    expect(storageIdsOf(urls)).toEqual([d1]);
    expect(decodeImageUrl(urls[0]).kind).toBe("p");
    expect((await fetchImage(t, urls[0])).status).toBe(200);
    const [p1] = await photosOf(t, id);
    expect(p1).toMatchObject({ status: "ready", blurredStorageId: d1, blurVersion: BLUR_VERSION, faces: 1 });
    // The original never appears in anything customers receive.
    const json = JSON.stringify(await t.query(api.profiles.get, { id }));
    expect(json).not.toContain(o1);
    expect(json).not.toContain((await rawStorageUrl(t, o1))!);
  });

  test("every admin workflow (create, add photos, demo seeding) queues the same server processing", async () => {
    const t = setup();
    const admin = await createUser(t, { email: "admin@test.local", role: "admin" });
    const o = await storeTestImage(t);
    const { id } = await admin.as.mutation(api.adminProfiles.create, { ...createInput, photos: [{ storageId: o }] });
    expect((await photosOf(t, id)).map((p) => p.status)).toEqual(["processing"]);
    expect(await publicPhotos(t, id)).toEqual([]);

    const demoId = await insertProfile(t, admin.id, { name: "Demo", featured: true });
    await t.run((ctx) => ctx.db.patch(demoId, { isDemo: true }));
    const d = await storeTestImage(t);
    await t.mutation(internal.seed.attachDemoPhotos, { displayName: "Demo", photos: [{ storageId: d }] });
    expect((await photosOf(t, demoId)).map((p) => p.status)).toEqual(["processing"]);
    expect(await publicPhotos(t, demoId)).toEqual([]);

    expect((await scheduledPhotoJobs(t)).map((j) => j.storageId).sort()).toEqual([o, d].sort());
  });

  test("clients can't supply a blurred copy, and there is no endpoint that sets one", async () => {
    const t = setup();
    const admin = await createUser(t, { email: "admin@test.local", role: "admin" });
    const id = await insertProfile(t, admin.id);
    const [o, b] = [await storeTestImage(t), await storeTestImage(t)];
    const smuggled = [{ storageId: o, blurredStorageId: b }] as unknown as { storageId: Id<"_storage"> }[];
    await expect(admin.as.mutation(api.adminProfiles.addPhotos, { id, photos: smuggled })).rejects.toThrow();
    await expect(admin.as.mutation(api.adminProfiles.create, { ...createInput, photos: smuggled })).rejects.toThrow();
    expect(Object.keys(adminProfiles)).not.toContain("setBlurredPhoto");
    expect(Object.keys(adminProfiles)).not.toContain("allPhotos");
    // Originals must still be images.
    const notImage = await storeTestImage(t, "text/html");
    await expect(admin.as.mutation(api.adminProfiles.addPhotos, { id, photos: [{ storageId: notImage }] })).rejects.toThrow(/JPEG, PNG/);
  });

  test("no face found, or a processing failure, quarantines the photo and revokes its live derivative", async () => {
    for (const outcome of ["needs_review", "failed"] as const) {
      const t = setup();
      const admin = await createUser(t, { email: "admin@test.local", role: "admin" });
      const id = await insertProfile(t, admin.id, { featured: true });
      const { original, blurred } = await addPhotoPair(t, id);
      const [preview] = await publicPhotos(t, id);
      expect((await fetchImage(t, preview)).status).toBe(200);

      await admin.as.mutation(api.adminProfiles.requestReprocess, { id, storageId: original, mode: "auto" });
      // While reprocessing, the current derivative stays live.
      expect(storageIdsOf(await publicPhotos(t, id))).toEqual([blurred]);
      const [job] = await scheduledPhotoJobs(t);
      await finishPhoto(t, job, outcome);

      expect(await publicPhotos(t, id)).toEqual([]);
      expect((await fetchImage(t, preview)).status).toBe(404);
      expect(await exists(t, blurred)).toBe(false);
      const [ph] = await photosOf(t, id);
      expect(ph.status).toBe(outcome);
      expect(ph.blurredStorageId).toBeUndefined();
      const summary = await admin.as.query(api.adminProfiles.processingSummary, {});
      expect(summary.quarantined.map((q) => [q.storageId, q.state])).toEqual([[original, outcome]]);
      // The original is never exposed: a preview token pointed at it is refused.
      expect((await fetchImage(t, imageUrl(await signImageGrant({ kind: "p", profileId: id, storageId: original })))).status).toBe(404);
    }
  });

  test("admins resolve a quarantined photo by placing heads or blurring the whole photo; moderators can't", async () => {
    const t = setup();
    const admin = await createUser(t, { email: "admin@test.local", role: "admin" });
    const mod = await createUser(t, { email: "mod@test.local", role: "moderator" });
    const id = await insertProfile(t, admin.id, { featured: true });
    const o = await storeTestImage(t);
    await setPhotos(t, id, [{ storageId: o, status: "needs_review", attempt: 1, blurVersion: BLUR_VERSION, error: "No face" }]);

    const heads = [{ x: 0.5, y: 0.3, size: 0.1 }];
    await expect(mod.as.mutation(api.adminProfiles.requestReprocess, { id, storageId: o, mode: "manual", manualHeads: heads })).rejects.toThrow(/permission/i);
    await expect(admin.as.mutation(api.adminProfiles.requestReprocess, { id, storageId: o, mode: "manual", manualHeads: [] })).rejects.toThrow(/at least one/);
    await expect(admin.as.mutation(api.adminProfiles.requestReprocess, { id, storageId: o, mode: "manual", manualHeads: [{ x: 1.5, y: 0.3, size: 0.1 }] })).rejects.toThrow(/outside/);

    await admin.as.mutation(api.adminProfiles.requestReprocess, { id, storageId: o, mode: "manual", manualHeads: heads });
    let [ph] = await photosOf(t, id);
    expect(ph).toMatchObject({ status: "processing", attempt: 2, manualHeads: heads });
    expect(ph.wholeBlur).toBeUndefined();
    expect(await t.query(internal.photos.getJob, { profileId: id, storageId: o, attempt: 2 })).toEqual({ manualHeads: heads, wholeBlur: false });

    await admin.as.mutation(api.adminProfiles.requestReprocess, { id, storageId: o, mode: "whole" });
    [ph] = await photosOf(t, id);
    expect(ph).toMatchObject({ status: "processing", attempt: 3, wholeBlur: true });
    expect(ph.manualHeads).toBeUndefined();
    const job = (await scheduledPhotoJobs(t)).find((j) => j.attempt === 3)!;
    const d = await finishPhoto(t, job, "ready");
    expect(storageIdsOf(await publicPhotos(t, id))).toEqual([d]);
  });

  test("a stale result never overwrites a newer request, and its file is discarded", async () => {
    const t = setup();
    const admin = await createUser(t, { email: "admin@test.local", role: "admin" });
    const id = await insertProfile(t, admin.id);
    const o = await storeTestImage(t);
    await admin.as.mutation(api.adminProfiles.addPhotos, { id, photos: [{ storageId: o }] });
    await admin.as.mutation(api.adminProfiles.requestReprocess, { id, storageId: o, mode: "whole" });
    expect(await t.query(internal.photos.getJob, { profileId: id, storageId: o, attempt: 1 })).toBeNull();
    const stale = (await finishPhoto(t, { profileId: id, storageId: o, attempt: 1 }, "ready"))!;
    expect(await exists(t, stale)).toBe(false);
    expect((await photosOf(t, id))[0]).toMatchObject({ status: "processing", attempt: 2 });
    expect(await publicPhotos(t, id)).toEqual([]);
  });

  test("photos made with an older blur (or in the browser) are reprocessed automatically and stay live meanwhile", async () => {
    const t = setup();
    const admin = await createUser(t, { email: "admin@test.local", role: "admin" });
    const id = await insertProfile(t, admin.id, { featured: true });
    const [legacyO, legacyB, oldO, oldB, curO, curB, stuckO] = await Promise.all([1, 2, 3, 4, 5, 6, 7].map(() => storeTestImage(t)));
    await setPhotos(t, id, [
      { storageId: legacyO, blurredStorageId: legacyB }, // blurred in the browser before server processing
      { storageId: oldO, blurredStorageId: oldB, status: "ready", blurVersion: BLUR_VERSION - 1, attempt: 1, manualHeads: [{ x: 0.4, y: 0.4, size: 0.1 }] },
      { storageId: curO, blurredStorageId: curB, status: "ready", blurVersion: BLUR_VERSION, attempt: 1 },
      { storageId: stuckO, status: "processing", attempt: 1, queuedAt: Date.now() - STUCK_AFTER_MS - 1000 },
    ]);

    const r = await t.mutation(internal.photos.reprocessOutdated, {});
    expect(r).toEqual({ queued: 3, remaining: false });
    const photos = await photosOf(t, id);
    expect(photos.map((p) => p.status)).toEqual(["processing", "processing", "ready", "processing"]);
    expect(photos[1].manualHeads).toEqual([{ x: 0.4, y: 0.4, size: 0.1 }]); // hand-placed blurs survive updates
    expect(photos[3].attempt).toBe(2);
    // Their current derivatives stay live until replaced.
    expect(storageIdsOf(await publicPhotos(t, id))).toEqual([legacyB, oldB, curB]);

    const job = (await scheduledPhotoJobs(t)).find((j) => j.storageId === legacyO)!;
    const fresh = await finishPhoto(t, job, "ready");
    expect(storageIdsOf(await publicPhotos(t, id))).toEqual([fresh, oldB, curB]);
    expect(await exists(t, legacyB)).toBe(false);
    expect((await photosOf(t, id))[0].blurVersion).toBe(BLUR_VERSION);
  });

  test("Reprocess all requeues every photo (admins only)", async () => {
    const t = setup();
    const admin = await createUser(t, { email: "admin@test.local", role: "admin" });
    const mod = await createUser(t, { email: "mod@test.local", role: "moderator" });
    const id = await insertProfile(t, admin.id);
    await addPhotoPair(t, id);
    await addPhotoPair(t, id);
    await expect(mod.as.mutation(api.adminProfiles.reprocessAll, {})).rejects.toThrow(/permission/i);
    expect(await admin.as.mutation(api.adminProfiles.reprocessAll, {})).toBe(2);
    expect((await photosOf(t, id)).map((p) => p.blurVersion)).toEqual([0, 0]);
    expect(await t.mutation(internal.photos.reprocessOutdated, {})).toEqual({ queued: 2, remaining: false });
  });

  test("admins get short-lived signed originals; moderators only blurred derivatives", async () => {
    const t = setup();
    const admin = await createUser(t, { email: "admin@test.local", role: "admin" });
    const mod = await createUser(t, { email: "mod@test.local", role: "moderator" });
    const id = await insertProfile(t, admin.id);
    const { original, blurred } = await addPhotoPair(t, id);

    const staffView = await admin.as.query(api.adminProfiles.get, { id, bucket: bucket() });
    expect(storageIdsOf(staffView!.photos.map((p) => p.url))).toEqual([original]);
    expect(storageIdsOf(staffView!.photos.map((p) => p.blurredUrl))).toEqual([blurred]);
    expect(staffView!.photos[0]).toMatchObject({ state: "live", heads: 1, outdated: false });
    const grant = decodeImageUrl(staffView!.photos[0].url!);
    expect(grant.kind).toBe("s");
    expect(grant.userId).toBe(admin.id);
    expect(grant.expiresAt! - Date.now()).toBeLessThanOrEqual(15 * 60 * 1000);

    const modView = await mod.as.query(api.adminProfiles.get, { id, bucket: bucket() });
    expect(modView!.photos.map((p) => p.url)).toEqual([null]);
    expect(storageIdsOf(modView!.photos.map((p) => p.blurredUrl))).toEqual([blurred]);
    // Without a time bucket no URLs are minted at all.
    expect((await admin.as.query(api.adminProfiles.get, { id }))!.photos.map((p) => p.url)).toEqual([null]);
  });

  test("the unlocked-contacts list shows the blurred main photo", async () => {
    const t = setup();
    const plans = await seedPlans(t);
    const admin = await createUser(t, { email: "admin@test.local", role: "admin" });
    const customer = await createUser(t, { email: "c@test.local" });
    const id = await insertProfile(t, admin.id);
    const { blurred } = await addPhotoPair(t, id);
    await subscribe(t, customer.as, plans.vip);
    await customer.as.mutation(api.unlocks.unlock, { profileId: id });
    const [row] = await customer.as.query(api.unlocks.myUnlocks, {});
    expect(storageIdsOf([row.photoUrl])).toEqual([blurred]);
  });

  test("reordering keeps each photo with its derivative", async () => {
    const t = setup();
    const admin = await createUser(t, { email: "admin@test.local", role: "admin" });
    const id = await insertProfile(t, admin.id, { featured: true });
    const a = await addPhotoPair(t, id);
    const b = await addPhotoPair(t, id);
    await admin.as.mutation(api.adminProfiles.reorderPhotos, { id, storageIds: [b.original, a.original] });
    expect(storageIdsOf(await publicPhotos(t, id))).toEqual([b.blurred, a.blurred]);
  });

  test("deleting a photo or a demo profile removes both files", async () => {
    const t = setup();
    const admin = await createUser(t, { email: "admin@test.local", role: "admin" });
    const id = await insertProfile(t, admin.id);
    const a = await addPhotoPair(t, id);
    const b = await addPhotoPair(t, id);
    await admin.as.mutation(api.adminProfiles.removePhoto, { id, storageId: a.original });
    expect([await exists(t, a.original), await exists(t, a.blurred)]).toEqual([false, false]);
    // A result arriving for a removed photo is discarded.
    const late = (await finishPhoto(t, { profileId: id, storageId: a.original, attempt: 1 }, "ready"))!;
    expect(await exists(t, late)).toBe(false);

    await t.run((ctx) => ctx.db.patch(id, { isDemo: true }));
    await t.mutation(internal.seed.removeDemoData, {});
    expect([await exists(t, b.original), await exists(t, b.blurred)]).toEqual([false, false]);
  });

  test("seed:attachDemoPhotos only touches demo profiles", async () => {
    const t = setup();
    const admin = await createUser(t, { email: "admin@test.local", role: "admin" });
    await insertProfile(t, admin.id, { name: "Real", featured: true });
    const o = await storeTestImage(t);
    await expect(t.mutation(internal.seed.attachDemoPhotos, { displayName: "Real", photos: [{ storageId: o }] })).rejects.toThrow();
    expect(await scheduledPhotoJobs(t)).toEqual([]);
  });
});
