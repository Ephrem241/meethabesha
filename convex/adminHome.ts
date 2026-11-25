import { ConvexError, v } from "convex/values";
import type { Doc, Id } from "./_generated/dataModel";
import { mutation, query, type QueryCtx } from "./_generated/server";
import { logAudit } from "./lib/audit";
import { ageFromDob } from "./lib/dates";
import { getHomeProfileIds, HOME_PROFILE_LIMIT, HOME_PROFILE_MAX, HOME_PROFILES_KEY, homeProfiles } from "./lib/homeProfiles";
import { expiringTokenDeadline, staffImageUrl } from "./lib/imageTokens";
import { requirePermission } from "./lib/permissions";
import { isPublishable } from "./lib/photos";
import { isPubliclyVisible } from "./lib/profiles";

/**
 * Admin control of the home page "Sample profiles" section. Admins pick any
 * number of profiles (up to HOME_PROFILE_MAX) and their order, and all of them
 * show; with fewer than six picks the rest fill automatically (free samples,
 * then the newest published profiles). See lib/homeProfiles.ts.
 */

async function card(ctx: QueryCtx, viewerId: Id<"users">, p: Doc<"profiles">, bucket: number | undefined) {
  const thumb = p.photos.find((ph) => ph.blurredStorageId)?.blurredStorageId;
  return {
    _id: p._id,
    displayName: p.displayName,
    age: ageFromDob(p.dateOfBirth),
    city: p.city,
    featured: p.featured,
    publicationStatus: p.publicationStatus,
    // Why a chosen profile would not show: not published, or no ready blurred photo yet.
    published: isPubliclyVisible(p),
    hasPreview: p.photos.some(isPublishable),
    photoUrl: thumb && bucket !== undefined ? await staffImageUrl(viewerId, p._id, thumb, expiringTokenDeadline()) : null,
  };
}

export const get = query({
  args: {
    // Client time bucket for signed thumbnail URLs (see lib/imageTokens.ts).
    bucket: v.optional(v.number()),
  },
  handler: async (ctx, args) => {
    const viewer = await requirePermission(ctx, "profiles.read");
    const chosen: Awaited<ReturnType<typeof card>>[] = [];
    for (const id of await getHomeProfileIds(ctx)) {
      const p = await ctx.db.get(id);
      if (p) chosen.push(await card(ctx, viewer._id, p, args.bucket));
    }
    const showing = await Promise.all(
      (await homeProfiles(ctx)).map(async ({ profile, isChosen, isSample }) => ({
        ...(await card(ctx, viewer._id, profile, args.bucket)),
        isChosen,
        isSample,
      })),
    );
    return { fill: HOME_PROFILE_LIMIT, limit: HOME_PROFILE_MAX, chosen, showing };
  },
});

/** Replaces the home page profiles (in display order). An empty list goes back to automatic. */
export const setProfiles = mutation({
  args: { ids: v.array(v.id("profiles")) },
  handler: async (ctx, args) => {
    const admin = await requirePermission(ctx, "profiles.write");
    if (new Set(args.ids).size !== args.ids.length) throw new ConvexError("A profile can only be on the home page once.");
    if (args.ids.length > HOME_PROFILE_MAX) throw new ConvexError(`You can pick at most ${HOME_PROFILE_MAX} profiles for the home page.`);
    for (const id of args.ids) {
      const p = await ctx.db.get(id);
      if (!p) throw new ConvexError("Profile not found.");
      const name = p.displayName;
      if (!isPubliclyVisible(p)) throw new ConvexError(`${name} is not published, so it can't be shown on the home page.`);
    }
    const now = Date.now();
    const row = await ctx.db.query("settings").withIndex("by_key", (q) => q.eq("key", HOME_PROFILES_KEY)).unique();
    if (row) await ctx.db.patch(row._id, { value: args.ids, updatedAt: now, updatedBy: admin._id });
    else await ctx.db.insert("settings", { key: HOME_PROFILES_KEY, value: args.ids, updatedAt: now, updatedBy: admin._id });
    await logAudit(ctx, { adminId: admin._id, action: "home.profiles_changed", targetType: "settings", metadata: { profileIds: args.ids } });
  },
});
