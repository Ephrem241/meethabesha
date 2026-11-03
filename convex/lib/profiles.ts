import type { Doc } from "../_generated/dataModel";
import type { QueryCtx } from "../_generated/server";
import { ageFromDob } from "./dates";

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
    photoUrls,
    verified: p.verificationStatus === "verified",
    featured: p.featured,
    publishedAt: p.publishedAt ?? p.createdAt,
  };
}
export type PublicProfile = Awaited<ReturnType<typeof toPublicProfile>>;

/**
 * URLs of the face-blurred copies, in display order. Customers never receive
 * an original: a photo that has not been blurred yet is simply left out.
 */
export async function publicPhotoUrls(ctx: QueryCtx, p: Doc<"profiles">, limit = p.photos.length) {
  const blurred = p.photos.flatMap((ph) => (ph.blurredStorageId ? [ph.blurredStorageId] : [])).slice(0, limit);
  return (await Promise.all(blurred.map((id) => ctx.storage.getUrl(id)))).filter((u): u is string => u !== null);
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
