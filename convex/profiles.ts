import { paginationOptsValidator } from "convex/server";
import { v } from "convex/values";
import type { Doc } from "./_generated/dataModel";
import { query, type QueryCtx } from "./_generated/server";
import { canViewProfile, getAccess, getSampleProfiles, SAMPLE_LIMIT } from "./lib/access";
import { discoverPage, filterOptionsFor, getPreferences, rankingCandidates, rankProfiles } from "./lib/discovery";
import { getViewer } from "./lib/permissions";
import { ageFromDob } from "./lib/dates";
import { categoryOf, isPubliclyVisible, publicPhotoUrls, toPublicProfile } from "./lib/profiles";

/**
 * Public (customer-facing) profile queries. These never touch
 * `privateContacts` and always project through `toPublicProfile`.
 * What a viewer may see is decided in `lib/access.ts`: visitors without a
 * plan get the free samples only; members get their tier's category and
 * every category below it. The discovery logic itself lives in
 * `lib/discovery.ts`, shared with the Telegram bot, Mini App and AI assistant.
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

export const discover = query({
  args: discoverArgs,
  handler: async (ctx, { paginationOpts, ...filters }) => {
    const viewer = await getViewer(ctx);
    const result = await discoverPage(ctx, viewer, filters, paginationOpts);
    return { ...result, page: await Promise.all(result.page.map((p) => toPublicProfile(ctx, p))) };
  },
});

/**
 * "For you": profiles the viewer may already browse, ordered by relevance to
 * the preferences they saved (Mini App settings or the AI assistant), with
 * short reasons. Ranking only reorders; it never widens access.
 */
export const recommended = query({
  args: { limit: v.optional(v.number()) },
  handler: async (ctx, args) => {
    const viewer = await getViewer(ctx);
    const limit = Math.min(Math.max(Math.floor(args.limit ?? 24), 1), 48);
    const prefs = viewer ? await getPreferences(ctx, viewer._id) : null;
    const { profiles, samplesOnly } = await rankingCandidates(ctx, viewer);
    const ranked = rankProfiles(profiles, prefs ?? {}).slice(0, limit);
    return {
      samplesOnly,
      hasPreferences: !!prefs,
      items: await Promise.all(ranked.map(async (r) => ({ profile: await toPublicProfile(ctx, r.profile), reasons: r.reasons }))),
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

const HERO_COVER_LIMIT = 6;

/**
 * The six profiles on the home page (hero cover and "Sample profiles"): the
 * free samples first, then other published profiles (pinned, then newest).
 * Profiles without a ready face-blurred preview are skipped. Being listed here
 * does not make a profile viewable: its page keeps the normal access rules.
 */
async function homeProfiles(ctx: QueryCtx) {
  const samples = await getSampleProfiles(ctx);
  const others = await ctx.db
    .query("profiles")
    .withIndex("by_publication", (q) => q.eq("publicationStatus", "published"))
    .order("desc")
    .take(HERO_COVER_LIMIT * 4);
  const sampleIds = new Set<string>(samples.map((p) => p._id));
  const seen = new Set<string>();
  const picked: { profile: Doc<"profiles">; photoUrl: string; isSample: boolean }[] = [];
  for (const p of [...samples, ...others]) {
    if (picked.length >= HERO_COVER_LIMIT) break;
    if (seen.has(p._id) || !isPubliclyVisible(p)) continue;
    seen.add(p._id);
    const [photoUrl] = await publicPhotoUrls(ctx, p, 1);
    if (!photoUrl) continue;
    picked.push({ profile: p, photoUrl, isSample: sampleIds.has(p._id) });
  }
  return picked;
}

/**
 * Cover cards for the homepage hero. Visible to everyone, so it returns only
 * what a cover shows and one face-blurred preview each (blurred derivatives of
 * public profiles are already served to anyone).
 */
export const heroCovers = query({
  args: {},
  handler: async (ctx) => {
    return (await homeProfiles(ctx)).map(({ profile: p, photoUrl }) => ({
      _id: p._id,
      displayName: p.displayName,
      age: ageFromDob(p.dateOfBirth),
      city: p.city,
      category: categoryOf(p),
      verified: p.verificationStatus === "verified",
      photoUrl,
    }));
  },
});

/**
 * Cards for the home page "Sample profiles" section: the same six profiles as
 * the hero. Free samples come back in full; the others only with what a card
 * shows (one face-blurred preview, no bio, location, languages or intentions).
 */
export const homeSamples = query({
  args: {},
  handler: async (ctx) => {
    return await Promise.all(
      (await homeProfiles(ctx)).map(async ({ profile: p, photoUrl, isSample }) => {
        const full = await toPublicProfile(ctx, p);
        if (isSample) return full;
        return {
          ...full,
          bio: "",
          approximateLocation: null,
          languages: [],
          datingIntentions: [],
          interests: full.interests.slice(0, 2),
          photoUrls: [photoUrl],
        };
      }),
    );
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

/**
 * "More profiles like this" for a profile page: other profiles the viewer may
 * already browse (same access rules as discovery, minus blocks), preferring
 * the same city, then the same category. Empty when the viewer can't see the
 * profile itself. Never widens access; photos are blurred previews only.
 */
export const related = query({
  args: { id: v.string(), limit: v.optional(v.number()) },
  handler: async (ctx, args) => {
    const id = ctx.db.normalizeId("profiles", args.id);
    const base = id ? await ctx.db.get(id) : null;
    if (!isPubliclyVisible(base)) return [];
    const viewer = await getViewer(ctx);
    if (!(await canViewProfile(ctx, await getAccess(ctx, viewer), base))) return [];
    const limit = Math.min(Math.max(Math.floor(args.limit ?? 8), 1), 12);
    const { profiles } = await rankingCandidates(ctx, viewer, { limit: 150 });
    const cat = categoryOf(base);
    const score = (p: (typeof profiles)[number]) => (p.city === base.city ? 2 : 0) + (categoryOf(p) === cat ? 1 : 0);
    const picks = profiles
      .filter((p) => p._id !== base._id)
      .sort((a, b) => score(b) - score(a) || (b.listRank ?? 0) - (a.listRank ?? 0) || (b.publishedAt ?? b.createdAt) - (a.publishedAt ?? a.createdAt))
      .slice(0, limit);
    return await Promise.all(picks.map((p) => toPublicProfile(ctx, p)));
  },
});

/** Values for discovery filter controls, derived from the published profiles the viewer can browse. */
export const filterOptions = query({
  args: {},
  handler: async (ctx) => await filterOptionsFor(ctx, await getViewer(ctx)),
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
