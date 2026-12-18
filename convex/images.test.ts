import { describe, expect, test } from "vitest";
import { api } from "./_generated/api";
import type { Id } from "./_generated/dataModel";
import { imageUrl, signImageGrant, verifyImageToken, type ImageGrant } from "./lib/imageTokens";
import { MEMBERSHIP_TIERS, type MembershipTier } from "./lib/tiers";
import {
  addPhotoPair,
  createUser,
  decodeImageUrl,
  expireSubscriptions,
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
 * Direct image access. Profile data only carries the server-made face-blurred
 * derivative. Unblurred originals are reachable only by members whose active
 * tier covers the profile (images.originals, "o" tokens) and by staff with
 * profiles.write, through short-lived signed URLs re-authorized on every
 * request.
 */

const bucket = () => Math.floor(Date.now() / 300_000);

function signMemberOriginal(g: { userId: string; profileId: string; storageId: string; expiresAt: number }) {
  return signImageGrant({ kind: "o", ...g } satisfies ImageGrant);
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
  test("profile data only carries blurred derivatives, never originals", async () => {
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

  test("members get unblurred originals exactly for the categories their tier covers", async () => {
    const w = await world();
    const covers: Record<MembershipTier, MembershipTier[]> = {
      VIP: ["VIP"],
      VVIP: ["VIP", "VVIP"],
      SUPER_VVIP: ["VIP", "VVIP", "SUPER_VVIP"],
    };
    const ids = [...MEMBERSHIP_TIERS.map((c) => w.profiles[c]), w.sample];
    for (const tier of MEMBERSHIP_TIERS) {
      const out = await w.members[tier].as.query(api.images.originals, { profileIds: ids, bucket: bucket(), mainOnly: false });
      expect(Object.keys(out).sort(), tier).toEqual(
        [...covers[tier].map((c) => w.profiles[c]), ...(tier === "SUPER_VVIP" ? [w.sample] : [])].sort(),
      );
      for (const c of covers[tier]) {
        const [url] = out[w.profiles[c]];
        expect(decodeImageUrl(url).kind).toBe("o");
        const res = await fetchImage(w.t, url);
        expect(res.status, `${tier} → ${c}`).toBe(200);
        expect(res.headers.get("cache-control")).toMatch(/^private/);
        expect(await bodyBytes(res)).toEqual(await storedBytes(w.t, w.photos[c].original));
      }
    }
  });

  test("visitors, free users and uncovered tiers get no originals, and forged member tokens are refused", async () => {
    const w = await world();
    const free = await createUser(w.t, { email: "free@test.local" });
    const ids = MEMBERSHIP_TIERS.map((c) => w.profiles[c]);
    expect(await w.t.query(api.images.originals, { profileIds: ids, bucket: bucket() })).toEqual({});
    expect(await free.as.query(api.images.originals, { profileIds: ids, bucket: bucket() })).toEqual({});

    // A correctly signed "o" token still fails when the membership doesn't cover the category.
    const vipOnSuper = await signMemberOriginal({ userId: w.members.VIP.id, profileId: w.profiles.SUPER_VVIP, storageId: w.photos.SUPER_VVIP.original, expiresAt: Date.now() + 60_000 });
    expect((await fetchImage(w.t, imageUrl(vipOnSuper))).status).toBe(404);
    const freeToken = await signMemberOriginal({ userId: free.id, profileId: w.profiles.VIP, storageId: w.photos.VIP.original, expiresAt: Date.now() + 60_000 });
    expect((await fetchImage(w.t, imageUrl(freeToken))).status).toBe(404);
    // Expired "o" tokens are rejected before any database check.
    const expired = await signMemberOriginal({ userId: w.members.VIP.id, profileId: w.profiles.VIP, storageId: w.photos.VIP.original, expiresAt: Date.now() - 1 });
    expect(await verifyImageToken(expired)).toBeNull();
    expect((await fetchImage(w.t, imageUrl(expired))).status).toBe(403);
  });

  test("a member original stops working once the membership ends, the photo is quarantined or consent is withdrawn", async () => {
    const w = await world();
    const get = async (tier: MembershipTier, c: MembershipTier) =>
      (await w.members[tier].as.query(api.images.originals, { profileIds: [w.profiles[c]], bucket: bucket() }))[w.profiles[c]][0];

    const vipUrl = await get("VIP", "VIP");
    expect((await fetchImage(w.t, vipUrl)).status).toBe(200);
    await expireSubscriptions(w.t, w.members.VIP.id);
    expect((await fetchImage(w.t, vipUrl)).status).toBe(404);
    expect(await w.members.VIP.as.query(api.images.originals, { profileIds: [w.profiles.VIP], bucket: bucket() })).toEqual({});

    const vvipUrl = await get("VVIP", "VVIP");
    const { original, blurred } = w.photos.VVIP;
    await setPhotos(w.t, w.profiles.VVIP, [{ storageId: original, blurredStorageId: blurred, status: "needs_review", attempt: 1 }]);
    expect((await fetchImage(w.t, vvipUrl)).status).toBe(404);
    expect(await w.members.VVIP.as.query(api.images.originals, { profileIds: [w.profiles.VVIP], bucket: bucket() })).toEqual({});

    const superUrl = await get("SUPER_VVIP", "SUPER_VVIP");
    await w.t.run(async (ctx) => {
      const c = await ctx.db.query("privateContacts").withIndex("by_profile", (q) => q.eq("profileId", w.profiles.SUPER_VVIP)).unique();
      await ctx.db.patch(c!._id, { photoConsent: false });
    });
    expect((await fetchImage(w.t, superUrl)).status).toBe(404);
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

describe("Cloudflare R2 delivery", () => {
  const R2_ENV = { R2_ACCOUNT_ID: "acct123", R2_ACCESS_KEY_ID: "AKIDTEST", R2_SECRET_ACCESS_KEY: "secret-test", R2_BUCKET: "photos" };
  function withR2<T>(fn: () => Promise<T>) {
    Object.assign(process.env, R2_ENV);
    return fn().finally(() => {
      for (const k of Object.keys(R2_ENV)) delete process.env[k];
    });
  }
  async function markCopied(t: T, ids: Id<"_storage">[]) {
    await t.run(async (ctx) => {
      for (const storageId of ids) await ctx.db.insert("r2Files", { storageId, contentType: "image/jpeg", copiedAt: Date.now() });
    });
  }

  test("presigned URLs are stable within a window and change after it", async () => {
    const { presignedGetUrl, PREVIEW_WINDOW_MS } = await import("./lib/r2");
    const c = { accountId: "acct123", accessKeyId: "AKIDTEST", secretAccessKey: "secret-test", bucket: "photos" };
    const t0 = 1_800_000_000_000 - (1_800_000_000_000 % PREVIEW_WINDOW_MS);
    const a = await presignedGetUrl(c, "abc", PREVIEW_WINDOW_MS, t0 + 1000);
    const b = await presignedGetUrl(c, "abc", PREVIEW_WINDOW_MS, t0 + PREVIEW_WINDOW_MS - 1000);
    const next = await presignedGetUrl(c, "abc", PREVIEW_WINDOW_MS, t0 + PREVIEW_WINDOW_MS + 1000);
    expect(a).toBe(b);
    expect(next).not.toBe(a);
    const u = new URL(a);
    expect(u.host).toBe("acct123.r2.cloudflarestorage.com");
    expect(u.pathname).toBe("/photos/abc");
    expect(u.searchParams.get("X-Amz-Expires")).toBe("7200");
    expect(u.searchParams.get("X-Amz-Signature")).toMatch(/^[0-9a-f]{64}$/);
  });

  test("copied previews redirect to R2; files not yet copied still stream from Convex", () =>
    withR2(async () => {
      const w = await world();
      const sample = await w.t.query(api.profiles.get, { id: w.sample });
      const url = sample!.photoUrls[0];

      const streamed = await fetchImage(w.t, url);
      expect(streamed.status).toBe(200);
      expect(await bodyBytes(streamed)).toEqual(await storedBytes(w.t, w.samplePhoto.blurred));

      await markCopied(w.t, [w.samplePhoto.blurred, w.samplePhoto.original]);
      const res = await fetchImage(w.t, url);
      expect(res.status).toBe(302);
      expect(res.headers.get("cache-control")).toMatch(/^public, max-age=\d+$/);
      const location = new URL(res.headers.get("location")!);
      expect(location.host).toBe("acct123.r2.cloudflarestorage.com");
      expect(location.pathname).toBe(`/photos/${w.samplePhoto.blurred}`);
    }));

  test("R2 copies don't bypass authorization: forged and revoked requests are still refused", () =>
    withR2(async () => {
      const w = await world();
      const ids = Object.values(w.photos).flatMap((p) => [p.original, p.blurred]);
      await markCopied(w.t, ids);
      for (const c of MEMBERSHIP_TIERS) {
        const forged = await signImageGrant({ kind: "p", profileId: w.profiles[c], storageId: w.photos[c].original });
        expect((await fetchImage(w.t, imageUrl(forged))).status).toBe(404);
      }
      // A member original redirects privately, and stops once the membership ends.
      const member = w.members.SUPER_VVIP;
      const res = await member.as.query(api.images.originals, { profileIds: [w.profiles.VIP], bucket: bucket() });
      const orig = res[w.profiles.VIP][0];
      const ok = await fetchImage(w.t, orig);
      expect(ok.status).toBe(302);
      expect(ok.headers.get("cache-control")).toMatch(/^private/);
      await expireSubscriptions(w.t, member.id);
      expect((await fetchImage(w.t, orig)).status).toBe(404);
    }));
});
