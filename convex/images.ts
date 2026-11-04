import { v } from "convex/values";
import { internal } from "./_generated/api";
import type { Id } from "./_generated/dataModel";
import { httpAction, internalQuery, query, type QueryCtx } from "./_generated/server";
import { canAccessPremium, getAccess, getMemberAccess } from "./lib/access";
import { expiringTokenDeadline, originalImageUrl, verifyImageToken } from "./lib/imageTokens";
import { getViewer, hasPermission } from "./lib/permissions";
import { isPubliclyVisible } from "./lib/profiles";

/**
 * Protected profile images.
 *
 *  - `originals` (query) mints short-lived signed URLs for the private originals
 *    of profiles the viewer is authorized for. Everyone else gets nothing.
 *  - `serve` (HTTP GET /img?t=...) verifies the token signature and expiry, then
 *    re-authorizes against the live database (`authorize`) before streaming the
 *    file. Expired subscriptions, downgrades, unpublished profiles, withdrawn
 *    consent and removed photos are all refused immediately, even while a token
 *    is still within its lifetime.
 */

// Grids only need each profile's main photo, so they can ask for more profiles at once.
const MAX_PROFILES = { all: 20, main: 200 };

async function photoConsentGranted(ctx: QueryCtx, profileId: Id<"profiles">) {
  const c = await ctx.db
    .query("privateContacts")
    .withIndex("by_profile", (q) => q.eq("profileId", profileId))
    .unique();
  return !!c && c.photoConsent;
}

/**
 * Signed original-photo URLs, keyed by profile id, for the profiles the viewer
 * may see in full: members whose tier covers the profile's category, and admins.
 * `bucket` is a client time bucket (changes every 5 minutes) so cached results
 * are refreshed before their URLs expire; the expiry itself uses the server clock.
 */
export const originals = query({
  args: {
    profileIds: v.array(v.string()),
    bucket: v.number(),
    // Only each profile's main photo (for cards and grids).
    mainOnly: v.optional(v.boolean()),
  },
  handler: async (ctx, args) => {
    const viewer = await getViewer(ctx);
    if (!viewer) return {};
    const access = await getAccess(ctx, viewer);
    // Moderators browse with blurred previews only.
    if (access.staff && !hasPermission(viewer, "profiles.write")) return {};
    if (!access.staff && !access.tier) return {};
    const kind = access.staff ? "s" : "o";
    const expiresAt = expiringTokenDeadline();
    const out: Record<string, string[]> = {};
    const max = args.mainOnly ? MAX_PROFILES.main : MAX_PROFILES.all;
    for (const raw of args.profileIds.slice(0, max)) {
      const id = ctx.db.normalizeId("profiles", raw);
      if (!id || out[id]) continue;
      const p = await ctx.db.get(id);
      if (!isPubliclyVisible(p) || !canAccessPremium(access, p)) continue;
      if (!(await photoConsentGranted(ctx, p._id))) continue;
      const photos = args.mainOnly ? p.photos.slice(0, 1) : p.photos;
      out[id] = await Promise.all(photos.map((ph) => originalImageUrl(kind, viewer._id, p._id, ph.storageId, expiresAt)));
    }
    return out;
  },
});

/**
 * Live authorization for one image request. Returns the storage id to serve,
 * or null when the request must be refused.
 */
export const authorize = internalQuery({
  args: {
    kind: v.union(v.literal("p"), v.literal("o"), v.literal("s")),
    profileId: v.string(),
    storageId: v.string(),
    userId: v.optional(v.string()),
  },
  handler: async (ctx, a): Promise<Id<"_storage"> | null> => {
    const profileId = ctx.db.normalizeId("profiles", a.profileId);
    const storageId = ctx.db.system.normalizeId("_storage", a.storageId);
    if (!profileId || !storageId) return null;
    const p = await ctx.db.get(profileId);
    if (!p) return null;

    if (a.kind === "p") {
      // Public preview: only while the profile is public and the file is still its blurred copy.
      if (!isPubliclyVisible(p) || !p.photos.some((ph) => ph.blurredStorageId === storageId)) return null;
      return (await photoConsentGranted(ctx, p._id)) ? storageId : null;
    }

    const userId = a.userId ? ctx.db.normalizeId("users", a.userId) : null;
    const user = userId ? await ctx.db.get(userId) : null;
    if (!user || (user.status ?? "active") !== "active") return null;

    if (a.kind === "s") {
      // Staff: originals need profiles.write (admins); blurred copies any staff role.
      if (p.photos.some((ph) => ph.storageId === storageId)) return hasPermission(user, "profiles.write") ? storageId : null;
      if (p.photos.some((ph) => ph.blurredStorageId === storageId)) return hasPermission(user, "profiles.read") ? storageId : null;
      return null;
    }

    if (!p.photos.some((ph) => ph.storageId === storageId)) return null;
    // Member original: profile public, consent intact, and an active membership covering the category.
    if (!isPubliclyVisible(p) || !(await photoConsentGranted(ctx, p._id))) return null;
    const access = await getMemberAccess(ctx, user);
    return canAccessPremium(access, p) ? storageId : null;
  },
});

const BASE_HEADERS: Record<string, string> = {
  "X-Content-Type-Options": "nosniff",
  "Content-Security-Policy": "default-src 'none'",
  "Referrer-Policy": "no-referrer",
  // Needed so the site (another origin) can embed the image, and so admins'
  // browsers can download originals to re-blur them. The token is the credential.
  "Cross-Origin-Resource-Policy": "cross-origin",
  "Access-Control-Allow-Origin": "*",
};

function deny(status: 403 | 404 | 503) {
  return new Response(status === 503 ? "Unavailable" : "Not found", {
    status,
    headers: { ...BASE_HEADERS, "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "no-store" },
  });
}

export const serve = httpAction(async (ctx, req) => {
  const token = new URL(req.url).searchParams.get("t");
  let grant;
  try {
    grant = token ? await verifyImageToken(token) : null;
  } catch (err) {
    console.error("Image token verification unavailable", err instanceof Error ? err.message : "unknown");
    return deny(503);
  }
  if (!grant) return deny(403);

  const storageId = await ctx.runQuery(internal.images.authorize, {
    kind: grant.kind,
    profileId: grant.profileId,
    storageId: grant.storageId,
    userId: grant.kind === "p" ? undefined : grant.userId,
  });
  if (!storageId) return deny(404);
  const blob = await ctx.storage.get(storageId);
  if (!blob) return deny(404);

  const headers: Record<string, string> = {
    ...BASE_HEADERS,
    "Content-Type": blob.type || "application/octet-stream",
    "Content-Disposition": "inline",
  };
  if (grant.kind === "p") {
    // Short public cache so unpublishing or consent withdrawal takes effect quickly.
    headers["Cache-Control"] = "public, max-age=300";
  } else {
    const remaining = Math.max(0, Math.floor((grant.expiresAt - Date.now()) / 1000));
    headers["Cache-Control"] = `private, max-age=${Math.min(remaining, 600)}`;
    headers["X-Robots-Tag"] = "noindex, noimageindex";
  }
  return new Response(blob, { status: 200, headers });
});
