import { v } from "convex/values";
import { internal } from "./_generated/api";
import { internalMutation, type MutationCtx } from "./_generated/server";
import { planTierOf, subscriptionTier } from "./lib/access";
import { logAudit } from "./lib/audit";
import { categoryOf } from "./lib/profiles";
import { parseTier } from "./lib/tiers";

/**
 * One-off backfill for the cumulative membership tiers. Safe to re-run: rows
 * that already have their tier fields are left alone. Everything also works
 * before this runs (readers fall back to the legacy plan codes), so it is
 * cleanup rather than a deploy blocker.
 *
 *   npx convex run --prod migrations:backfillMembershipTiers
 *
 * Processes one page per run and schedules itself until every table is done.
 */
const PAGE = 200;
type Step = (ctx: MutationCtx, cursor: string | null) => Promise<{ changed: number; isDone: boolean; continueCursor: string }>;

const steps: [string, Step][] = [
  [
    "plans",
    async (ctx, cursor) => {
      const page = await ctx.db.query("plans").paginate({ numItems: PAGE, cursor });
      let changed = 0;
      for (const doc of page.page) {
        const tier = doc.tier ? null : planTierOf(doc);
        if (tier) {
          await ctx.db.patch(doc._id, { tier });
          changed++;
        }
      }
      return { changed, isDone: page.isDone, continueCursor: page.continueCursor };
    },
  ],
  [
    "profiles",
    async (ctx, cursor) => {
      const page = await ctx.db.query("profiles").paginate({ numItems: PAGE, cursor });
      let changed = 0;
      for (const doc of page.page) {
        if (doc.category) continue;
        await ctx.db.patch(doc._id, { category: categoryOf(doc), tier: undefined });
        changed++;
      }
      return { changed, isDone: page.isDone, continueCursor: page.continueCursor };
    },
  ],
  [
    "subscriptions",
    async (ctx, cursor) => {
      const page = await ctx.db.query("subscriptions").paginate({ numItems: PAGE, cursor });
      let changed = 0;
      for (const doc of page.page) {
        if (doc.tier) continue;
        const tier = await subscriptionTier(ctx, doc);
        if (tier) {
          await ctx.db.patch(doc._id, { tier });
          changed++;
        }
      }
      return { changed, isDone: page.isDone, continueCursor: page.continueCursor };
    },
  ],
  [
    "payments",
    async (ctx, cursor) => {
      const page = await ctx.db.query("payments").paginate({ numItems: PAGE, cursor });
      let changed = 0;
      for (const doc of page.page) {
        if (doc.planSnapshot.tier) continue;
        const tier = planTierOf(await ctx.db.get(doc.planId)) ?? parseTier(doc.planCode);
        if (tier) {
          await ctx.db.patch(doc._id, { planSnapshot: { ...doc.planSnapshot, tier } });
          changed++;
        }
      }
      return { changed, isDone: page.isDone, continueCursor: page.continueCursor };
    },
  ],
  [
    "contactUnlocks",
    async (ctx, cursor) => {
      const page = await ctx.db.query("contactUnlocks").paginate({ numItems: PAGE, cursor });
      let changed = 0;
      for (const doc of page.page) {
        if (doc.membershipTierAtUnlock) continue;
        // The subscription that paid for the unlock records the member's tier at the time.
        const sub = await ctx.db.get(doc.subscriptionId);
        const tier = sub ? await subscriptionTier(ctx, sub) : null;
        if (tier) {
          await ctx.db.patch(doc._id, { membershipTierAtUnlock: tier });
          changed++;
        }
      }
      return { changed, isDone: page.isDone, continueCursor: page.continueCursor };
    },
  ],
];

export const backfillMembershipTiers = internalMutation({
  args: { step: v.optional(v.number()), cursor: v.optional(v.union(v.string(), v.null())) },
  handler: async (ctx, args): Promise<string> => {
    const index = args.step ?? 0;
    const entry = steps[index];
    if (!entry) {
      await logAudit(ctx, { action: "migration.membership_tiers_done", targetType: "system" });
      return "Done.";
    }
    const [name, run] = entry;
    const res = await run(ctx, args.cursor ?? null);
    const next = res.isDone ? { step: index + 1, cursor: null } : { step: index, cursor: res.continueCursor };
    await ctx.scheduler.runAfter(0, internal.migrations.backfillMembershipTiers, next);
    return `${name}: updated ${res.changed}; continuing in the background.`;
  },
});

/**
 * One-off backfill for discovery pins: gives every profile saved before pins
 * existed `listRank: 0` (not pinned). Until it runs, those rows sort after
 * every other profile, because an unset index field sorts below every number.
 * Safe to re-run: rows that already have a listRank are left alone.
 *
 *   npx convex run --prod migrations:backfillListRank
 *
 * Processes one page per run and schedules itself until every profile is done.
 */
export const backfillListRank = internalMutation({
  args: { cursor: v.optional(v.union(v.string(), v.null())), changed: v.optional(v.number()) },
  handler: async (ctx, args): Promise<string> => {
    const page = await ctx.db.query("profiles").paginate({ numItems: PAGE, cursor: args.cursor ?? null });
    let changed = args.changed ?? 0;
    for (const doc of page.page) {
      if (doc.listRank !== undefined) continue;
      await ctx.db.patch(doc._id, { listRank: 0 });
      changed++;
    }
    if (page.isDone) {
      await logAudit(ctx, { action: "migration.list_rank_done", targetType: "system", metadata: { changed } });
      return `Done: updated ${changed} profiles.`;
    }
    await ctx.scheduler.runAfter(0, internal.migrations.backfillListRank, { cursor: page.continueCursor, changed });
    return `Updated ${changed} so far; continuing in the background.`;
  },
});

/**
 * OBSOLETE: members whose tier covers a profile see its unblurred originals
 * again, so don't run this now; it would strip valid plan features.
 *
 * Originally: faces were blurred for everyone at every membership level, so
 * plans had to stop advertising full or unblurred photos. Removes such features from the
 * stored plans (admins can edit the rest in /admin/plans). Safe to re-run.
 *
 *   npx convex run [--prod] migrations:removeUnblurredPhotoClaims
 */
const UNBLURRED_CLAIM = /unblurred|full[ ,-]*(size )?photos?|original photos?|see (their )?faces?/i;

export const removeUnblurredPhotoClaims = internalMutation({
  args: {},
  handler: async (ctx) => {
    const changed: { plan: string; removed: string[] }[] = [];
    for (const plan of await ctx.db.query("plans").collect()) {
      const removed = plan.features.filter((f) => UNBLURRED_CLAIM.test(f));
      if (!removed.length) continue;
      await ctx.db.patch(plan._id, { features: plan.features.filter((f) => !UNBLURRED_CLAIM.test(f)), updatedAt: Date.now() });
      changed.push({ plan: plan.name, removed });
    }
    if (changed.length) await logAudit(ctx, { action: "migration.remove_unblurred_photo_claims", targetType: "plan", metadata: { changed } });
    return changed;
  },
});
