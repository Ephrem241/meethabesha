import type { PaginationOptions, PaginationResult } from "convex/server";
import { ConvexError } from "convex/values";
import type { Doc } from "../_generated/dataModel";
import type { QueryCtx } from "../_generated/server";
import { allowedCategories, canAccessPremium, categoryFilter, getAccess, getSampleProfiles, hasMembership, type Access } from "./access";
import { ageFromDob, dobCutoffForAge, MIN_AGE } from "./dates";
import { isPubliclyVisible } from "./profiles";
import { getActiveSubscription } from "./subscriptions";
import { MEMBERSHIP_TIERS } from "./tiers";

/**
 * Profile discovery: the single implementation behind the website's Discover
 * page, the Telegram bot's /discover, the Mini App and the AI assistant's
 * search tool. Access is decided by `lib/access.ts` exactly as on the website:
 * visitors without a plan get the free samples only; members get their tier's
 * category and every category below it; advanced filters need the perk.
 *
 * Returns raw profile documents. Callers must project them through
 * `toPublicProfile` (or an equally strict whitelist) before they leave the
 * backend. Private contacts are never read here.
 */
export type DiscoverArgs = {
  search?: string;
  city?: string;
  minAge?: number;
  maxAge?: number;
  gender?: string;
  verifiedOnly?: boolean;
  // Advanced filters (require a plan with the advancedFilters perk)
  interests?: string[];
  datingIntentions?: string[];
  languages?: string[];
};

export function intersects(a: string[], b: string[]) {
  const set = new Set(a.map((x) => x.toLowerCase()));
  return b.some((x) => set.has(x.toLowerCase()));
}

export function wantsAdvancedFilters(args: DiscoverArgs) {
  return !!args.interests?.length || !!args.datingIntentions?.length || !!args.languages?.length;
}

/** Whether the viewer's plan includes advanced filters. */
export async function hasAdvancedFilters(ctx: QueryCtx, viewer: Doc<"users"> | null) {
  const sub = viewer ? await getActiveSubscription(ctx, viewer._id) : null;
  return !!sub?.advancedFilters;
}

export async function blockedProfileIds(ctx: QueryCtx, viewer: Doc<"users"> | null) {
  if (!viewer) return new Set<string>();
  const rows = await ctx.db.query("blocks").withIndex("by_user", (q) => q.eq("userId", viewer._id)).collect();
  return new Set<string>(rows.map((b) => b.profileId));
}

