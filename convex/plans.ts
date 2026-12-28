import { ConvexError, v } from "convex/values";
import type { Doc } from "./_generated/dataModel";
import { internalMutation, mutation, query, type MutationCtx } from "./_generated/server";
import { planTierOf } from "./lib/access";
import { logAudit } from "./lib/audit";
import { liveDiscounts, pricePlan, type Discount } from "./lib/discounts";
import { requirePermission } from "./lib/permissions";
import { stripUnlockCounts } from "./lib/planFeatures";
import { accessibleCategories, TIER_LABEL, tierRank, type MembershipTier } from "./lib/tiers";
import { billingInterval, membershipTier } from "./lib/validators";

function publicPlan(p: Doc<"plans">, live: Discount[]) {
  const tier = planTierOf(p);
  const now = pricePlan(p, live);
  return {
    _id: p._id,
    name: p.name,
    code: p.code,
    description: p.description ?? "",
    // What the customer pays now. With a discount running, `originalPrice` is the regular price.
    price: now.price,
    originalPrice: now.originalPrice,
    discount: now.discount,
    currency: p.currency,
    billingInterval: p.billingInterval,
    contactAllowance: p.contactAllowance,
    // Telegram Stars price (purchases inside Telegram). Null: not sold with Stars.
    starsPrice: now.starsPrice,
    originalStarsPrice: now.originalStarsPrice,
    features: stripUnlockCounts(p.features),
    perks: { advancedFilters: p.perks.advancedFilters, prioritySupport: p.perks.prioritySupport },
    // Membership tier this plan sells, and the profile categories it opens (cumulative).
    tier,
    tierLabel: tier ? TIER_LABEL[tier] : null,
    accessibleCategories: accessibleCategories(tier),
    isPopular: p.isPopular,
    displayOrder: p.displayOrder,
  };
}
export type PublicPlan = ReturnType<typeof publicPlan>;

/** Lowest tier first; plans without a tier last. */
function byTier(a: Doc<"plans">, b: Doc<"plans">) {
  const ta = planTierOf(a);
  const tb = planTierOf(b);
  const d = (ta ? tierRank(ta) : 99) - (tb ? tierRank(tb) : 99);
  return d !== 0 ? d : a.displayOrder - b.displayOrder;
}

/** Active plans, as shown on /plans. Prices come only from the database. */
export const listActive = query({
  args: {},
  handler: async (ctx) => {
    const rows = await ctx.db
      .query("plans")
      .withIndex("by_active_order", (q) => q.eq("isActive", true))
      .collect();
    const live = await liveDiscounts(ctx);
    return rows.sort(byTier).map((p) => publicPlan(p, live));
  },
});

export const listAll = query({
  args: {},
  handler: async (ctx) => {
    await requirePermission(ctx, "dashboard.read");
    const rows = (await ctx.db.query("plans").withIndex("by_order").collect()).sort(byTier);
    const live = await liveDiscounts(ctx);
    return await Promise.all(
      rows.map(async (p) => ({
        ...publicPlan(p, live),
        // Staff see and edit the regular prices; `salePrice` is what customers pay while a discount runs.
        price: p.price,
        starsPrice: p.starsPrice ?? null,
        salePrice: pricePlan(p, live).discount ? pricePlan(p, live).price : null,
        isActive: p.isActive,
        updatedAt: p.updatedAt,
        activeSubscribers: (
          await ctx.db.query("subscriptions").withIndex("by_plan_status", (q) => q.eq("planId", p._id).eq("status", "active")).collect()
        ).filter((s) => s.currentPeriodEnd > Date.now()).length,
      })),
    );
  },
});

const planInput = {
  name: v.string(),
  code: v.string(),
  description: v.optional(v.string()),
  price: v.number(),
  currency: v.string(),
  billingInterval,
  // The membership tier this plan sells. Exactly one plan per tier.
  tier: membershipTier,
  contactAllowance: v.number(),
  starsPrice: v.optional(v.union(v.number(), v.null())),
  features: v.array(v.string()),
  advancedFilters: v.boolean(),
  prioritySupport: v.boolean(),
  isPopular: v.boolean(),
  isActive: v.boolean(),
  displayOrder: v.number(),
};

