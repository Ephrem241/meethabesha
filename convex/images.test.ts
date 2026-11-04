import { describe, expect, test } from "vitest";
import { api } from "./_generated/api";
import type { Id } from "./_generated/dataModel";
import { imageUrl, signImageGrant } from "./lib/imageTokens";
import {
  addPhotoPair,
  createUser,
  decodeImageUrl,
  expireSubscriptions,
  fetchImage,
  insertProfile,
  rawStorageUrl,
  seedPlans,
  setup,
  subscribe,
  TEST_SITE_URL,
  type T,
} from "./testHelpers.test-utils";

/**
 * Direct image access. Originals are only reachable through short-lived signed
 * URLs that are re-authorized on every request; previews only while the
 * profile is public. Nothing else gets through.
 */

const bucket = () => Math.floor(Date.now() / 300_000);

async function world() {
  const t = setup();
  const plans = await seedPlans(t);
  const admin = await createUser(t, { email: "admin@test.local", role: "admin" });
  const member = await createUser(t, { email: "vvip@test.local" });
  await subscribe(t, member.as, plans.vvip);
  const premium = await insertProfile(t, admin.id, { name: "Premium", category: "VVIP" });
  const premiumPhoto = await addPhotoPair(t, premium);
  const sample = await insertProfile(t, admin.id, { name: "Sample", category: "SUPER_VVIP", featured: true });
  const samplePhoto = await addPhotoPair(t, sample);
  return { t, plans, admin, member, premium, premiumPhoto, sample, samplePhoto };
}

async function originalUrl(w: Awaited<ReturnType<typeof world>>) {
  const urls = await w.member.as.query(api.images.originals, { profileIds: [w.premium], bucket: bucket() });
  expect(urls[w.premium]).toHaveLength(1);
  return urls[w.premium][0];
}

async function bodyBytes(res: Response) {
  return new Uint8Array(await res.arrayBuffer());
}

async function storedBytes(t: T, id: Id<"_storage">) {
  const bytes = await t.run(async (ctx) => Array.from(new Uint8Array(await (await ctx.storage.get(id))!.arrayBuffer())));
  return new Uint8Array(bytes);
}

