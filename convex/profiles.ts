import { paginationOptsValidator } from "convex/server";
import { ConvexError, v } from "convex/values";
import type { Doc } from "./_generated/dataModel";
import { query } from "./_generated/server";
import {
  allowedCategories,
  canAccessPremium,
  canViewProfile,
  categoryFilter,
  getAccess,
  getSampleProfiles,
  hasMembership,
  SAMPLE_LIMIT,
} from "./lib/access";
import { ageFromDob, dobCutoffForAge, MIN_AGE } from "./lib/dates";
import { getViewer } from "./lib/permissions";
import { isPubliclyVisible, toPublicProfile } from "./lib/profiles";
import { getActiveSubscription } from "./lib/subscriptions";
import { MEMBERSHIP_TIERS } from "./lib/tiers";

/**
 * Public (customer-facing) profile queries. These never touch
 * `privateContacts` and always project through `toPublicProfile`.
 * What a viewer may see is decided in `lib/access.ts`: visitors without a
 * plan get the free samples only; members get their tier's category and
 * every category below it.
 */

const discoverArgs = {
  paginationOpts: paginationOptsValidator,
  search: v.optional(v.string()),
  city: v.optional(v.string()),
  minAge: v.optional(v.number()),
  maxAge: v.optional(v.number()),
  gender: v.optional(v.string()),
  verifiedOnly: v.optional(v.boolean()),
  // Advanced filters (require a plan with the advancedFilters perk)
  interests: v.optional(v.array(v.string())),
  datingIntentions: v.optional(v.array(v.string())),
  languages: v.optional(v.array(v.string())),
};

function intersects(a: string[], b: string[]) {
  const set = new Set(a.map((x) => x.toLowerCase()));
  return b.some((x) => set.has(x.toLowerCase()));
}

export const discover = query({
  args: discoverArgs,
  handler: async (ctx, args) => {
    const viewer = await getViewer(ctx);
    const wantsAdvanced =
      !!args.interests?.length || !!args.datingIntentions?.length || !!args.languages?.length;
    if (wantsAdvanced) {
      const sub = viewer ? await getActiveSubscription(ctx, viewer._id) : null;
      if (!sub?.advancedFilters) {
        throw new ConvexError({
          code: "PLAN_REQUIRED",
          message: "Advanced filters are available on plans that include them.",
        });
      }
    }
    const access = await getAccess(ctx, viewer);
    if (!hasMembership(access)) {
      // No plan: the free samples only, as a single page. Filters don't apply.
      const samples = await getSampleProfiles(ctx);
      return { page: await Promise.all(samples.map((p) => toPublicProfile(ctx, p))), isDone: true, continueCursor: "" };
    }

    const minAge = Math.max(MIN_AGE, Math.floor(args.minAge ?? MIN_AGE));
    const maxAge = args.maxAge ? Math.floor(args.maxAge) : undefined;
    // Born on or before this date => at least minAge.
    const latestDob = dobCutoffForAge(minAge);
    // Born after this date => at most maxAge.
    const earliestDob = maxAge !== undefined ? dobCutoffForAge(maxAge + 1) : undefined;
    const city = args.city?.trim() || undefined;
    const gender = args.gender?.trim() || undefined;
    const search = args.search?.trim().toLowerCase().slice(0, 100);

    let base;
    if (search) {
      base = ctx.db.query("profiles").withSearchIndex("search_text", (q) => {
        let s = q.search("searchText", search).eq("publicationStatus", "published");
        if (city) s = s.eq("city", city);
        if (gender) s = s.eq("gender", gender);
        if (args.verifiedOnly) s = s.eq("verificationStatus", "verified");
        return s;
      });
    } else if (city) {
      base = ctx.db
        .query("profiles")
        .withIndex("by_publication_city", (q) => q.eq("publicationStatus", "published").eq("city", city))
        .order("desc");
    } else {
      base = ctx.db
        .query("profiles")
        .withIndex("by_publication", (q) => q.eq("publicationStatus", "published"))
        .order("desc");
    }

    const allowed = allowedCategories(access);
    const filtered = base.filter((q) => {
      const conds = [q.lte(q.field("dateOfBirth"), latestDob)];
      if (earliestDob) conds.push(q.gt(q.field("dateOfBirth"), earliestDob));
      if (!search && gender) conds.push(q.eq(q.field("gender"), gender));
      if (!search && args.verifiedOnly) conds.push(q.eq(q.field("verificationStatus"), "verified"));
      // Cumulative category access: own tier and every lower one.
      if (allowed.length < MEMBERSHIP_TIERS.length) conds.push(categoryFilter(q, allowed));
      return q.and(...conds);
    });

    const result = await filtered.paginate(args.paginationOpts);

    const blocked = viewer
      ? new Set(
          (await ctx.db.query("blocks").withIndex("by_user", (q) => q.eq("userId", viewer._id)).collect()).map(
            (b) => b.profileId,
          ),
        )
      : new Set<string>();

    const visible = result.page.filter((p: Doc<"profiles">) => {
      // Authoritative re-check of the category rule (the DB filter is an optimisation).
      if (!isPubliclyVisible(p) || blocked.has(p._id) || !canAccessPremium(access, p)) return false;
      if (args.interests?.length && !intersects(p.interests, args.interests)) return false;
      if (args.datingIntentions?.length && !intersects(p.datingIntentions, args.datingIntentions)) return false;
      if (args.languages?.length && !intersects(p.languages, args.languages)) return false;
      return true;
    });

    return {
      ...result,
      page: await Promise.all(visible.map((p) => toPublicProfile(ctx, p))),
    };
  },
});

