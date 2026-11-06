import { v } from "convex/values";
import { internal } from "../_generated/api";
import { internalMutation } from "../_generated/server";
import { tryRateLimit } from "../lib/rateLimit";
import { bumpStat } from "../lib/telegram/stats";

const DAY = 24 * 60 * 60 * 1000;

/** Records an update id. Returns false when it was already accepted (a retried delivery). */
export const accept = internalMutation({
  args: { updateId: v.number() },
  handler: async (ctx, { updateId }) => {
    const seen = await ctx.db.query("telegramUpdates").withIndex("by_update", (q) => q.eq("updateId", updateId)).first();
    if (seen) return false;
    await ctx.db.insert("telegramUpdates", { updateId, receivedAt: Date.now() });
    return true;
  },
});

/**
 * Dedupe, per-user rate limit, then schedule processing. Payment updates are
 * never rate limited or dropped.
 */
export const enqueue = internalMutation({
  args: { updateId: v.number(), telegramUserId: v.string(), update: v.any() },
  handler: async (ctx, args) => {
    const seen = await ctx.db.query("telegramUpdates").withIndex("by_update", (q) => q.eq("updateId", args.updateId)).first();
    if (seen) return { scheduled: false, reason: "duplicate" as const };
    await ctx.db.insert("telegramUpdates", { updateId: args.updateId, receivedAt: Date.now() });
    const isPayment = !!args.update?.message?.successful_payment;
    if (!isPayment && args.telegramUserId) {
      const ok = await tryRateLimit(ctx, `tgupd:${args.telegramUserId}`, { max: 30, windowMs: 60 * 1000 });
      if (!ok) return { scheduled: false, reason: "rate_limited" as const };
    }
    await bumpStat(ctx, "updates");
    await ctx.scheduler.runAfter(0, internal.telegram.bot.processUpdate, { update: args.update });
    return { scheduled: true, reason: null };
  },
});

/** Cron: prune bookkeeping tables. Bounded batches; runs hourly. */
export const cleanup = internalMutation({
  args: {},
  handler: async (ctx) => {
    const now = Date.now();
    let removed = 0;
    const updates = await ctx.db.query("telegramUpdates").withIndex("by_received", (q) => q.lt("receivedAt", now - 7 * DAY)).take(500);
    for (const r of updates) await ctx.db.delete(r._id);
    removed += updates.length;
    const tokens = await ctx.db.query("telegramLinkTokens").withIndex("by_expires", (q) => q.lt("expiresAt", now - DAY)).take(200);
    for (const r of tokens) await ctx.db.delete(r._id);
    removed += tokens.length;
    const convos = await ctx.db.query("aiConversations").withIndex("by_updated", (q) => q.lt("updatedAt", now - 30 * DAY)).take(100);
    for (const r of convos) await ctx.db.delete(r._id);
    removed += convos.length;
    const cutoff = new Date(now - 180 * DAY).toISOString().slice(0, 10);
    const active = await ctx.db.query("telegramDailyActive").withIndex("by_day_user", (q) => q.lt("day", cutoff)).take(500);
    for (const r of active) await ctx.db.delete(r._id);
    removed += active.length;
    // Expired Telegram sessions (Convex Auth removes the session itself on refresh).
    const sessions = await ctx.db.query("telegramSessions").take(200);
    for (const s of sessions) if (!(await ctx.db.get(s.sessionId))) await ctx.db.delete(s._id);
    return removed;
  },
});