describe("signed image URLs", () => {
  test("a covered member's original URL serves the original privately; previews serve the blurred copy publicly", async () => {
    const w = await world();
    const url = await originalUrl(w);
    expect(url.startsWith(`${TEST_SITE_URL}/img?t=`)).toBe(true);
    expect(decodeImageUrl(url)).toMatchObject({ kind: "o", storageId: w.premiumPhoto.original, userId: w.member.id });

    const res = await fetchImage(w.t, url);
    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toBe("image/png");
    expect(res.headers.get("cache-control")).toMatch(/^private/);
    expect(res.headers.get("x-content-type-options")).toBe("nosniff");
    expect(await bodyBytes(res)).toEqual(await storedBytes(w.t, w.premiumPhoto.original));

    const sample = await w.t.query(api.profiles.get, { id: w.sample });
    const preview = await fetchImage(w.t, sample!.photoUrls[0]);
    expect(preview.status).toBe(200);
    expect(preview.headers.get("cache-control")).toMatch(/^public/);
    expect(await bodyBytes(preview)).toEqual(await storedBytes(w.t, w.samplePhoto.blurred));
  });

  test("grids can ask for just the main photo; profile pages get every original", async () => {
    const w = await world();
    const second = await addPhotoPair(w.t, w.premium);
    const all = await w.member.as.query(api.images.originals, { profileIds: [w.premium], bucket: bucket() });
    expect(all[w.premium].map((u) => decodeImageUrl(u).storageId)).toEqual([w.premiumPhoto.original, second.original]);
    const main = await w.member.as.query(api.images.originals, { profileIds: [w.premium], bucket: bucket(), mainOnly: true });
    expect(main[w.premium].map((u) => decodeImageUrl(u).storageId)).toEqual([w.premiumPhoto.original]);
  });

  test("forged, tampered, swapped, missing and expired tokens are refused", async () => {
    const w = await world();
    const url = await originalUrl(w);
    const token = new URL(url).searchParams.get("t")!;
    const [payload, sig] = token.split(".");

    // Signature from photo A on a payload for photo B (or another user).
    const swapped = await signImageGrant({ kind: "o", userId: w.member.id, profileId: w.premium, storageId: w.premiumPhoto.blurred, expiresAt: Date.now() + 60_000 });
    const crossed = `${swapped.split(".")[0]}.${sig}`;
    const flippedSig = `${payload}.${sig.slice(0, -2)}${sig.endsWith("AA") ? "BB" : "AA"}`;
    const expired = await signImageGrant({ kind: "o", userId: w.member.id, profileId: w.premium, storageId: w.premiumPhoto.original, expiresAt: Date.now() - 1 });

    for (const bad of [crossed, flippedSig, expired, "garbage", "a.b", ""]) {
      const res = await fetchImage(w.t, imageUrl(bad));
      expect(res.status, `token ${bad.slice(0, 20)}`).toBe(403);
      expect(res.headers.get("content-type")).not.toMatch(/^image\//);
    }
    expect((await w.t.fetch("/img", { method: "GET" })).status).toBe(403);
  });

  test("a token signed with a different secret is refused", async () => {
    const w = await world();
    const url = await originalUrl(w);
    process.env.IMAGE_SIGNING_SECRET = "a-completely-different-secret-value";
    try {
      expect((await fetchImage(w.t, url)).status).toBe(403);
    } finally {
      process.env.IMAGE_SIGNING_SECRET = "test-image-signing-secret-0123456789";
    }
  });

  test("access is revoked immediately when the membership expires", async () => {
    const w = await world();
    const url = await originalUrl(w);
    await expireSubscriptions(w.t, w.member.id);
    expect((await fetchImage(w.t, url)).status).toBe(404);
    expect(await w.member.as.query(api.images.originals, { profileIds: [w.premium], bucket: bucket() })).toEqual({});
  });

  test("access is revoked immediately on downgrade below the profile's category", async () => {
    const w = await world();
    const url = await originalUrl(w);
    await subscribe(w.t, w.member.as, w.plans.vip);
    expect((await fetchImage(w.t, url)).status).toBe(404);
  });

  test("unpublishing revokes both originals and previews", async () => {
    const w = await world();
    const url = await originalUrl(w);
    const preview = (await w.t.query(api.profiles.get, { id: w.sample }))!.photoUrls[0];
    await w.admin.as.mutation(api.adminProfiles.setPublication, { id: w.premium, status: "hidden" });
    await w.admin.as.mutation(api.adminProfiles.setPublication, { id: w.sample, status: "hidden" });
    expect((await fetchImage(w.t, url)).status).toBe(404);
    expect((await fetchImage(w.t, preview)).status).toBe(404);
  });

  test("withdrawing photo consent or removing the photo revokes access", async () => {
    const w = await world();
    const preview = (await w.t.query(api.profiles.get, { id: w.sample }))!.photoUrls[0];
    // Consent withdrawn directly on the record (even before the profile is hidden).
    await w.t.run(async (ctx) => {
      const c = await ctx.db.query("privateContacts").withIndex("by_profile", (q) => q.eq("profileId", w.sample)).unique();
      await ctx.db.patch(c!._id, { photoConsent: false });
    });
    expect((await fetchImage(w.t, preview)).status).toBe(404);

    const url = await originalUrl(w);
    await w.admin.as.mutation(api.adminProfiles.removePhoto, { id: w.premium, storageId: w.premiumPhoto.original });
    expect((await fetchImage(w.t, url)).status).toBe(404);
  });

  test("members never get originals outside their tier, even for free samples", async () => {
    const w = await world();
    // The Super VVIP sample is visible to the VVIP member, but only as a preview.
    const originals = await w.member.as.query(api.images.originals, { profileIds: [w.sample, w.premium], bucket: bucket() });
    expect(Object.keys(originals)).toEqual([w.premium]);
    // A forged original token for that sample is refused by the live check.
    const forged = await signImageGrant({ kind: "o", userId: w.member.id, profileId: w.sample, storageId: w.samplePhoto.original, expiresAt: Date.now() + 60_000 });
    expect((await fetchImage(w.t, imageUrl(forged))).status).toBe(404);
    // A preview token can't be pointed at the original file.
    const previewForOriginal = await signImageGrant({ kind: "p", profileId: w.sample, storageId: w.samplePhoto.original });
    expect((await fetchImage(w.t, imageUrl(previewForOriginal))).status).toBe(404);
    // Visitors get nothing.
    expect(await w.t.query(api.images.originals, { profileIds: [w.sample, w.premium], bucket: bucket() })).toEqual({});
  });

  test("staff originals need profiles.write; moderators only reach blurred copies", async () => {
    const w = await world();
    const mod = await createUser(w.t, { email: "mod@test.local", role: "moderator" });
    const adminView = await w.admin.as.query(api.adminProfiles.get, { id: w.premium, bucket: bucket() });
    expect((await fetchImage(w.t, adminView!.photos[0].url!)).status).toBe(200);

    const modView = await mod.as.query(api.adminProfiles.get, { id: w.premium, bucket: bucket() });
    expect(modView!.photos[0].url).toBeNull();
    expect((await fetchImage(w.t, modView!.photos[0].blurredUrl!)).status).toBe(200);
    const forged = await signImageGrant({ kind: "s", userId: mod.id, profileId: w.premium, storageId: w.premiumPhoto.original, expiresAt: Date.now() + 60_000 });
    expect((await fetchImage(w.t, imageUrl(forged))).status).toBe(404);
    expect(await mod.as.query(api.images.originals, { profileIds: [w.premium], bucket: bucket() })).toEqual({});
  });

  test("no API response ever contains a storage id or a raw storage URL", async () => {
    const w = await world();
    await w.member.as.mutation(api.unlocks.unlock, { profileId: w.premium });
    const files = [w.premiumPhoto.original, w.premiumPhoto.blurred, w.samplePhoto.original, w.samplePhoto.blurred];
    const responses = [
      await w.t.query(api.profiles.featured, {}),
      await w.t.query(api.profiles.get, { id: w.sample }),
      await w.t.query(api.profiles.discover, { paginationOpts: { numItems: 20, cursor: null } }),
      await w.member.as.query(api.profiles.discover, { paginationOpts: { numItems: 20, cursor: null } }),
      await w.member.as.query(api.profiles.get, { id: w.premium }),
      await w.member.as.query(api.unlocks.statusForProfile, { profileId: w.premium }),
      await w.member.as.query(api.unlocks.myUnlocks, {}),
      await w.member.as.query(api.favorites.mine, {}),
      await w.member.as.query(api.images.originals, { profileIds: [w.premium, w.sample], bucket: bucket() }),
    ];
    const json = JSON.stringify(responses);
    for (const id of files) {
      expect(json).not.toContain(id);
      expect(json).not.toContain((await rawStorageUrl(w.t, id))!);
    }
  });
});
