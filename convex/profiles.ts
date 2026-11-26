import { paginationOptsValidator } from "convex/server";
import { v } from "convex/values";
import { query } from "./_generated/server";
import { canViewProfile, getAccess, getSampleProfiles } from "./lib/access";
import { discoverPage, filterOptionsFor, getPreferences, rankingCandidates, rankProfiles } from "./lib/discovery";
import { homeProfiles } from "./lib/homeProfiles";
import { getViewer } from "./lib/permissions";
import { categoryOf, isPubliclyVisible, toPublicProfile } from "./lib/profiles";
import { contactIsShareable, getContactRow, phonePrefix } from "./lib/unlock";

/**
 * Public (customer-facing) profile queries. These never touch
 * `privateContacts` (except the 4-digit prefix in `homeSamples`) and always
 * project through `toPublicProfile`.
 * What a viewer may see is decided in `lib/access.ts`: visitors without a
 * plan get the free samples only; members get their tier's category and
 * every category below it. The discovery logic itself lives in
 * `lib/discovery.ts`, shared with the Telegram bot and Mini App.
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
 * the preferences they saved (Mini App settings), with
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
    const samples = await getSampleProfiles(ctx);
    const limited = args.limit === undefined ? samples : samples.slice(0, Math.max(args.limit, 1));
    return await Promise.all(limited.map((p) => toPublicProfile(ctx, p)));
  },
});

/**
 * Cards for the home page "Sample profiles" section (chosen in lib/homeProfiles.ts). Free samples come back in full; the others only with what a card
 * shows (one face-blurred preview, no bio, location, languages or intentions).
 *
 * The one exception to "never touch privateContacts": `phonePrefix` is the
 * first 4 digits of the number (e.g. "0912"), shown masked as "0912*******".
 * Only for contacts with recorded consent; the rest of the number never leaves.
 */
export const homeSamples = query({
  args: {},
  handler: async (ctx) => {
    return await Promise.all(
      (await homeProfiles(ctx)).map(async ({ profile: p, photoUrl, isSample }) => {
        const contact = await getContactRow(ctx, p._id);
        const prefix = contactIsShareable(contact) ? phonePrefix(contact.phone ?? contact.whatsapp) : null;
        const full = { ...(await toPublicProfile(ctx, p)), phonePrefix: prefix };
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