function validatePlan(a: {
  name: string; code: string; description?: string; price: number; currency: string;
  contactAllowance: number; features: string[]; displayOrder: number; starsPrice?: number | null;
}) {
  const name = a.name.trim();
  const code = a.code.trim().toLowerCase();
  if (name.length < 2 || name.length > 40) throw new ConvexError("Plan name must be 2–40 characters.");
  if (!/^[a-z0-9_-]{2,30}$/.test(code)) throw new ConvexError("Plan code must be 2–30 characters: lowercase letters, numbers, - or _.");
  if (!Number.isFinite(a.price) || a.price <= 0 || a.price > 1_000_000 || Math.round(a.price * 100) !== a.price * 100)
    throw new ConvexError("Price must be a positive amount with at most 2 decimals.");
  if (!/^[A-Z]{3}$/.test(a.currency)) throw new ConvexError("Currency must be a 3-letter ISO code.");
  if (!Number.isInteger(a.contactAllowance) || a.contactAllowance < 1 || a.contactAllowance > 1000)
    throw new ConvexError("Contact allowance must be a whole number between 1 and 1000.");
  if (!Number.isInteger(a.displayOrder)) throw new ConvexError("Display order must be a whole number.");
  if (a.starsPrice !== undefined && a.starsPrice !== null && (!Number.isInteger(a.starsPrice) || a.starsPrice < 1 || a.starsPrice > 100_000))
    throw new ConvexError("Stars price must be a whole number between 1 and 100,000, or empty.");
  return {
    name,
    code,
    description: a.description?.trim().slice(0, 300) || undefined,
    features: stripUnlockCounts(a.features.map((f) => f.trim()).filter(Boolean).slice(0, 12).map((f) => f.slice(0, 100))),
  };
}

/** Plan codes are unique, and each membership tier is sold by exactly one plan. */
async function ensureUnique(ctx: MutationCtx, code: string, tier: MembershipTier, exceptId?: string) {
  const existing = await ctx.db.query("plans").withIndex("by_code", (q) => q.eq("code", code)).unique();
  if (existing && existing._id !== exceptId) throw new ConvexError("A plan with this code already exists.");
  const sameTier = (await ctx.db.query("plans").collect()).find((p) => p._id !== exceptId && planTierOf(p) === tier);
  if (sameTier) throw new ConvexError(`${sameTier.name} already sells the ${TIER_LABEL[tier]} tier. Edit that plan instead.`);
}

export const create = mutation({
  args: planInput,
  handler: async (ctx, a) => {
    const admin = await requirePermission(ctx, "plans.manage");
    const clean = validatePlan(a);
    await ensureUnique(ctx, clean.code, a.tier);
    const id = await ctx.db.insert("plans", {
      ...clean,
      price: a.price,
      currency: a.currency,
      billingInterval: a.billingInterval,
      tier: a.tier,
      contactAllowance: a.contactAllowance,
      starsPrice: a.starsPrice ?? undefined,
      perks: { advancedFilters: a.advancedFilters, prioritySupport: a.prioritySupport },
      isPopular: a.isPopular,
      isActive: a.isActive,
      displayOrder: a.displayOrder,
      updatedAt: Date.now(),
    });
    await logAudit(ctx, { adminId: admin._id, action: "plan.created", targetType: "plan", targetId: id, metadata: { code: clean.code, tier: a.tier, price: a.price, contactAllowance: a.contactAllowance } });
    return id;
  },
});

/**
 * Updates a plan. Price, duration and allowance changes apply to future
 * purchases only; existing subscriptions keep the terms they were sold.
 */
