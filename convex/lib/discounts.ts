import type { Doc } from "../_generated/dataModel";
import type { QueryCtx } from "../_generated/server";
import { planTierOf } from "./access";
import type { MembershipTier } from "./tiers";

/**
 * Discounts on membership prices, posted by admins in /admin/discounts.
 *
 * Each discount is one row in `settings` under `discount:<random>`. Plans keep
 * their regular price; `pricePlan` works out what a customer pays now. Every
 * price shown and every payment started goes through it, so the amount charged
 * is always the amount advertised.
 */

export const DISCOUNT_ROW_PREFIX = "discount:";
/** First key after every discount row (";" follows ":"). */
const DISCOUNT_ROW_END = "discount;";

export const MAX_DISCOUNT_PERCENT = 90;

export type Discount = {
  title: string;
  /** Whole percent off, 1 to MAX_DISCOUNT_PERCENT. */
  percent: number;
  /** Membership tiers it applies to. Empty: every plan. */
  tiers: MembershipTier[];
  /** Null: starts immediately / never ends. */
  startsAt: number | null;
  endsAt: number | null;
  isActive: boolean;
};

export async function discountRows(ctx: QueryCtx) {
  const rows = await ctx.db
    .query("settings")
    .withIndex("by_key", (q) => q.gte("key", DISCOUNT_ROW_PREFIX).lt("key", DISCOUNT_ROW_END))
    .collect();
  return rows.map((row) => ({ _id: row._id, _creationTime: row._creationTime, updatedAt: row.updatedAt, ...(row.value as Discount) }));
}

export function isLive(d: Discount, now: number) {
  return d.isActive && (d.startsAt === null || d.startsAt <= now) && (d.endsAt === null || d.endsAt > now);
}

/** The discounts running right now. */
export async function liveDiscounts(ctx: QueryCtx): Promise<Discount[]> {
  const now = Date.now();
  return (await discountRows(ctx)).filter((d) => isLive(d, now));
}

/** Rounded to a whole Birr / Star, and never below 1 (or below the regular price, if that is less than 1). */
function reduced(price: number, percent: number) {
  return Math.max(Math.min(1, price), Math.min(price, Math.round((price * (100 - percent)) / 100)));
}

/** What a plan costs now. Discounts don't add up: the largest one that covers the plan applies. */
export function pricePlan(plan: Doc<"plans">, live: Discount[]) {
  const tier = planTierOf(plan);
  const regularStars = plan.starsPrice ?? null;
  const best = live
    .filter((d) => d.tiers.length === 0 || (tier !== null && d.tiers.includes(tier)))
    .reduce<Discount | null>((a, d) => (a && a.percent >= d.percent ? a : d), null);
  const price = best ? reduced(plan.price, best.percent) : plan.price;
  // Too small a price to reduce: show no discount.
  if (!best || price >= plan.price) return { price: plan.price, starsPrice: regularStars, originalPrice: null, originalStarsPrice: null, discount: null };
  const starsPrice = regularStars === null ? null : reduced(regularStars, best.percent);
  return {
    price,
    starsPrice,
    originalPrice: plan.price,
    originalStarsPrice: starsPrice !== null && regularStars !== null && starsPrice < regularStars ? regularStars : null,
    discount: { title: best.title, percent: best.percent, endsAt: best.endsAt },
  };
}

/** The price to charge for a plan at this moment. */
export async function currentPrice(ctx: QueryCtx, plan: Doc<"plans">) {
  return pricePlan(plan, await liveDiscounts(ctx));
}
