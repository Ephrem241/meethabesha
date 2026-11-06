import { v } from "convex/values";
import type { Doc, Id } from "../_generated/dataModel";
import { internalMutation, internalQuery, mutation, query, type QueryCtx } from "../_generated/server";
import { getAccess, getMemberAccess } from "../lib/access";
import { getAiConfig } from "../lib/botConfig";
import { sessionChannel } from "../lib/channel";
import { ageFromDob } from "../lib/dates";
import {
  blockedProfileIds,
  discoverPage,
  filterOptionsFor,
  getPreferences,
  hasAdvancedFilters,
  matchOption,
  rankProfiles,
  viewableProfile,
  type Preferences,
} from "../lib/discovery";
import { requireUser } from "../lib/permissions";
import { categoryOf, toPublicProfile } from "../lib/profiles";
import { tryRateLimit } from "../lib/rateLimit";
import { getCreditsForSubscription } from "../lib/subscriptions";
import { dayKey, bumpStat } from "../lib/telegram/stats";
import { describeAccess, TIER_LABEL } from "../lib/tiers";
import { findUnlock } from "../lib/unlock";
import { channel } from "../lib/validators";

/**
 * Data access for the AI matchmaker. These are the ONLY functions the
 * assistant's tools can reach. They run as the member (their real access:
 * free samples, tier categories, blocks, advanced-filter perk) and return a
 * strict whitelist of public profile fields. They never read
 * `privateContacts`, payment data or any other user's data.
 */

const MAX_RESULTS = 5;

async function activeUser(ctx: QueryCtx, userId: Id<"users">) {
  const u = await ctx.db.get(userId);
  return u && (u.status ?? "active") === "active" ? u : null;
}

/** What the model sees about a profile: public, display-safe fields only. */
export function aiProfileView(p: Doc<"profiles">, reasons: string[] = []) {
  return {
    profileId: p._id,
    name: p.displayName,
    age: ageFromDob(p.dateOfBirth),
    gender: p.gender ?? null,
    city: p.city,
    area: p.approximateLocation ?? null,
    category: TIER_LABEL[categoryOf(p)],
    verified: p.verificationStatus === "verified",
    interests: p.interests.slice(0, 12),
    lookingFor: p.datingIntentions.slice(0, 6),
    languages: p.languages.slice(0, 6),
    bio: p.bio.slice(0, 300),
    matchReasons: reasons,
  };
}

/** Public action entry: the signed-in user and the platform of their session. */
export const currentUser = internalQuery({
  args: {},
  handler: async (ctx) => {
    const user = await requireUser(ctx);
    return { userId: user._id, channel: await sessionChannel(ctx) };
  },
});

export const preflight = internalQuery({
  args: { userId: v.id("users"), channel },
  handler: async (ctx, args) => {
    const user = await activeUser(ctx, args.userId);
    const config = await getAiConfig(ctx);
    const convo = await ctx.db
      .query("aiConversations")
      .withIndex("by_user_channel", (q) => q.eq("userId", args.userId).eq("channel", args.channel))
      .order("desc")
      .first();
    return {
      active: !!user,
      adult: !!user?.adultConfirmedAt,
      config,
      conversation: convo
        ? {
            _id: convo._id,
            messages: convo.messages,
            seenProfileIds: convo.seenProfileIds,
            guidance: convo.guidance,
            model: convo.model,
            messageCount: convo.messageCount,
            approxBytes: convo.approxBytes,
          }
        : null,
    };
  },
});

/** Per-minute and per-day limits (shared by the bot and the Mini App). */
export const consumeQuota = internalMutation({
  args: { userId: v.id("users"), dailyLimit: v.number() },
  handler: async (ctx, a) => {
    if (!(await tryRateLimit(ctx, `ai:min:${a.userId}`, { max: 6, windowMs: 60 * 1000 }))) return { ok: false, reason: "minute" as const };
    if (!(await tryRateLimit(ctx, `ai:day:${a.userId}:${dayKey()}`, { max: Math.max(1, a.dailyLimit), windowMs: 24 * 60 * 60 * 1000 })))
      return { ok: false, reason: "day" as const };
    return { ok: true, reason: null };
  },
});

