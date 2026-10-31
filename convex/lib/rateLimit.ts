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
