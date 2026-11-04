import { ConvexError, v } from "convex/values";
import type { Doc } from "./_generated/dataModel";
import { internalMutation, mutation, query, type MutationCtx } from "./_generated/server";
import { logAudit } from "./lib/audit";
import { requirePermission } from "./lib/permissions";
import { billingInterval } from "./lib/validators";

function publicPlan(p: Doc<"plans">) {
  return {
    _id: p._id,
    name: p.name,
    code: p.code,
    description: p.description ?? "",
    price: p.price,
    currency: p.currency,
    billingInterval: p.billingInterval,
    contactAllowance: p.contactAllowance,
    features: p.features,
    perks: p.perks,
    isPopular: p.isPopular,
    displayOrder: p.displayOrder,
  };
}
export type PublicPlan = ReturnType<typeof publicPlan>;

/** Active plans, as shown on /plans. Prices come only from the database. */
export const listActive = query({
  args: {},
  handler: async (ctx) => {
    const rows = await ctx.db
      .query("plans")
      .withIndex("by_active_order", (q) => q.eq("isActive", true))
      .collect();
    return rows.map(publicPlan);
  },
});

export const listAll = query({
  args: {},
  handler: async (ctx) => {
    await requirePermission(ctx, "dashboard.read");
    const rows = await ctx.db.query("plans").withIndex("by_order").collect();
    return await Promise.all(
      rows.map(async (p) => ({
        ...publicPlan(p),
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
  contactAllowance: v.number(),
  features: v.array(v.string()),
  advancedFilters: v.boolean(),
  prioritySupport: v.boolean(),
  // Members see profiles of every tier. Optional so older callers keep working.
  allTiers: v.optional(v.boolean()),
  isPopular: v.boolean(),
  isActive: v.boolean(),
  displayOrder: v.number(),
};

function validatePlan(a: {
  name: string; code: string; description?: string; price: number; currency: string;
  contactAllowance: number; features: string[]; displayOrder: number;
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
  return {
    name,
    code,
    description: a.description?.trim().slice(0, 300) || undefined,
    features: a.features.map((f) => f.trim()).filter(Boolean).slice(0, 12).map((f) => f.slice(0, 100)),
  };
}

async function ensureUniqueCode(ctx: MutationCtx, code: string, exceptId?: string) {
  const existing = await ctx.db.query("plans").withIndex("by_code", (q) => q.eq("code", code)).unique();
  if (existing && existing._id !== exceptId) throw new ConvexError("A plan with this code already exists.");
}

export const create = mutation({
  args: planInput,
  handler: async (ctx, a) => {
    const admin = await requirePermission(ctx, "plans.manage");
    const clean = validatePlan(a);
    await ensureUniqueCode(ctx, clean.code);
    const id = await ctx.db.insert("plans", {
      ...clean,
      price: a.price,
      currency: a.currency,
      billingInterval: a.billingInterval,
      contactAllowance: a.contactAllowance,
      perks: { advancedFilters: a.advancedFilters, prioritySupport: a.prioritySupport, allTiers: a.allTiers ?? false },
      isPopular: a.isPopular,
      isActive: a.isActive,
      displayOrder: a.displayOrder,
      updatedAt: Date.now(),
    });
    await logAudit(ctx, { adminId: admin._id, action: "plan.created", targetType: "plan", targetId: id, metadata: { code: clean.code, price: a.price, contactAllowance: a.contactAllowance } });
    return id;
  },
});

/**
 * Updates a plan. Price/allowance changes apply to future purchases only;
 * existing subscriptions keep the credits they were sold.
 */
export const update = mutation({
  args: { id: v.id("plans"), ...planInput },
  handler: async (ctx, { id, ...a }) => {
    const admin = await requirePermission(ctx, "plans.manage");
    const existing = await ctx.db.get(id);
    if (!existing) throw new ConvexError("Plan not found.");
    const clean = validatePlan(a);
    await ensureUniqueCode(ctx, clean.code, id);
    await ctx.db.patch(id, {
      ...clean,
      price: a.price,
      currency: a.currency,
      billingInterval: a.billingInterval,
      contactAllowance: a.contactAllowance,
      perks: { advancedFilters: a.advancedFilters, prioritySupport: a.prioritySupport, allTiers: a.allTiers ?? existing.perks.allTiers ?? false },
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
        allowanceFrom: existing.contactAllowance, allowanceTo: a.contactAllowance,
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

/** Inserts the three starting plans if no plans exist. Prices are editable afterwards. */
export const seedDefaults = internalMutation({
  args: {},
  handler: async (ctx) => {
    const any = await ctx.db.query("plans").first();
    if (any) return "Plans already exist; nothing seeded.";
    const now = Date.now();
    const defaults = [
      { name: "VIP", code: "vip", price: 99, contactAllowance: 3, displayOrder: 1, isPopular: false,
        description: "A simple start for meeting someone new.",
        features: ["3 unique contact unlocks", "Monthly subscription", "Standard discovery"],
        perks: { advancedFilters: false, prioritySupport: false, allTiers: false } },
      { name: "VVIP", code: "vvip", price: 199, contactAllowance: 10, displayOrder: 2, isPopular: true,
        description: "More connections and smarter filters.",
        features: ["10 unique contact unlocks", "Monthly subscription", "Advanced discovery filters", "Priority support"],
        perks: { advancedFilters: true, prioritySupport: true, allTiers: false } },
      { name: "Super VVIP", code: "super-vvip", price: 349, contactAllowance: 30, displayOrder: 3, isPopular: false,
        description: "Everything we offer, with room to explore.",
        features: ["30 unique contact unlocks", "Monthly subscription", "All discovery features", "Premium support"],
        perks: { advancedFilters: true, prioritySupport: true, allTiers: true } },
    ];
    for (const d of defaults) {
      await ctx.db.insert("plans", { ...d, currency: "ETB", billingInterval: "month", isActive: true, updatedAt: now });
    }
    await logAudit(ctx, { action: "plan.seeded", targetType: "plan", metadata: { count: defaults.length } });
    return "Seeded 3 plans.";
  },
});

/**
 * Turns the "sees every profile tier" perk on or off, for plans seeded before
 * the perk existed:
 * npx convex run --prod plans:setAllTiers '{"code":"super-vvip","allTiers":true}'
 */
export const setAllTiers = internalMutation({
  args: { code: v.string(), allTiers: v.boolean() },
  handler: async (ctx, args) => {
    const plan = await ctx.db.query("plans").withIndex("by_code", (q) => q.eq("code", args.code)).unique();
    if (!plan) throw new ConvexError(`No plan with code ${args.code}.`);
    await ctx.db.patch(plan._id, { perks: { ...plan.perks, allTiers: args.allTiers }, updatedAt: Date.now() });
    await logAudit(ctx, { action: "plan.updated", targetType: "plan", targetId: plan._id, metadata: { allTiers: args.allTiers } });
    return `${plan.name}: allTiers = ${args.allTiers}`;
  },
});
