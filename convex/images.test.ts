import { describe, expect, test } from "vitest";
import { api } from "./_generated/api";
import type { Id } from "./_generated/dataModel";
import { imageUrl, signImageGrant, verifyImageToken, type ImageGrant } from "./lib/imageTokens";
import { MEMBERSHIP_TIERS, type MembershipTier } from "./lib/tiers";
import {
  addPhotoPair,
  createUser,
  decodeImageUrl,
  fetchImage,
  insertProfile,
  rawStorageUrl,
  seedPlans,
  setPhotos,
  setup,
  storageIdsOf,
  subscribe,
  TEST_SITE_URL,
  type T,
} from "./testHelpers.test-utils";

/**
 * Direct image access. Customers, at every membership level, can only ever be
 * served the server-made face-blurred derivative, and only while it is live.
 * Originals are reachable only by staff with profiles.write, through
 * short-lived signed URLs re-authorized on every request.
 */

const bucket = () => Math.floor(Date.now() / 300_000);

/** Signs the retired member-original ("o") token shape, as an attacker holding the secret's output might replay it. */
function signMemberOriginal(g: { userId: string; profileId: string; storageId: string; expiresAt: number }) {
  return signImageGrant({ kind: "o", ...g } as unknown as ImageGrant);
}

async function world() {
  const t = setup();
  const plans = await seedPlans(t);
  const admin = await createUser(t, { email: "admin@test.local", role: "admin" });
  const members = {} as Record<MembershipTier, Awaited<ReturnType<typeof createUser>>>;
  for (const tier of MEMBERSHIP_TIERS) {
    members[tier] = await createUser(t, { email: `${tier.toLowerCase()}@test.local` });
    await subscribe(t, members[tier].as, tier === "VIP" ? plans.vip : tier === "VVIP" ? plans.vvip : plans.superVvip);
  }
  const profiles = {} as Record<MembershipTier, Id<"profiles">>;
  const photos = {} as Record<MembershipTier, { original: Id<"_storage">; blurred: Id<"_storage"> }>;
  for (const c of MEMBERSHIP_TIERS) {
    profiles[c] = await insertProfile(t, admin.id, { name: `Cat ${c}`, category: c });
    photos[c] = await addPhotoPair(t, profiles[c]);
  }
  const sample = await insertProfile(t, admin.id, { name: "Sample", category: "SUPER_VVIP", featured: true });
  const samplePhoto = await addPhotoPair(t, sample);
  return { t, plans, admin, members, profiles, photos, sample, samplePhoto };
}

async function bodyBytes(res: Response) {
  return new Uint8Array(await res.arrayBuffer());
}

async function storedBytes(t: T, id: Id<"_storage">) {
  const bytes = await t.run(async (ctx) => Array.from(new Uint8Array(await (await ctx.storage.get(id))!.arrayBuffer())));
  return new Uint8Array(bytes);
}

