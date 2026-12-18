import { v } from "convex/values";
import { internal } from "./_generated/api";
import type { Id } from "./_generated/dataModel";
import { httpAction, internalQuery, query, type QueryCtx } from "./_generated/server";
import { canAccessPremium, getAccess, getMemberAccess } from "./lib/access";
import { expiringTokenDeadline, memberOriginalUrl, staffImageUrl, verifyImageToken } from "./lib/imageTokens";
import { getViewer, hasPermission } from "./lib/permissions";
import { isPublishable } from "./lib/photos";
import { isPubliclyVisible } from "./lib/profiles";
import { ORIGINAL_WINDOW_MS, PREVIEW_WINDOW_MS, presignedGetUrl, r2Config } from "./lib/r2";

/**
 * Protected profile images.
 *
 *  - Everyone gets the server-made face-blurred derivatives ("p" preview
 *    tokens, in `toPublicProfile`).
 *  - `originals` (query) mints short-lived signed URLs of the unblurred
 *    originals for members whose active membership covers the profile's
 *    category ("o" tokens), and for admins ("s" tokens). Everyone else gets
 *    nothing and keeps the blurred previews.
 *  - `serve` (HTTP GET /img?t=...) verifies the token's signature and expiry,
 *    then re-authorizes against the live database (`authorize`): expired or
 *    downgraded memberships, unpublished profiles, withdrawn consent, removed
 *    or quarantined photos are refused immediately, even with a previously
 *    valid URL.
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
 * may see unblurred: members whose active tier covers the profile's category,
 * and admins. Only photos customers can already see (`isPublishable`) are
 * included, in display order. `bucket` is a client time bucket (changes every
 * 5 minutes) so cached results refresh before their URLs expire; the expiry
 * itself uses the server clock.
 */
export const originals = query({
  args: {
    profileIds: v.array(v.string()),
    bucket: v.number(),
    // Only each profile's main photo (for cards and grids).
    mainOnly: v.optional(v.boolean()),
  },
  handler: async (ctx, args): Promise<Record<string, string[]>> => {
    const viewer = await getViewer(ctx);
    if (!viewer) return {};
    const access = await getAccess(ctx, viewer);
    // Moderators browse with blurred previews only.
    if (access.staff && !hasPermission(viewer, "profiles.write")) return {};
    if (!access.staff && !access.tier) return {};
    const expiresAt = expiringTokenDeadline();
    const out: Record<string, string[]> = {};
    const max = args.mainOnly ? MAX_PROFILES.main : MAX_PROFILES.all;
    for (const raw of args.profileIds.slice(0, max)) {
      const id = ctx.db.normalizeId("profiles", raw);
      if (!id || out[id]) continue;
      const p = await ctx.db.get(id);
      if (!isPubliclyVisible(p) || !canAccessPremium(access, p)) continue;
      if (!(await photoConsentGranted(ctx, p._id))) continue;
      const visible = p.photos.filter(isPublishable);
      const photos = args.mainOnly ? visible.slice(0, 1) : visible;
      if (photos.length === 0) continue;
      out[id] = await Promise.all(
        photos.map((ph) =>
          access.staff
            ? staffImageUrl(viewer._id, p._id, ph.storageId, expiresAt)
            : memberOriginalUrl(viewer._id, p._id, ph.storageId, expiresAt),
        ),
      );
    }
    return out;
  },
});

/**
 * Live authorization for one image request. Returns the storage id to serve,
 * or null when the request must be refused.
 */
const authorizeArgs = {
  kind: v.union(v.literal("p"), v.literal("o"), v.literal("s")),
  profileId: v.string(),
  storageId: v.string(),
  userId: v.optional(v.string()),
};

export const authorize = internalQuery({
  args: authorizeArgs,
  handler: (ctx, a) => authorizeGrant(ctx, a),
});

/**
 * `authorize`, plus whether the file has been copied to Cloudflare R2, in one
 * query so each image request costs a single database round trip.
 */