/** The free sample profiles shown on the homepage. Visible to everyone. */
export const featured = query({
  args: { limit: v.optional(v.number()) },
  handler: async (ctx, args) => {
    const limit = Math.min(Math.max(args.limit ?? SAMPLE_LIMIT, 1), SAMPLE_LIMIT);
    const samples = (await getSampleProfiles(ctx)).slice(0, limit);
    return await Promise.all(samples.map((p) => toPublicProfile(ctx, p)));
  },
});

export const get = query({
  args: { id: v.string() },
  handler: async (ctx, args) => {
    const id = ctx.db.normalizeId("profiles", args.id);
    if (!id) return null;
    const p = await ctx.db.get(id);
    if (!isPubliclyVisible(p)) return null;
    const viewer = await getViewer(ctx);
    if (!(await canViewProfile(ctx, await getAccess(ctx, viewer), p))) return null;
    return await toPublicProfile(ctx, p);
  },
});

/** Values for discovery filter controls, derived from the published profiles the viewer can browse. */
export const filterOptions = query({
  args: {},
  handler: async (ctx) => {
    const access = await getAccess(ctx, await getViewer(ctx));
    const rows = hasMembership(access)
      ? (
          await ctx.db
            .query("profiles")
            .withIndex("by_publication", (q) => q.eq("publicationStatus", "published"))
            .take(1000)
        ).filter((p) => canAccessPremium(access, p))
      : await getSampleProfiles(ctx);
    const cities = new Set<string>();
    const genders = new Set<string>();
    const interests = new Map<string, number>();
    const intentions = new Set<string>();
    const languages = new Set<string>();
    for (const p of rows) {
      if (ageFromDob(p.dateOfBirth) < MIN_AGE) continue;
      cities.add(p.city);
      if (p.gender) genders.add(p.gender);
      p.interests.forEach((i) => interests.set(i, (interests.get(i) ?? 0) + 1));
      p.datingIntentions.forEach((i) => intentions.add(i));
      p.languages.forEach((l) => languages.add(l));
    }
    return {
      cities: [...cities].sort(),
      genders: [...genders].sort(),
      interests: [...interests.entries()].sort((a, b) => b[1] - a[1]).slice(0, 40).map(([k]) => k),
      datingIntentions: [...intentions].sort(),
      languages: [...languages].sort(),
    };
  },
});

/** Profile ids for the sitemap: only the free samples are publicly viewable. */
export const sitemapEntries = query({
  args: {},
  handler: async (ctx) => {
    return (await getSampleProfiles(ctx)).map((p) => ({ id: p._id, updatedAt: p.updatedAt }));
  },
});

/** Count of published profiles, for honest copy ("choose a plan to see all N profiles"). */
export const publishedCount = query({
  args: {},
  handler: async (ctx) => {
    const rows = await ctx.db
      .query("profiles")
      .withIndex("by_publication", (q) => q.eq("publicationStatus", "published"))
      .take(10000);
    return rows.filter(isPubliclyVisible).length;
  },
});
