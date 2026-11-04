import type { Doc } from "../_generated/dataModel";
import type { QueryCtx } from "../_generated/server";
import { ageFromDob } from "./dates";
import { previewImageUrl } from "./imageTokens";
import { DEFAULT_CATEGORY, parseTier, type MembershipTier } from "./tiers";

/**
 * The profile's membership category. Rows saved before categories existed fall
 * back to their legacy plan-code tier; an unrecognised legacy code is treated
 * as the highest category so it fails closed.
 */
export function categoryOf(p: Doc<"profiles">): MembershipTier {
  if (p.category) return p.category;
  if (p.tier === undefined) return DEFAULT_CATEGORY;
  return parseTier(p.tier) ?? "SUPER_VVIP";
}

/**
 * The ONLY shape in which a profile leaves the backend to customers.
 * Whitelist fields explicitly — never spread the document.
 */
export async function toPublicProfile(ctx: QueryCtx, p: Doc<"profiles">) {
  const photoUrls = await publicPhotoUrls(ctx, p);
  return {
    _id: p._id,
    displayName: p.displayName,
    age: ageFromDob(p.dateOfBirth),
    gender: p.gender ?? null,
    city: p.city,
    approximateLocation: p.approximateLocation ?? null,
    bio: p.bio,
    interests: p.interests,
    languages: p.languages,
    datingIntentions: p.datingIntentions,
    category: categoryOf(p),
    // Face-blurred previews. Members whose plan covers the category get the
    // originals separately, from `images.originals`.
    photoUrls,
    verified: p.verificationStatus === "verified",
    featured: p.featured,
    publishedAt: p.publishedAt ?? p.createdAt,
  };
}
export type PublicProfile = Awaited<ReturnType<typeof toPublicProfile>>;

/**
 * Signed preview URLs of the face-blurred copies, in display order. A photo
 * that has not been blurred yet is left out. Never returns a storage URL.
 */
export async function publicPhotoUrls(_ctx: QueryCtx, p: Doc<"profiles">, limit = p.photos.length) {
  const blurred = p.photos.flatMap((ph) => (ph.blurredStorageId ? [ph.blurredStorageId] : [])).slice(0, limit);
  return await Promise.all(blurred.map((id) => previewImageUrl(p._id, id)));
}

export function buildSearchText(p: {
  displayName: string;
  city: string;
  bio: string;
  interests: string[];
  languages: string[];
  approximateLocation?: string;
}) {
  return [p.displayName, p.city, p.approximateLocation ?? "", p.bio, ...p.interests, ...p.languages]
    .join(" ")
    .toLowerCase();
}

export function isPubliclyVisible(p: Doc<"profiles"> | null): p is Doc<"profiles"> {
  return !!p && p.publicationStatus === "published" && ageFromDob(p.dateOfBirth) >= 18;
}