export const recordSafetyEvent = internalMutation({
  args: { userId: v.id("users"), channel, category: v.string(), excerpt: v.string() },
  handler: async (ctx, a) => {
    await ctx.db.insert("aiSafetyEvents", { userId: a.userId, channel: a.channel, category: a.category, excerpt: a.excerpt.slice(0, 200), status: "open", createdAt: Date.now() });
    if (a.channel !== "web") await bumpStat(ctx, "ai_blocked");
  },
});

const criteria = v.object({
  city: v.optional(v.string()),
  minAge: v.optional(v.number()),
  maxAge: v.optional(v.number()),
  gender: v.optional(v.string()),
  interests: v.optional(v.array(v.string())),
  intentions: v.optional(v.array(v.string())),
  languages: v.optional(v.array(v.string())),
  query: v.optional(v.string()),
  limit: v.optional(v.number()),
});

function cleanList(xs: string[] | undefined, max = 8) {
  return (xs ?? []).map((x) => x.trim().slice(0, 40)).filter(Boolean).slice(0, max);
}

/**
 * search_profiles tool. Basic filters (city, age, gender) apply for every
 * member, as on the website. Interests, intentions and languages filter
 * strictly only with the advanced-filters perk; otherwise they are used for
 * free-text search and ranking, which the website also allows.
 */
export const searchProfiles = internalQuery({
  args: { userId: v.id("users"), criteria },
  handler: async (ctx, { userId, criteria: c }) => {
    const user = await activeUser(ctx, userId);
    if (!user) return { samplesOnly: true, advancedFiltersApplied: false, results: [], note: "account inactive" };
    const options = await filterOptionsFor(ctx, user);
    const advanced = await hasAdvancedFilters(ctx, user);
    const interests = cleanList(c.interests);
    const intentions = cleanList(c.intentions, 4);
    const languages = cleanList(c.languages, 4);
    const city = matchOption(options.cities, c.city);
    const gender = matchOption(options.genders, c.gender);
    const minAge = c.minAge !== undefined ? Math.max(18, Math.floor(c.minAge)) : undefined;
    const maxAge = c.maxAge !== undefined ? Math.min(99, Math.floor(c.maxAge)) : undefined;
    const text = [c.query?.slice(0, 60) ?? "", ...(advanced ? [] : [...interests, ...intentions])].join(" ").trim().slice(0, 100);

    const run = async (search: string | undefined) =>
      await discoverPage(
        ctx,
        user,
        {
          search,
          city,
          gender,
          minAge,
          maxAge,
          interests: advanced && interests.length ? interests : undefined,
          datingIntentions: advanced && intentions.length ? intentions : undefined,
          languages: advanced && languages.length ? languages : undefined,
        },
        { numItems: 60, cursor: null },
      );
    let res = await run(text || undefined);
    // Text search is strict about terms; fall back to ranking the filtered set.
    if (!res.samplesOnly && res.page.length === 0 && text) res = await run(undefined);

    const saved = (await getPreferences(ctx, userId)) ?? {};
    const prefs: Preferences = {
      ...saved,
      ...(city ? { city } : {}),
      ...(gender ? { gender } : {}),
      ...(minAge !== undefined ? { minAge } : {}),
      ...(maxAge !== undefined ? { maxAge } : {}),
      ...(interests.length ? { interests } : {}),
      ...(intentions.length ? { intentions } : {}),
      ...(languages.length ? { languages } : {}),
    };
    const limit = Math.min(Math.max(Math.floor(c.limit ?? MAX_RESULTS), 1), MAX_RESULTS);
    const ranked = rankProfiles(res.page, prefs).slice(0, limit);
    return {
      samplesOnly: res.samplesOnly,
      advancedFiltersApplied: advanced,
      cityMatched: city ?? null,
      availableCities: options.cities.slice(0, 20),
      results: ranked.map((r) => aiProfileView(r.profile, r.reasons)),
    };
  },
});

/** get_profile tool: one profile the member may view, plus whether they already unlocked it. */
export const getProfileForAi = internalQuery({
  args: { userId: v.id("users"), profileId: v.string() },
  handler: async (ctx, a) => {
    const user = await activeUser(ctx, a.userId);
    const id = ctx.db.normalizeId("profiles", a.profileId);
    if (!user || !id) return null;
    const p = await viewableProfile(ctx, await getAccess(ctx, user), await ctx.db.get(id));
    if (!p || (await blockedProfileIds(ctx, user)).has(p._id)) return null;
    return { ...aiProfileView(p), alreadyUnlocked: !!(await findUnlock(ctx, user._id, p._id)) };
  },
});

