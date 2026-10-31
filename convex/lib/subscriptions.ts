import type { Doc, Id } from "../_generated/dataModel";
import type { QueryCtx } from "../_generated/server";

/** The user's subscription that currently authorizes unlocks, if any. */
export async function getActiveSubscription(
  ctx: QueryCtx,
  userId: Id<"users">,
  now = Date.now(),
): Promise<Doc<"subscriptions"> | null> {
  const subs = await ctx.db
    .query("subscriptions")
    .withIndex("by_user_status", (q) => q.eq("userId", userId).eq("status", "active"))
    .collect();
  return subs.find((s) => s.currentPeriodEnd > now && s.currentPeriodStart <= now) ?? null;
}

export async function getCreditsForSubscription(ctx: QueryCtx, subscriptionId: Id<"subscriptions">) {
  return await ctx.db
    .query("contactCredits")
    .withIndex("by_subscription", (q) => q.eq("subscriptionId", subscriptionId))
    .unique();
}
