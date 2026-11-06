import { ConvexError } from "convex/values";
import type { MutationCtx } from "../_generated/server";

/** Fixed-window rate limiter backed by a table. Throws when the limit is exceeded. */
export async function enforceRateLimit(
  ctx: MutationCtx,
  key: string,
  { max, windowMs }: { max: number; windowMs: number },
) {
  const now = Date.now();
  const row = await ctx.db
    .query("rateLimits")
    .withIndex("by_key", (q) => q.eq("key", key))
    .unique();
  if (!row) {
    await ctx.db.insert("rateLimits", { key, windowStart: now, count: 1 });
    return;
  }
  if (now - row.windowStart >= windowMs) {
    await ctx.db.patch(row._id, { windowStart: now, count: 1 });
    return;
  }
  if (row.count >= max) {
    throw new ConvexError({ code: "RATE_LIMITED", message: "Too many requests. Please try again later." });
  }
  await ctx.db.patch(row._id, { count: row.count + 1 });
}

/**
 * Non-throwing variant: returns false when the limit is exceeded (the counter
 * is still recorded). Use where a rejected request must not roll back the
 * surrounding mutation, e.g. dropping excess Telegram updates.
 */
export async function tryRateLimit(ctx: MutationCtx, key: string, opts: { max: number; windowMs: number }) {
  try {
    await enforceRateLimit(ctx, key, opts);
    return true;
  } catch {
    return false;
  }
}
