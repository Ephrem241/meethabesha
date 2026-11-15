import type { FilterBuilder, NamedTableInfo } from "convex/server";
import type { DataModel, Doc } from "../_generated/dataModel";
import type { QueryCtx } from "../_generated/server";
import { isStaff } from "./permissions";
import { categoryOf, isPubliclyVisible } from "./profiles";
import { getActiveSubscription } from "./subscriptions";
import {
  accessibleCategories,
  canAccessCategory,
  legacyCodesFor,
  MEMBERSHIP_TIERS,
  parseTier,
  type MembershipTier,
} from "./tiers";

/**
 * Who may see what. This is the backend security boundary: every customer
 * query, mutation and image request decides access here, never in the UI.
 *
 * - Up to SAMPLE_LIMIT admin-selected ("featured") profiles are free samples
 *   that anyone may view.
 * - Every profile has a category (VIP, VVIP, SUPER_VVIP). An active membership
 *   opens its own category and every lower one (`canAccessCategory`). That is
 *   "premium access": browsing the profile, contact unlocking, saved contacts.
 * - Photos are face-blurred for visitors. Premium access also shows the
 *   unblurred originals of that profile (see images.ts `originals`).
 * - Staff see everything when browsing.
 * - Expired, cancelled or replaced subscriptions grant nothing; nor does a past
 *   unlock on its own.
 */
export const SAMPLE_LIMIT = 4;

export type Access = {
  staff: boolean;
  /** Tier of the viewer's current active subscription, if any. */
  tier: MembershipTier | null;
  subscription: Doc<"subscriptions"> | null;
};

export const NO_ACCESS: Access = { staff: false, tier: null, subscription: null };

export function planTierOf(plan: Pick<Doc<"plans">, "tier" | "code"> | null): MembershipTier | null {
  if (!plan) return null;
  return plan.tier ?? parseTier(plan.code);
}

/** The tier a subscription grants. Falls back to its plan for rows saved before tiers were snapshotted. */
export async function subscriptionTier(ctx: QueryCtx, sub: Doc<"subscriptions">): Promise<MembershipTier | null> {
  if (sub.tier) return sub.tier;
  return planTierOf(await ctx.db.get(sub.planId)) ?? parseTier(sub.planCode);
}

/** Membership-only access (ignores staff role). Used where a real subscription is required. */
export async function getMemberAccess(ctx: QueryCtx, user: Doc<"users">): Promise<Access> {
  const sub = await getActiveSubscription(ctx, user._id);
  if (!sub) return NO_ACCESS;
  return { staff: false, tier: await subscriptionTier(ctx, sub), subscription: sub };
}

export async function getAccess(ctx: QueryCtx, viewer: Doc<"users"> | null): Promise<Access> {
  if (!viewer) return NO_ACCESS;
  if (isStaff(viewer)) return { staff: true, tier: null, subscription: null };
  return await getMemberAccess(ctx, viewer);
}

/** True when the viewer can browse beyond the free samples. */
export function hasMembership(access: Access) {
  return access.staff || access.tier !== null;
}

/** Categories the viewer can browse. */
export function allowedCategories(access: Access): MembershipTier[] {
  return access.staff ? [...MEMBERSHIP_TIERS] : accessibleCategories(access.tier);
}

/**
 * Premium access to a profile: viewing it beyond the free samples and its
 * contact details. Requires an active membership whose tier covers the
 * profile's category (or staff). Also grants its unblurred original photos.
 */
export function canAccessPremium(access: Access, p: Doc<"profiles">) {
  return access.staff || canAccessCategory(access.tier, categoryOf(p));
}

/** The free sample profiles: pinned to top first, then newest, then pinned to bottom. */
export async function getSampleProfiles(ctx: QueryCtx) {
  const rows = await ctx.db
    .query("profiles")
    .withIndex("by_publication_featured", (q) => q.eq("publicationStatus", "published").eq("featured", true))
    .order("desc")
    .take(SAMPLE_LIMIT * 3);
  return rows
    .filter(isPubliclyVisible)
    .sort((a, b) => (b.listRank ?? 0) - (a.listRank ?? 0) || (b.publishedAt ?? 0) - (a.publishedAt ?? 0))
    .slice(0, SAMPLE_LIMIT);
}

export async function isSample(ctx: QueryCtx, p: Doc<"profiles">) {
  if (!p.featured) return false;
  return (await getSampleProfiles(ctx)).some((s) => s._id === p._id);
}

/** Whether the viewer may see a publicly visible profile's page (premium access, or a free sample). */
export async function canViewProfile(ctx: QueryCtx, access: Access, p: Doc<"profiles">) {
  return canAccessPremium(access, p) || (await isSample(ctx, p));
}

/**
 * Database-side category filter for profile queries. Matches `category`, and
 * for rows saved before categories existed, their legacy `tier` code. The
 * result is still re-checked with `canAccessPremium` in JS.
 */
export function categoryFilter(q: FilterBuilder<NamedTableInfo<DataModel, "profiles">>, allowed: MembershipTier[]) {
  const legacy = allowed.flatMap((t) => legacyCodesFor(t)).map((code) => q.eq(q.field("tier"), code));
  if (allowed.includes("VIP")) legacy.push(q.eq(q.field("tier"), undefined));
  return q.or(
    ...allowed.map((c) => q.eq(q.field("category"), c)),
    q.and(q.eq(q.field("category"), undefined), q.or(...legacy)),
  );
}
