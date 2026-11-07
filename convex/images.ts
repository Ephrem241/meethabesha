import { v } from "convex/values";
import { internal } from "./_generated/api";
import type { Id } from "./_generated/dataModel";
import { httpAction, internalQuery, type QueryCtx } from "./_generated/server";
import { verifyImageToken } from "./lib/imageTokens";
import { hasPermission } from "./lib/permissions";
import { isPublishable } from "./lib/photos";
import { isPubliclyVisible } from "./lib/profiles";

/**
 * Protected profile images, served by `serve` (HTTP GET /img?t=...).
 *
 * Customers, at every membership level, only ever receive the server-made
 * face-blurred derivative of a photo ("p" preview tokens). Private originals
 * are only served to staff with profiles.write ("s" tokens, admin panel).
 * There is no token kind or query that gives a customer an original.
 *
 * Every request verifies the token's signature (and expiry for staff tokens),
 * then re-authorizes against the live database (`authorize`): unpublished
 * profiles, withdrawn consent, removed or quarantined photos are refused
 * immediately, even with a previously valid URL.
 */

async function photoConsentGranted(ctx: QueryCtx, profileId: Id<"profiles">) {
  const c = await ctx.db
    .query("privateContacts")
    .withIndex("by_profile", (q) => q.eq("profileId", profileId))
    .unique();
  return !!c && c.photoConsent;
}

/**
 * Live authorization for one image request. Returns the storage id to serve,
 * or null when the request must be refused.
 */
export const authorize = internalQuery({
  args: {
    kind: v.union(v.literal("p"), v.literal("s")),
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
      // Public preview: only while the profile is public and the file is a live, server-made
      // blurred derivative (never an original, a quarantined photo or a replaced derivative).
      if (!isPubliclyVisible(p) || !p.photos.some((ph) => isPublishable(ph) && ph.blurredStorageId === storageId)) return null;
      return (await photoConsentGranted(ctx, p._id)) ? storageId : null;
    }

    const userId = a.userId ? ctx.db.normalizeId("users", a.userId) : null;
    const user = userId ? await ctx.db.get(userId) : null;
    if (!user || (user.status ?? "active") !== "active") return null;

    // Staff: originals need profiles.write (admins); blurred derivatives any staff role.
    if (p.photos.some((ph) => ph.storageId === storageId)) return hasPermission(user, "profiles.write") ? storageId : null;
    if (p.photos.some((ph) => ph.blurredStorageId === storageId)) return hasPermission(user, "profiles.read") ? storageId : null;
    return null;
  },
});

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