/** get_my_membership tool. */
export const membershipForAi = internalQuery({
  args: { userId: v.id("users") },
  handler: async (ctx, { userId }) => {
    const user = await activeUser(ctx, userId);
    if (!user) return { active: false };
    const m = await getMemberAccess(ctx, user);
    if (!m.subscription) return { active: false, browsing: "free sample profiles only", contactUnlocks: 0 };
    const credits = await getCreditsForSubscription(ctx, m.subscription._id);
    return {
      active: true,
      plan: m.subscription.planName,
      tier: m.tier ? TIER_LABEL[m.tier] : null,
      opensCategories: describeAccess(m.tier),
      contactUnlocksLeft: credits?.remainingCredits ?? 0,
      contactUnlocksTotal: credits?.totalCredits ?? 0,
      expires: new Date(m.subscription.currentPeriodEnd).toISOString().slice(0, 10),
      advancedFilters: m.subscription.advancedFilters,
    };
  },
});

/** save_preferences tool (also used by the Mini App). Ranking only; never widens access. */
export async function upsertPreferences(
  ctx: import("../_generated/server").MutationCtx,
  userId: Id<"users">,
  c: { city?: string; gender?: string; minAge?: number; maxAge?: number; interests?: string[]; intentions?: string[]; languages?: string[] },
) {
  const existing = await ctx.db.query("discoveryPreferences").withIndex("by_user", (q) => q.eq("userId", userId)).unique();
  const minAge = c.minAge !== undefined ? Math.min(99, Math.max(18, Math.floor(c.minAge))) : existing?.minAge;
  const maxAge = c.maxAge !== undefined ? Math.min(99, Math.max(18, Math.floor(c.maxAge))) : existing?.maxAge;
  const next = {
    userId,
    city: c.city !== undefined ? c.city.trim().slice(0, 60) || undefined : existing?.city,
    gender: c.gender !== undefined ? c.gender.trim().slice(0, 30) || undefined : existing?.gender,
    minAge,
    maxAge: maxAge !== undefined && minAge !== undefined && maxAge < minAge ? minAge : maxAge,
    interests: c.interests !== undefined ? cleanList(c.interests, 12) : (existing?.interests ?? []),
    intentions: c.intentions !== undefined ? cleanList(c.intentions, 6) : (existing?.intentions ?? []),
    languages: c.languages !== undefined ? cleanList(c.languages, 6) : (existing?.languages ?? []),
    updatedAt: Date.now(),
  };
  if (existing) await ctx.db.replace(existing._id, next);
  else await ctx.db.insert("discoveryPreferences", next);
  return next;
}

export const savePreferencesForAi = internalMutation({
  args: { userId: v.id("users"), criteria },
  handler: async (ctx, a) => {
    if (!(await activeUser(ctx, a.userId))) return { saved: false };
    await upsertPreferences(ctx, a.userId, a.criteria);
    return { saved: true };
  },
});

/** Re-checks presented profiles against live access before they are shown. */
export const validateCards = internalQuery({
  args: { userId: v.id("users"), profileIds: v.array(v.id("profiles")) },
  handler: async (ctx, a) => {
    const user = await activeUser(ctx, a.userId);
    if (!user) return [];
    const access = await getAccess(ctx, user);
    const blocked = await blockedProfileIds(ctx, user);
    const out = [];
    for (const id of [...new Set(a.profileIds)].slice(0, MAX_RESULTS)) {
      const p = await viewableProfile(ctx, access, await ctx.db.get(id));
      if (p && !blocked.has(p._id)) out.push(await toPublicProfile(ctx, p));
    }
    return out;
  },
});

const displayEntry = v.object({
  role: v.union(v.literal("user"), v.literal("assistant")),
  text: v.string(),
  profileIds: v.optional(v.array(v.id("profiles"))),
  at: v.number(),
});