export const resolve = internalQuery({
  args: authorizeArgs,
  handler: async (ctx, a): Promise<{ storageId: Id<"_storage">; inR2: boolean } | null> => {
    const storageId = await authorizeGrant(ctx, a);
    if (!storageId) return null;
    const copy = await ctx.db
      .query("r2Files")
      .withIndex("by_storage", (q) => q.eq("storageId", storageId))
      .first();
    return { storageId, inR2: !!copy };
  },
});

async function authorizeGrant(
  ctx: QueryCtx,
  a: { kind: "p" | "o" | "s"; profileId: string; storageId: string; userId?: string },
): Promise<Id<"_storage"> | null> {
  const profileId = ctx.db.normalizeId("profiles", a.profileId);
  const storageId = ctx.db.system.normalizeId("_storage", a.storageId);
  if (!profileId || !storageId) return null;
  const p = await ctx.db.get(profileId);
  if (!p) return null;

  if (a.kind === "p") {
    // Public preview: only while the profile is public and the file is a live, server-made
    // blurred derivative (never an original, a quarantined photo or a replaced derivative).
    if (!isPubliclyVisible(p) || !p.photos.some((ph) => isPublishable(ph) && ph.blurredStorageId === storageId)) return null;
    return (await photoConsentGranted(ctx, p._id)) ? storageId : null;
  }

  const userId = a.userId ? ctx.db.normalizeId("users", a.userId) : null;
  const user = userId ? await ctx.db.get(userId) : null;
  if (!user || (user.status ?? "active") !== "active") return null;

  if (a.kind === "o") {
    // Member original: a photo customers can see, profile public, consent intact,
    // and an active membership whose tier covers the profile's category.
    if (!p.photos.some((ph) => isPublishable(ph) && ph.storageId === storageId)) return null;
    if (!isPubliclyVisible(p) || !(await photoConsentGranted(ctx, p._id))) return null;
    return canAccessPremium(await getMemberAccess(ctx, user), p) ? storageId : null;
  }

  // Staff: originals need profiles.write (admins); blurred derivatives any staff role.
  if (p.photos.some((ph) => ph.storageId === storageId)) return hasPermission(user, "profiles.write") ? storageId : null;
  if (p.photos.some((ph) => ph.blurredStorageId === storageId)) return hasPermission(user, "profiles.read") ? storageId : null;
  return null;
}

const BASE_HEADERS: Record<string, string> = {
  "X-Content-Type-Options": "nosniff",
  "Content-Security-Policy": "default-src 'none'",
  "Referrer-Policy": "no-referrer",
  // Needed so the site (another origin) can embed the image. The token is the credential.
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
  // Inquiry attachment tokens are only valid on /inquiry-attachment.
  if (!grant || grant.kind === "a") return deny(403);

  const resolved = await ctx.runQuery(internal.images.resolve, {
    kind: grant.kind,
    profileId: grant.profileId,
    storageId: grant.storageId,
    userId: grant.kind === "p" ? undefined : grant.userId,
  });
  if (!resolved) return deny(404);
  const { storageId } = resolved;

  // Copied to Cloudflare R2: redirect to a presigned URL so R2 sends the bytes, not Convex.
  // The redirect itself is cached no longer than the presigned URL's own signing window.
  const r2 = resolved.inR2 ? r2Config() : null;
  if (r2) {
    const preview = grant.kind === "p";
    const windowMs = preview ? PREVIEW_WINDOW_MS : ORIGINAL_WINDOW_MS;
    const location = await presignedGetUrl(r2, storageId, windowMs);
    const untilWindowEnd = Math.floor((windowMs - (Date.now() % windowMs)) / 1000);
    const tokenLeft = grant.kind === "p" ? Infinity : Math.max(0, Math.floor((grant.expiresAt - Date.now()) / 1000));
    const maxAge = Math.min(untilWindowEnd, preview ? 300 : 600, tokenLeft);
    return new Response(null, {
      status: 302,
      headers: {
        ...BASE_HEADERS,
        Location: location,
        "Cache-Control": `${preview ? "public" : "private"}, max-age=${maxAge}`,
        ...(preview ? {} : { "X-Robots-Tag": "noindex, noimageindex" }),
      },
    });
  }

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
