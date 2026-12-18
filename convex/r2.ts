import { v } from "convex/values";
import { internal } from "./_generated/api";
import type { Id } from "./_generated/dataModel";
import { internalAction, internalMutation, internalQuery, type MutationCtx } from "./_generated/server";
import { putObject, r2Config } from "./lib/r2";

/**
 * Copies profile photos (originals and their blurred derivatives) from Convex
 * storage to Cloudflare R2. See convex/lib/r2.ts.
 */

/** Gap between scheduled copies, so a backfill doesn't burst. */
const SPACING_MS = 500;

export const isCopied = internalQuery({
  args: { storageId: v.id("_storage") },
  handler: async (ctx, { storageId }) =>
    !!(await ctx.db
      .query("r2Files")
      .withIndex("by_storage", (q) => q.eq("storageId", storageId))
      .first()),
});

export const recordCopy = internalMutation({
  args: { storageId: v.id("_storage"), contentType: v.string() },
  handler: async (ctx, a) => {
    const existing = await ctx.db
      .query("r2Files")
      .withIndex("by_storage", (q) => q.eq("storageId", a.storageId))
      .first();
    if (!existing) await ctx.db.insert("r2Files", { ...a, copiedAt: Date.now() });
  },
});

/** Copies one stored file to R2. Does nothing when R2 is not configured or the file is already there. */
export const copyFile = internalAction({
  args: { storageId: v.id("_storage") },
  handler: async (ctx, { storageId }) => {
    const config = r2Config();
    if (!config) return;
    if (await ctx.runQuery(internal.r2.isCopied, { storageId })) return;
    const blob = await ctx.storage.get(storageId);
    if (!blob) return; // Deleted meanwhile.
    const contentType = blob.type || "application/octet-stream";
    await putObject(config, storageId, await blob.arrayBuffer(), contentType);
    await ctx.runMutation(internal.r2.recordCopy, { storageId, contentType });
  },
});

/** Schedules copies of the given files, spaced out. */
export async function scheduleCopies(ctx: MutationCtx, ids: Id<"_storage">[], startMs = 0) {
  if (!r2Config()) return;
  let i = 0;
  for (const storageId of ids) {
    await ctx.scheduler.runAfter(startMs + i * SPACING_MS, internal.r2.copyFile, { storageId });
    i++;
  }
}

/**
 * Copies every profile photo not yet in R2 (run once after setting up R2:
 * `npx convex run --prod r2:backfill`). Returns how many copies were scheduled.
 */
export const backfill = internalMutation({
  args: {},
  handler: async (ctx) => {
    if (!r2Config()) throw new Error("R2 is not configured: set R2_ACCOUNT_ID, R2_ACCESS_KEY_ID, R2_SECRET_ACCESS_KEY and R2_BUCKET.");
    const copied = new Set((await ctx.db.query("r2Files").collect()).map((f) => f.storageId));
    const ids: Id<"_storage">[] = [];
    for (const p of await ctx.db.query("profiles").collect()) {
      for (const ph of p.photos) {
        for (const id of [ph.storageId, ph.blurredStorageId]) {
          if (id && !copied.has(id)) {
            copied.add(id);
            ids.push(id);
          }
        }
      }
    }
    await scheduleCopies(ctx, ids);
    return ids.length;
  },
});