export async function discoverPage(
  ctx: QueryCtx,
  viewer: Doc<"users"> | null,
  args: DiscoverArgs,
  paginationOpts: PaginationOptions,
): Promise<PaginationResult<Doc<"profiles">> & { samplesOnly: boolean }> {
  if (wantsAdvancedFilters(args) && !(await hasAdvancedFilters(ctx, viewer))) {
    throw new ConvexError({
      code: "PLAN_REQUIRED",
      message: "Advanced filters are available on plans that include them.",
    });
  }
  const access = await getAccess(ctx, viewer);
  if (!hasMembership(access)) {
    // No plan: the free samples only, as a single page. Filters don't apply.
    const samples = await getSampleProfiles(ctx);
    return { page: samples, isDone: true, continueCursor: "", samplesOnly: true };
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

  const result = await filtered.paginate(paginationOpts);
  const blocked = await blockedProfileIds(ctx, viewer);

  const visible = result.page.filter((p: Doc<"profiles">) => {
    // Authoritative re-check of the category rule (the DB filter is an optimisation).
    if (!isPubliclyVisible(p) || blocked.has(p._id) || !canAccessPremium(access, p)) return false;
    if (args.interests?.length && !intersects(p.interests, args.interests)) return false;
    if (args.datingIntentions?.length && !intersects(p.datingIntentions, args.datingIntentions)) return false;
    if (args.languages?.length && !intersects(p.languages, args.languages)) return false;
    return true;
  });
  return { ...result, page: visible, samplesOnly: false };
}

/** Whether a viewer may see a specific profile at all (premium access or free sample), minus their blocks. */
export async function viewableProfile(ctx: QueryCtx, access: Access, p: Doc<"profiles"> | null) {
  if (!isPubliclyVisible(p)) return null;
  if (canAccessPremium(access, p)) return p;
  const samples = await getSampleProfiles(ctx);
  return samples.some((s) => s._id === p._id) ? p : null;
}

// ---------- Relevance ranking ----------

export type Preferences = {
  city?: string;
  gender?: string;
  minAge?: number;
  maxAge?: number;
  interests?: string[];
  intentions?: string[];
  languages?: string[];
};

const norm = (s: string) => s.trim().toLowerCase();

function overlap(a: string[], b: string[] | undefined) {
  if (!b?.length) return 0;
  const set = new Set(a.map(norm));
  return b.filter((x) => set.has(norm(x))).length;
}

/**
 * Explainable relevance score for a profile against stated preferences.
 * Ranking never reveals anything: it only orders profiles the viewer may
 * already see. Returns the score and short machine-readable reasons.
 */
export function scoreProfile(p: Doc<"profiles">, prefs: Preferences, now = Date.now()) {
  const reasons: string[] = [];
  let score = 0;
  if (prefs.city && norm(p.city) === norm(prefs.city)) {
    score += 3;
    reasons.push(`lives in ${p.city}`);
  }
  if (prefs.gender && p.gender && norm(p.gender) === norm(prefs.gender)) score += 2;
  const age = ageFromDob(p.dateOfBirth);
  if ((prefs.minAge === undefined || age >= prefs.minAge) && (prefs.maxAge === undefined || age <= prefs.maxAge)) {
    if (prefs.minAge !== undefined || prefs.maxAge !== undefined) {
      score += 1.5;
      reasons.push(`age ${age} is in your range`);
    }
  } else {
    score -= 2;
  }
  const sharedInterests = p.interests.filter((i) => prefs.interests?.some((x) => norm(x) === norm(i)));
  if (sharedInterests.length) {
    score += 2 * sharedInterests.length;
    reasons.push(`shares ${sharedInterests.slice(0, 3).join(", ")}`);
  }
  const intent = overlap(p.datingIntentions, prefs.intentions);
  if (intent) {
    score += 2.5 * intent;
    reasons.push(`also looking for ${p.datingIntentions.filter((i) => prefs.intentions?.some((x) => norm(x) === norm(i))).join(", ")}`);
  }
  const langs = overlap(p.languages, prefs.languages);
  if (langs) {
    score += 1 * langs;
    reasons.push(`speaks ${p.languages.filter((l) => prefs.languages?.some((x) => norm(x) === norm(l))).join(", ")}`);
  }
  if (p.verificationStatus === "verified") score += 0.5;
  // Gentle recency boost: up to +1 for profiles published in the last 30 days.
  const ageDays = (now - (p.publishedAt ?? p.createdAt)) / 86_400_000;
  score += Math.max(0, 1 - ageDays / 30);
  return { score, reasons };
}

export function rankProfiles<T extends Doc<"profiles">>(profiles: T[], prefs: Preferences, now = Date.now()) {
  return profiles
    .map((p) => ({ profile: p, ...scoreProfile(p, prefs, now) }))
    // Equal scores: the admin's discovery pin decides, then recency.
    .sort((a, b) => b.score - a.score || (b.profile.listRank ?? 0) - (a.profile.listRank ?? 0) || (b.profile.publishedAt ?? 0) - (a.profile.publishedAt ?? 0));
}

export async function getPreferences(ctx: QueryCtx, userId: Doc<"users">["_id"]): Promise<Preferences | null> {
  const row = await ctx.db.query("discoveryPreferences").withIndex("by_user", (q) => q.eq("userId", userId)).unique();
  if (!row) return null;
  return {
    city: row.city,
    gender: row.gender,
    minAge: row.minAge,
    maxAge: row.maxAge,
    interests: row.interests,
    intentions: row.intentions,
    languages: row.languages,
  };
}

/**
 * Candidate profiles the viewer may see, for ranking (AI search, "For you").
 * Bounded scan of recent published profiles; samples only without a plan.
 */
export async function rankingCandidates(ctx: QueryCtx, viewer: Doc<"users"> | null, opts: { city?: string; limit?: number } = {}) {
  const access = await getAccess(ctx, viewer);
  if (!hasMembership(access)) return { profiles: await getSampleProfiles(ctx), samplesOnly: true, access };
  const limit = Math.min(opts.limit ?? 200, 400);
  const city = opts.city?.trim();
  const rows = city
    ? await ctx.db
        .query("profiles")
        .withIndex("by_publication_city", (q) => q.eq("publicationStatus", "published").eq("city", city))
        .order("desc")
        .take(limit)
    : await ctx.db
        .query("profiles")
        .withIndex("by_publication", (q) => q.eq("publicationStatus", "published"))
        .order("desc")
        .take(limit);
  const blocked = await blockedProfileIds(ctx, viewer);
  return {
    profiles: rows.filter((p) => isPubliclyVisible(p) && !blocked.has(p._id) && canAccessPremium(access, p)),
    samplesOnly: false,
    access,
  };
}

/** Values for discovery filter controls, derived from the published profiles the viewer can browse. */
export async function filterOptionsFor(ctx: QueryCtx, viewer: Doc<"users"> | null) {
  const access = await getAccess(ctx, viewer);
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
}

/** Maps free text ("addis", "Addis Ababa ") to a known city value, or undefined. */
export function matchOption(options: string[], input: string | undefined) {
  const x = input?.trim().toLowerCase();
  if (!x) return undefined;
  return options.find((o) => o.toLowerCase() === x) ?? options.find((o) => o.toLowerCase().startsWith(x)) ?? options.find((o) => o.toLowerCase().includes(x));
}
