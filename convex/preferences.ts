import { v } from "convex/values";
import type { Id } from "./_generated/dataModel";
import { mutation, query, type MutationCtx } from "./_generated/server";
import { getPreferences } from "./lib/discovery";
import { requireUser } from "./lib/permissions";

/**
 * The Mini App's "What you're looking for" form. Saved preferences only
 * change the order profiles are shown in; they never widen access.
 */

function cleanList(xs: string[] | undefined, max: number) {
  return (xs ?? []).map((x) => x.trim().slice(0, 40)).filter(Boolean).slice(0, max);
}

const clampAge = (n: number) => Math.min(99, Math.max(18, Math.floor(n)));

async function upsertPreferences(
  ctx: MutationCtx,
  userId: Id<"users">,
  c: { city?: string; gender?: string; minAge?: number; maxAge?: number; interests?: string[]; intentions?: string[]; languages?: string[] },
) {
  const existing = await ctx.db.query("discoveryPreferences").withIndex("by_user", (q) => q.eq("userId", userId)).unique();
  const minAge = c.minAge !== undefined ? clampAge(c.minAge) : existing?.minAge;
  const maxAge = c.maxAge !== undefined ? clampAge(c.maxAge) : existing?.maxAge;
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
}

export const mine = query({
  args: {},
  handler: async (ctx) => {
    const user = await requireUser(ctx);
    return await getPreferences(ctx, user._id);
  },
});

export const update = mutation({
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
