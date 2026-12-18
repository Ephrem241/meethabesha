import { v } from "convex/values";
import { internal } from "./_generated/api";
import { internalMutation, internalQuery } from "./_generated/server";
import { logAudit } from "./lib/audit";
import { scheduleCopies } from "./r2";
import { BLUR_VERSION, isOutdated, isStuck, markAllForReprocessing, queued, scheduleProcessing, without, type Photo } from "./lib/photos";

/**
 * Bookkeeping for the server face-blur pipeline (convex/imaging/pipeline.ts).
 * The pipeline is the only writer of a photo's blurred derivative.
 */

/** Photos reprocessed per batch, and the gap between their runs. */
const BATCH = 25;
const SPACING_MS = 4000;

/** The blur options for a processing run, or null when the request is stale or the photo is gone. */
export const getJob = internalQuery({
  args: { profileId: v.id("profiles"), storageId: v.id("_storage"), attempt: v.number() },
  handler: async (ctx, a) => {
    const p = await ctx.db.get(a.profileId);
    const ph = p?.photos.find((x) => x.storageId === a.storageId);
    if (!ph || ph.status !== "processing" || ph.attempt !== a.attempt) return null;
    return { manualHeads: ph.manualHeads, wholeBlur: ph.wholeBlur ?? false };
  },
});

/**
 * Records a processing result. A ready result replaces the photo's derivative;
 * needs_review / failed quarantine it: its derivative (if any) is deleted, so
 * nothing about the photo stays visible to customers until an admin fixes it.
 * Results for removed photos or superseded attempts are discarded.
 */
export const finishProcessing = internalMutation({
  args: {
    profileId: v.id("profiles"),
    storageId: v.id("_storage"),
    attempt: v.number(),
    outcome: v.union(v.literal("ready"), v.literal("needs_review"), v.literal("failed")),
    blurredStorageId: v.optional(v.id("_storage")),
    faces: v.optional(v.number()),
    mode: v.optional(v.string()),
    error: v.optional(v.string()),
  },
  handler: async (ctx, a) => {
    const p = await ctx.db.get(a.profileId);
    const ph = p?.photos.find((x) => x.storageId === a.storageId);
    if (!p || !ph || ph.status !== "processing" || ph.attempt !== a.attempt) {
      if (a.blurredStorageId) await ctx.storage.delete(a.blurredStorageId);
      return;
    }
    const now = Date.now();
    let next: Photo;
    if (a.outcome === "ready") {
      if (!a.blurredStorageId) throw new Error("A ready result needs its derivative.");
      next = { ...without(ph, "error"), status: "ready", blurredStorageId: a.blurredStorageId, faces: a.faces ?? 0, blurVersion: BLUR_VERSION, processedAt: now };
    } else {
      next = { ...without(ph, "blurredStorageId", "faces"), status: a.outcome, blurVersion: BLUR_VERSION, processedAt: now, error: a.error ?? "Processing failed." };
    }
    await ctx.db.patch(p._id, { photos: p.photos.map((x) => (x.storageId === a.storageId ? next : x)) });
    const previous = ph.blurredStorageId;
    if (previous && previous !== next.blurredStorageId) await ctx.storage.delete(previous);
    // Serve the photo from Cloudflare R2 from now on (no-op when R2 is not configured).
    if (a.outcome === "ready" && a.blurredStorageId) await scheduleCopies(ctx, [a.storageId, a.blurredStorageId]);
    await logAudit(ctx, {
      action: a.outcome === "ready" ? "photo.blurred" : a.outcome === "needs_review" ? "photo.quarantined" : "photo.processing_failed",
      targetType: "profile",
      targetId: p._id,
      metadata: { blurVersion: BLUR_VERSION, attempt: a.attempt, ...(a.outcome === "ready" ? { heads: a.faces, mode: a.mode } : { reason: a.error }) },
    });
  },
});

/**
 * Queues the next batch of photos made with an older blur (including photos
 * blurred in the browser before server processing existed) and photos whose
 * processing never finished. Re-runs itself until none are left; a cron also
 * calls it, so a deploy that bumps BLUR_VERSION is picked up automatically.
 */
export const reprocessOutdated = internalMutation({
  args: {},
  handler: async (ctx) => {
    const now = Date.now();
    let queuedCount = 0;
    let remaining = false;
    for (const p of await ctx.db.query("profiles").collect()) {
      const due = p.photos.filter((ph) => isOutdated(ph) || isStuck(ph, now));
      if (!due.length) continue;
      if (queuedCount >= BATCH) {
        remaining = true;
        break;
      }
      const take = new Set(due.slice(0, BATCH - queuedCount).map((ph) => ph.storageId));
      if (take.size < due.length) remaining = true;
      const photos = p.photos.map((ph) => (take.has(ph.storageId) ? queued(ph, now) : ph));
      await ctx.db.patch(p._id, { photos });
      await scheduleProcessing(ctx, p._id, photos.filter((ph) => take.has(ph.storageId)), queuedCount * SPACING_MS, SPACING_MS);
      queuedCount += take.size;
    }
    if (remaining) await ctx.scheduler.runAfter(queuedCount * SPACING_MS + 30_000, internal.photos.reprocessOutdated, {});
    return { queued: queuedCount, remaining };
  },
});

/** Reprocesses every photo (CLI: `npx convex run photos:reprocessAll`). Admins use adminProfiles.reprocessAll. */
export const reprocessAll = internalMutation({
  args: {},
  handler: async (ctx) => {
    const count = await markAllForReprocessing(ctx);
    await logAudit(ctx, { action: "photo.reprocess_all", targetType: "profile", metadata: { photos: count, via: "cli" } });
    return count;
  },
});
