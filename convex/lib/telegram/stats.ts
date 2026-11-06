import type { MutationCtx } from "../../_generated/server";

/**
 * Daily counters for Telegram analytics. One row per (UTC day, metric), plus
 * one row per (day, Telegram user) for daily active users. No message
 * content is ever stored here.
 */
export type TelegramMetric =
  | "updates"
  | "commands"
  | "callbacks"
  | "ai_messages"
  | "ai_blocked"
  | "discover_views"
  | "unlocks_bot"
  | "unlocks_miniapp"
  | "links"
  | "unlinks"
  | "stars_payments"
  | "stars_revenue"
  | "miniapp_signins";

export function dayKey(ts = Date.now()) {
  return new Date(ts).toISOString().slice(0, 10);
}

export async function bumpStat(ctx: MutationCtx, metric: TelegramMetric, by = 1) {
  const day = dayKey();
  const row = await ctx.db
    .query("telegramDailyStats")
    .withIndex("by_day_metric", (q) => q.eq("day", day).eq("metric", metric))
    .unique();
  if (row) await ctx.db.patch(row._id, { count: row.count + by });
  else await ctx.db.insert("telegramDailyStats", { day, metric, count: by });
}

export async function markActive(ctx: MutationCtx, telegramUserId: string) {
  const day = dayKey();
  const row = await ctx.db
    .query("telegramDailyActive")
    .withIndex("by_day_user", (q) => q.eq("day", day).eq("telegramUserId", telegramUserId))
    .unique();
  if (!row) await ctx.db.insert("telegramDailyActive", { day, telegramUserId });
}
