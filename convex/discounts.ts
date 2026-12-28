import { ConvexError, v } from "convex/values";
import type { Id } from "./_generated/dataModel";
import { mutation, query, type QueryCtx } from "./_generated/server";
import { logAudit } from "./lib/audit";
import { DISCOUNT_ROW_PREFIX, discountRows, MAX_DISCOUNT_PERCENT, type Discount } from "./lib/discounts";
import { requirePermission } from "./lib/permissions";
import { MEMBERSHIP_TIERS } from "./lib/tiers";
import { membershipTier } from "./lib/validators";

/** Admin control of the discounts on membership prices. The rules are in lib/discounts.ts. */

/** Every discount, newest first. */
export const list = query({
  args: {},
  handler: async (ctx) => {
    await requirePermission(ctx, "discounts.manage");
    return (await discountRows(ctx)).sort((a, b) => b._creationTime - a._creationTime);
  },
});

const discountInput = {
  title: v.string(),
  percent: v.number(),
  tiers: v.array(membershipTier),
  startsAt: v.union(v.number(), v.null()),
  endsAt: v.union(v.number(), v.null()),
  isActive: v.boolean(),
};

function validate(a: Discount): Discount {
  const title = a.title.trim();
  if (title.length < 2 || title.length > 60) throw new ConvexError("Title must be 2–60 characters.");
  if (!Number.isInteger(a.percent) || a.percent < 1 || a.percent > MAX_DISCOUNT_PERCENT)
    throw new ConvexError(`Discount must be a whole number between 1 and ${MAX_DISCOUNT_PERCENT} percent.`);
  for (const t of [a.startsAt, a.endsAt]) if (t !== null && !Number.isFinite(t)) throw new ConvexError("Enter a valid date.");
  if (a.startsAt !== null && a.endsAt !== null && a.endsAt <= a.startsAt) throw new ConvexError("The end must be after the start.");
  return { title, percent: a.percent, tiers: MEMBERSHIP_TIERS.filter((t) => a.tiers.includes(t)), startsAt: a.startsAt, endsAt: a.endsAt, isActive: a.isActive };
}

/** The settings row of a discount. Other settings can't be reached through these functions. */
async function requireDiscount(ctx: QueryCtx, id: Id<"settings">) {
  const row = await ctx.db.get(id);
  if (!row || !row.key.startsWith(DISCOUNT_ROW_PREFIX)) throw new ConvexError("Discount not found.");
  return { row, discount: row.value as Discount };
}

export const create = mutation({
  args: discountInput,
  handler: async (ctx, args) => {
    const admin = await requirePermission(ctx, "discounts.manage");
    const value = validate(args);
    if (value.endsAt !== null && value.endsAt <= Date.now()) throw new ConvexError("The end date has already passed.");
    const id = await ctx.db.insert("settings", { key: DISCOUNT_ROW_PREFIX + crypto.randomUUID(), value, updatedAt: Date.now(), updatedBy: admin._id });
    await logAudit(ctx, { adminId: admin._id, action: "discount.created", targetType: "discount", targetId: id, metadata: value });
    return id;
  },
});

/** Payments already started keep the amount they were started with. */
export const update = mutation({
  args: { id: v.id("settings"), ...discountInput },
  handler: async (ctx, { id, ...args }) => {
    const admin = await requirePermission(ctx, "discounts.manage");
    const { discount } = await requireDiscount(ctx, id);
    const value = validate(args);
    await ctx.db.patch(id, { value, updatedAt: Date.now(), updatedBy: admin._id });
    await logAudit(ctx, { adminId: admin._id, action: "discount.updated", targetType: "discount", targetId: id, metadata: { from: discount, to: value } });
  },
});

export const setActive = mutation({
  args: { id: v.id("settings"), isActive: v.boolean() },
  handler: async (ctx, args) => {
    const admin = await requirePermission(ctx, "discounts.manage");
    const { discount } = await requireDiscount(ctx, args.id);
    await ctx.db.patch(args.id, { value: { ...discount, isActive: args.isActive }, updatedAt: Date.now(), updatedBy: admin._id });
    await logAudit(ctx, { adminId: admin._id, action: args.isActive ? "discount.enabled" : "discount.disabled", targetType: "discount", targetId: args.id, metadata: { title: discount.title } });
  },
});

export const remove = mutation({
  args: { id: v.id("settings") },
  handler: async (ctx, args) => {
    const admin = await requirePermission(ctx, "discounts.manage");
    const { discount } = await requireDiscount(ctx, args.id);
    await ctx.db.delete(args.id);
    await logAudit(ctx, { adminId: admin._id, action: "discount.deleted", targetType: "discount", targetId: args.id, metadata: { title: discount.title, percent: discount.percent } });
  },
});
