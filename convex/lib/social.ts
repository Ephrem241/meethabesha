import { ConvexError, type Infer } from "convex/values";
import type { Doc, Id } from "../_generated/dataModel";
import type { MutationCtx } from "../_generated/server";
import { canViewProfile, getAccess } from "./access";
import { isPubliclyVisible } from "./profiles";
import { enforceRateLimit } from "./rateLimit";
import type { Channel, reportReason } from "./validators";

/**
 * Favorites, blocks and reports: one implementation for the website, the
 * Telegram bot and the Mini App.
 */

/** Saving a favorite needs the same access as viewing the profile page. Returns the new state. */
export async function toggleFavorite(ctx: MutationCtx, user: Doc<"users">, profileId: Id<"profiles">) {
  const existing = await ctx.db
    .query("favorites")
    .withIndex("by_user_profile", (q) => q.eq("userId", user._id).eq("profileId", profileId))
    .first();
  if (existing) {
    await ctx.db.delete(existing._id);
    return false;
  }
  const p = await ctx.db.get(profileId);
  if (!isPubliclyVisible(p) || !(await canViewProfile(ctx, await getAccess(ctx, user), p)))
    throw new ConvexError("This profile is not available.");
  const count = (await ctx.db.query("favorites").withIndex("by_user", (q) => q.eq("userId", user._id)).take(501)).length;
  if (count >= 500) throw new ConvexError("You can save up to 500 favorites.");
  await ctx.db.insert("favorites", { userId: user._id, profileId, createdAt: Date.now() });
  return true;
}

/** Blocks (or unblocks) a profile for this user. Returns the new state. */
export async function toggleBlock(ctx: MutationCtx, user: Doc<"users">, profileId: Id<"profiles">) {
  const existing = await ctx.db
    .query("blocks")
    .withIndex("by_user_profile", (q) => q.eq("userId", user._id).eq("profileId", profileId))
    .first();
  if (existing) {
    await ctx.db.delete(existing._id);
    return false;
  }
  if (!(await ctx.db.get(profileId))) throw new ConvexError("Profile not found.");
  await ctx.db.insert("blocks", { userId: user._id, profileId, createdAt: Date.now() });
  return true;
}

export async function createReport(
  ctx: MutationCtx,
  user: Doc<"users">,
  args: { profileId: Id<"profiles">; reason: Infer<typeof reportReason>; description?: string },
  source: Channel,
) {
  await enforceRateLimit(ctx, `report:${user._id}`, { max: 10, windowMs: 24 * 60 * 60 * 1000 });
  const p = await ctx.db.get(args.profileId);
  if (!p) throw new ConvexError("Profile not found.");
  const dup = (await ctx.db.query("reports").withIndex("by_reporter", (q) => q.eq("reporterId", user._id)).collect()).find(
    (r) => r.profileId === args.profileId && (r.status === "open" || r.status === "reviewing"),
  );
  if (dup) throw new ConvexError({ code: "DUPLICATE_REPORT", message: "You already have an open report for this profile." });
  await ctx.db.insert("reports", {
    reporterId: user._id,
    profileId: args.profileId,
    reason: args.reason,
    description: args.description?.trim().slice(0, 1000) || undefined,
    status: "open",
    source,
    createdAt: Date.now(),
  });
}
