import type { Doc } from "../_generated/dataModel";
import type { QueryCtx } from "../_generated/server";
import { isStaff } from "./permissions";
import { isPubliclyVisible } from "./profiles";
import { getActiveSubscription } from "./subscriptions";

/**
 * Who may see which profile.
 *
 * - Up to SAMPLE_LIMIT featured profiles are free samples, visible to everyone.
 * - Every other profile belongs to a tier (a plan code). Members see the
 *   profiles of their own plan's tier, or every tier if the plan has the
 *   `allTiers` perk. Staff see everything.
 * - A profile the viewer has already unlocked stays visible to them.
 */
export const DEFAULT_TIER = "vip";
export const SAMPLE_LIMIT = 4;

export type Access = { all: boolean; tier: string | null };

export function tierOf(p: Doc<"profiles">) {
  return p.tier ?? DEFAULT_TIER;
}

export async function getAccess(ctx: QueryCtx, viewer: Doc<"users"> | null): Promise<Access> {
  if (!viewer) return { all: false, tier: null };
  if (isStaff(viewer)) return { all: true, tier: null };
  const sub = await getActiveSubscription(ctx, viewer._id);
  if (!sub) return { all: false, tier: null };
  const plan = await ctx.db.get(sub.planId);
  return { all: !!plan?.perks.allTiers, tier: sub.planCode };
}

/** True when the viewer has a plan (or staff role) that opens more than the samples. */
export function hasMembership(access: Access) {
  return access.all || access.tier !== null;
}

export function tierMatches(access: Access, p: Doc<"profiles">) {
  return access.all || (access.tier !== null && tierOf(p) === access.tier);
}

/** The free sample profiles, newest first. */
export async function getSampleProfiles(ctx: QueryCtx) {
  const rows = await ctx.db
    .query("profiles")
    .withIndex("by_publication_featured", (q) => q.eq("publicationStatus", "published").eq("featured", true))
    .order("desc")
    .take(SAMPLE_LIMIT * 3);
  return rows.filter(isPubliclyVisible).slice(0, SAMPLE_LIMIT);
}

export async function isSample(ctx: QueryCtx, p: Doc<"profiles">) {
  if (!p.featured) return false;
  return (await getSampleProfiles(ctx)).some((s) => s._id === p._id);
}

/** Whether `viewer` may see a publicly visible profile `p`. */
export async function canViewProfile(ctx: QueryCtx, viewer: Doc<"users"> | null, access: Access, p: Doc<"profiles">) {
  if (tierMatches(access, p)) return true;
  if (await isSample(ctx, p)) return true;
  if (!viewer) return false;
  const unlocked = await ctx.db
    .query("contactUnlocks")
    .withIndex("by_user_profile", (q) => q.eq("userId", viewer._id).eq("profileId", p._id))
    .first();
  return !!unlocked;
}