describe("signed image URLs", () => {
  test("members of every tier only receive blurred derivatives, never originals", async () => {
    const w = await world();
    const originals = Object.values(w.photos).map((p) => p.original).concat(w.samplePhoto.original);
    for (const tier of MEMBERSHIP_TIERS) {
      const as = w.members[tier].as;
      for (const c of MEMBERSHIP_TIERS) {
        const p = await as.query(api.profiles.get, { id: w.profiles[c] });
        if (!p) continue; // category not covered by this membership
        expect(storageIdsOf(p.photoUrls), `${tier} → ${c}`).toEqual([w.photos[c].blurred]);
        expect(p.photoUrls.every((u) => decodeImageUrl(u).kind === "p")).toBe(true);
      }
      const json = JSON.stringify([
        await as.query(api.profiles.discover, { paginationOpts: { numItems: 20, cursor: null } }),
        await as.query(api.profiles.featured, {}),
      ]);
      for (const id of originals) expect(json).not.toContain(id);
    }
  });

  test("a correctly signed member-original token is refused for every tier, even Super VVIP", async () => {
    const w = await world();
    for (const tier of MEMBERSHIP_TIERS) {
      for (const c of MEMBERSHIP_TIERS) {
        const token = await signMemberOriginal({ userId: w.members[tier].id, profileId: w.profiles[c], storageId: w.photos[c].original, expiresAt: Date.now() + 60_000 });
        expect(await verifyImageToken(token)).toBeNull();
        const res = await fetchImage(w.t, imageUrl(token));
        expect(res.status, `${tier} → ${c}`).toBe(403);
        expect(res.headers.get("content-type")).not.toMatch(/^image\//);
      }
    }
  });

  test("a preview token serves the blurred derivative publicly; it can't be pointed at an original", async () => {
    const w = await world();
    const sample = await w.t.query(api.profiles.get, { id: w.sample });
    const url = sample!.photoUrls[0];
    expect(url.startsWith(`${TEST_SITE_URL}/img?t=`)).toBe(true);
    const res = await fetchImage(w.t, url);
    expect(res.status).toBe(200);
    expect(res.headers.get("cache-control")).toMatch(/^public/);
    expect(res.headers.get("x-content-type-options")).toBe("nosniff");
    expect(await bodyBytes(res)).toEqual(await storedBytes(w.t, w.samplePhoto.blurred));

    for (const c of MEMBERSHIP_TIERS) {
      const forged = await signImageGrant({ kind: "p", profileId: w.profiles[c], storageId: w.photos[c].original });
      expect((await fetchImage(w.t, imageUrl(forged))).status).toBe(404);
    }
  });

  test("a derivative that is quarantined or not yet made by the server is never served", async () => {
    const w = await world();
    const id = w.sample;
    const { original, blurred } = w.samplePhoto;
    const preview = (await w.t.query(api.profiles.get, { id }))!.photoUrls[0];
    // Even if a quarantined photo still pointed at a derivative, it is not served or listed.
    await setPhotos(w.t, id, [{ storageId: original, blurredStorageId: blurred, status: "needs_review", attempt: 1 }]);
    expect((await w.t.query(api.profiles.get, { id }))!.photoUrls).toEqual([]);
    expect((await fetchImage(w.t, preview)).status).toBe(404);
    await setPhotos(w.t, id, [{ storageId: original, blurredStorageId: blurred, status: "failed", attempt: 1 }]);
    expect((await fetchImage(w.t, preview)).status).toBe(404);
    // A first-time upload still processing has no derivative at all.
    await setPhotos(w.t, id, [{ storageId: original, status: "processing", attempt: 1 }]);
    expect((await w.t.query(api.profiles.get, { id }))!.photoUrls).toEqual([]);
  });

  test("forged, tampered, swapped, missing and expired tokens are refused", async () => {
    const w = await world();
    const staffUrl = (await w.admin.as.query(api.adminProfiles.get, { id: w.profiles.VVIP, bucket: bucket() }))!.photos[0].url!;
    const token = new URL(staffUrl).searchParams.get("t")!;
    const [payload, sig] = token.split(".");

    const swapped = await signImageGrant({ kind: "s", userId: w.admin.id, profileId: w.profiles.VVIP, storageId: w.photos.VVIP.blurred, expiresAt: Date.now() + 60_000 });
    const crossed = `${swapped.split(".")[0]}.${sig}`;
    const flippedSig = `${payload}.${sig.slice(0, -2)}${sig.endsWith("AA") ? "BB" : "AA"}`;
    const expired = await signImageGrant({ kind: "s", userId: w.admin.id, profileId: w.profiles.VVIP, storageId: w.photos.VVIP.original, expiresAt: Date.now() - 1 });

    for (const bad of [crossed, flippedSig, expired, "garbage", "a.b", ""]) {
      const res = await fetchImage(w.t, imageUrl(bad));
      expect(res.status, `token ${bad.slice(0, 20)}`).toBe(403);
      expect(res.headers.get("content-type")).not.toMatch(/^image\//);
    }
    expect((await w.t.fetch("/img", { method: "GET" })).status).toBe(403);
  });

  test("a token signed with a different secret is refused", async () => {
    const w = await world();
    const preview = (await w.t.query(api.profiles.get, { id: w.sample }))!.photoUrls[0];
    process.env.IMAGE_SIGNING_SECRET = "a-completely-different-secret-value";
    try {
      expect((await fetchImage(w.t, preview)).status).toBe(403);
    } finally {
      process.env.IMAGE_SIGNING_SECRET = "test-image-signing-secret-0123456789";
    }
  });

  test("unpublishing, withdrawing photo consent or removing the photo revokes access", async () => {
    const w = await world();
    const preview = (await w.t.query(api.profiles.get, { id: w.sample }))!.photoUrls[0];
    await w.admin.as.mutation(api.adminProfiles.setPublication, { id: w.sample, status: "hidden" });
    expect((await fetchImage(w.t, preview)).status).toBe(404);

    const vipPreview = (await w.members.VIP.as.query(api.profiles.get, { id: w.profiles.VIP }))!.photoUrls[0];
    await w.t.run(async (ctx) => {
      const c = await ctx.db.query("privateContacts").withIndex("by_profile", (q) => q.eq("profileId", w.profiles.VIP)).unique();
      await ctx.db.patch(c!._id, { photoConsent: false });
    });
    expect((await fetchImage(w.t, vipPreview)).status).toBe(404);

    const staffUrl = (await w.admin.as.query(api.adminProfiles.get, { id: w.profiles.VVIP, bucket: bucket() }))!.photos[0].url!;
    await w.admin.as.mutation(api.adminProfiles.removePhoto, { id: w.profiles.VVIP, storageId: w.photos.VVIP.original });
    expect((await fetchImage(w.t, staffUrl)).status).toBe(404);
  });

  test("staff originals need profiles.write; moderators only reach blurred derivatives", async () => {
    const w = await world();
    const mod = await createUser(w.t, { email: "mod@test.local", role: "moderator" });
    const adminView = await w.admin.as.query(api.adminProfiles.get, { id: w.profiles.VVIP, bucket: bucket() });
    const original = await fetchImage(w.t, adminView!.photos[0].url!);
    expect(original.status).toBe(200);
    expect(original.headers.get("cache-control")).toMatch(/^private/);

    const modView = await mod.as.query(api.adminProfiles.get, { id: w.profiles.VVIP, bucket: bucket() });
    expect(modView!.photos[0].url).toBeNull();
    expect((await fetchImage(w.t, modView!.photos[0].blurredUrl!)).status).toBe(200);
    const forged = await signImageGrant({ kind: "s", userId: mod.id, profileId: w.profiles.VVIP, storageId: w.photos.VVIP.original, expiresAt: Date.now() + 60_000 });
    expect((await fetchImage(w.t, imageUrl(forged))).status).toBe(404);
    // A customer can't use a staff token either, even if one were minted for them.
    const customerStaff = await signImageGrant({ kind: "s", userId: w.members.SUPER_VVIP.id, profileId: w.profiles.VIP, storageId: w.photos.VIP.original, expiresAt: Date.now() + 60_000 });
    expect((await fetchImage(w.t, imageUrl(customerStaff))).status).toBe(404);
  });

  test("no API response ever contains a storage id or a raw storage URL", async () => {
    const w = await world();
    const member = w.members.SUPER_VVIP.as;
    await member.mutation(api.unlocks.unlock, { profileId: w.profiles.VVIP });
    await member.mutation(api.favorites.toggle, { profileId: w.profiles.VVIP });
    const files = Object.values(w.photos).flatMap((p) => [p.original, p.blurred]).concat(w.samplePhoto.original, w.samplePhoto.blurred);
    const responses = [
      await w.t.query(api.profiles.featured, {}),
      await w.t.query(api.profiles.get, { id: w.sample }),
      await w.t.query(api.profiles.discover, { paginationOpts: { numItems: 20, cursor: null } }),
      await member.query(api.profiles.discover, { paginationOpts: { numItems: 20, cursor: null } }),
      await member.query(api.profiles.get, { id: w.profiles.VVIP }),
      await member.query(api.unlocks.statusForProfile, { profileId: w.profiles.VVIP }),
      await member.query(api.unlocks.myUnlocks, {}),
      await member.query(api.favorites.mine, {}),
    ];
    const json = JSON.stringify(responses);
    for (const id of files) {
      expect(json).not.toContain(id);
      expect(json).not.toContain((await rawStorageUrl(w.t, id))!);
    }
  });
});