export const update = mutation({
  args: { id: v.id("plans"), ...planInput },
  handler: async (ctx, { id, ...a }) => {
    const admin = await requirePermission(ctx, "plans.manage");
    const existing = await ctx.db.get(id);
    if (!existing) throw new ConvexError("Plan not found.");
    const clean = validatePlan(a);
    await ensureUnique(ctx, clean.code, a.tier, id);
    await ctx.db.patch(id, {
      ...clean,
      price: a.price,
      currency: a.currency,
      billingInterval: a.billingInterval,
      tier: a.tier,
      contactAllowance: a.contactAllowance,
      // Omitted: keep the current Stars price. Null: stop selling with Stars.
      ...(a.starsPrice !== undefined ? { starsPrice: a.starsPrice ?? undefined } : {}),
      perks: { advancedFilters: a.advancedFilters, prioritySupport: a.prioritySupport },
      isPopular: a.isPopular,
      isActive: a.isActive,
      displayOrder: a.displayOrder,
      updatedAt: Date.now(),
    });
    await logAudit(ctx, {
      adminId: admin._id,
      action: "plan.updated",
      targetType: "plan",
      targetId: id,
      metadata: {
        priceFrom: existing.price, priceTo: a.price,
        intervalFrom: existing.billingInterval, intervalTo: a.billingInterval,
        allowanceFrom: existing.contactAllowance, allowanceTo: a.contactAllowance,
        starsFrom: existing.starsPrice ?? null, starsTo: a.starsPrice === undefined ? (existing.starsPrice ?? null) : a.starsPrice,
        tierFrom: planTierOf(existing), tierTo: a.tier,
        activeFrom: existing.isActive, activeTo: a.isActive,
      },
    });
  },
});

export const setActive = mutation({
  args: { id: v.id("plans"), isActive: v.boolean() },
  handler: async (ctx, args) => {
    const admin = await requirePermission(ctx, "plans.manage");
    const p = await ctx.db.get(args.id);
    if (!p) throw new ConvexError("Plan not found.");
    await ctx.db.patch(args.id, { isActive: args.isActive, updatedAt: Date.now() });
    await logAudit(ctx, { adminId: admin._id, action: args.isActive ? "plan.enabled" : "plan.disabled", targetType: "plan", targetId: args.id });
  },
});

/** Inserts the three membership plans if no plans exist. Prices are editable afterwards. */
export const seedDefaults = internalMutation({
  args: {},
  handler: async (ctx) => {
    const any = await ctx.db.query("plans").first();
    if (any) return "Plans already exist; nothing seeded.";
    const now = Date.now();
    const defaults = [
      { name: "VIP", code: "vip", tier: "VIP" as const, price: 99, contactAllowance: 3, displayOrder: 1, isPopular: false,
        description: "A simple start for meeting someone new.",
        features: ["Browse every VIP profile", "Full, unblurred photos of VIP profiles"],
        perks: { advancedFilters: false, prioritySupport: false } },
      { name: "VVIP", code: "vvip", tier: "VVIP" as const, price: 199, contactAllowance: 10, displayOrder: 2, isPopular: true,
        description: "More profiles, more connections and smarter filters.",
        features: ["Browse VIP and VVIP profiles", "Advanced discovery filters", "Priority support"],
        perks: { advancedFilters: true, prioritySupport: true } },
      { name: "Super VVIP", code: "super-vvip", tier: "SUPER_VVIP" as const, price: 349, contactAllowance: 30, displayOrder: 3, isPopular: false,
        description: "Every profile we have, with room to explore.",
        features: ["Browse every profile, Super VVIP included", "Advanced discovery filters", "Premium support"],
        perks: { advancedFilters: true, prioritySupport: true } },
    ];
    for (const d of defaults) {
      await ctx.db.insert("plans", { ...d, currency: "ETB", billingInterval: "month", isActive: true, updatedAt: now });
    }
    await logAudit(ctx, { action: "plan.seeded", targetType: "plan", metadata: { count: defaults.length } });
    return `Seeded ${defaults.length} plans.`;
  },
});
