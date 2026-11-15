import type { Doc } from "../_generated/dataModel";
import type { QueryCtx } from "../_generated/server";
import { ageFromDob, MIN_AGE } from "./dates";
import { previewImageUrl } from "./imageTokens";
import { isPublishable } from "./photos";
import { DEFAULT_CATEGORY, parseTier, type MembershipTier } from "./tiers";
import type { ListPlacement } from "./validators";

/** The admin pin encoded in `listRank`: positive = top, negative = bottom, 0/unset = none. */
export function placementOf(p: Pick<Doc<"profiles">, "listRank">): ListPlacement {
  const rank = p.listRank ?? 0;
  return rank > 0 ? "top" : rank < 0 ? "bottom" : "none";
}

/**
 * The `listRank` for a pin set at `now`. Discovery reads profiles in descending
 * `listRank` order, so the latest top pin comes first and the latest bottom pin last.
 */
export function listRankFor(placement: ListPlacement, now: number) {
  return placement === "top" ? now : placement === "bottom" ? -now : 0;
}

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
    // Face-blurred derivatives. Members whose tier covers the category get the
    // unblurred originals separately, from `images.originals`.
    photoUrls,
    verified: p.verificationStatus === "verified",
    featured: p.featured,
    publishedAt: p.publishedAt ?? p.createdAt,
  };
}
export type PublicProfile = Awaited<ReturnType<typeof toPublicProfile>>;

/**
 * Signed preview URLs of the server-made face-blurred derivatives, in display
 * order. Photos still processing for the first time, or quarantined, are left
 * out (see `isPublishable`). Never returns a storage URL or an original.
 */
export async function publicPhotoUrls(_ctx: QueryCtx, p: Doc<"profiles">, limit = p.photos.length): Promise<string[]> {
  const blurred = p.photos.filter(isPublishable).map((ph) => ph.blurredStorageId).slice(0, limit);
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
  return !!p && p.publicationStatus === "published" && ageFromDob(p.dateOfBirth) >= MIN_AGE;
}