/** Persists a turn. A null conversationId starts a new conversation and removes older ones. */
export const saveTurn = internalMutation({
  args: {
    userId: v.id("users"),
    channel,
    conversationId: v.union(v.id("aiConversations"), v.null()),
    messages: v.string(),
    messageCount: v.number(),
    seenProfileIds: v.array(v.id("profiles")),
    display: v.array(displayEntry),
    model: v.string(),
    guidance: v.string(),
  },
  handler: async (ctx, a) => {
    const now = Date.now();
    const seen = [...new Set(a.seenProfileIds)].slice(-300);
    if (a.channel !== "web") await bumpStat(ctx, "ai_messages");
    if (a.conversationId) {
      const c = await ctx.db.get(a.conversationId);
      if (c && c.userId === a.userId) {
        await ctx.db.patch(c._id, {
          messages: a.messages,
          messageCount: a.messageCount,
          approxBytes: a.messages.length,
          seenProfileIds: seen,
          display: [...c.display, ...a.display].slice(-60),
          updatedAt: now,
        });
        return c._id;
      }
    }
    const old = await ctx.db
      .query("aiConversations")
      .withIndex("by_user_channel", (q) => q.eq("userId", a.userId).eq("channel", a.channel))
      .collect();
    const keepDisplay = old.flatMap((o) => o.display).slice(-20);
    for (const o of old) await ctx.db.delete(o._id);
    return await ctx.db.insert("aiConversations", {
      userId: a.userId,
      channel: a.channel,
      messages: a.messages,
      display: [...keepDisplay, ...a.display].slice(-60),
      messageCount: a.messageCount,
      approxBytes: a.messages.length,
      seenProfileIds: seen,
      guidance: a.guidance,
      model: a.model,
      createdAt: now,
      updatedAt: now,
    });
  },
});


// ---------- Public (Mini App chat) ----------

/** The chat history for the current session's platform, with presented profiles re-checked against live access. */
export const history = query({
  args: {},
  handler: async (ctx) => {
    const user = await requireUser(ctx);
    const ch = await sessionChannel(ctx);
    const convo = await ctx.db
      .query("aiConversations")
      .withIndex("by_user_channel", (q) => q.eq("userId", user._id).eq("channel", ch))
      .order("desc")
      .first();
    if (!convo) return [];
    const access = await getAccess(ctx, user);
    const blocked = await blockedProfileIds(ctx, user);
    return await Promise.all(
      convo.display.map(async (d, i) => ({
        key: `${convo._id}-${i}`,
        role: d.role,
        text: d.text,
        at: d.at,
        profiles: (
          await Promise.all(
            (d.profileIds ?? []).map(async (id) => {
              const p = await viewableProfile(ctx, access, await ctx.db.get(id));
              return p && !blocked.has(p._id) ? await toPublicProfile(ctx, p) : null;
            }),
          )
        ).filter((p) => p !== null),
      })),
    );
  },
});

export const resetConversation = mutation({
  args: {},
  handler: async (ctx) => {
    const user = await requireUser(ctx);
    const ch = await sessionChannel(ctx);
    const rows = await ctx.db
      .query("aiConversations")
      .withIndex("by_user_channel", (q) => q.eq("userId", user._id).eq("channel", ch))
      .collect();
    for (const r of rows) await ctx.db.delete(r._id);
  },
});

/** Mini App "What you're looking for" form. */
export const myPreferences = query({
  args: {},
  handler: async (ctx) => {
    const user = await requireUser(ctx);
    return await getPreferences(ctx, user._id);
  },
});

export const updatePreferences = mutation({
  args: {
    city: v.optional(v.string()),
    gender: v.optional(v.string()),
    minAge: v.optional(v.number()),
    maxAge: v.optional(v.number()),
    interests: v.optional(v.array(v.string())),
    intentions: v.optional(v.array(v.string())),
    languages: v.optional(v.array(v.string())),
  },
  handler: async (ctx, args) => {
    const user = await requireUser(ctx);
    await upsertPreferences(ctx, user._id, args);
  },
});

/** Bot: "New conversation". */
export const resetForUser = internalMutation({
  args: { userId: v.id("users"), channel },
  handler: async (ctx, a) => {
    const rows = await ctx.db
      .query("aiConversations")
      .withIndex("by_user_channel", (q) => q.eq("userId", a.userId).eq("channel", a.channel))
      .collect();
    for (const r of rows) await ctx.db.delete(r._id);
  },
});
