import { ConvexError, v } from "convex/values";
import { mutation, query } from "./_generated/server";
import { canViewProfile, getAccess } from "./lib/access";
// Saving a favorite needs the same access as viewing the profile page.
import { getViewer, requireUser } from "./lib/permissions";
import { isPubliclyVisible, toPublicProfile } from "./lib/profiles";

export const toggle = mutation({
  args: { profileId: v.id("profiles") },
  handler: async (ctx, args) => {
    const user = await requireUser(ctx);
    const existing = await ctx.db
      .query("favorites")
      .withIndex("by_user_profile", (q) => q.eq("userId", user._id).eq("profileId", args.profileId))
      .first();
    if (existing) {
      await ctx.db.delete(existing._id);
      return false;
    }
    const p = await ctx.db.get(args.profileId);
    if (!isPubliclyVisible(p) || !(await canViewProfile(ctx, await getAccess(ctx, user), p)))
      throw new ConvexError("This profile is not available.");
    const count = (await ctx.db.query("favorites").withIndex("by_user", (q) => q.eq("userId", user._id)).take(501)).length;
    if (count >= 500) throw new ConvexError("You can save up to 500 favorites.");
    await ctx.db.insert("favorites", { userId: user._id, profileId: args.profileId, createdAt: Date.now() });
    return true;
  },
});

export const myIds = query({
  args: {},
  handler: async (ctx) => {
    const viewer = await getViewer(ctx);
    if (!viewer) return [];
    const rows = await ctx.db.query("favorites").withIndex("by_user", (q) => q.eq("userId", viewer._id)).take(500);
    return rows.map((r) => r.profileId);
  },
});

export const mine = query({
  args: {},
  handler: async (ctx) => {
    const user = await requireUser(ctx);
    const rows = await ctx.db.query("favorites").withIndex("by_user", (q) => q.eq("userId", user._id)).order("desc").take(500);
    const access = await getAccess(ctx, user);
    const profiles = (await Promise.all(rows.map((r) => ctx.db.get(r.profileId)))).filter(isPubliclyVisible);
    // Favorites outside the viewer's current membership stay saved but aren't shown.
    const allowed = await Promise.all(profiles.map((p) => canViewProfile(ctx, access, p)));
    return await Promise.all(profiles.filter((_, i) => allowed[i]).map((p) => toPublicProfile(ctx, p)));
  },
});
