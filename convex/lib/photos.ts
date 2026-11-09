import { internal } from "../_generated/api";
import type { Doc, Id } from "../_generated/dataModel";
import type { MutationCtx } from "../_generated/server";

/**
 * Global face-blur rules for profile photos.
 *
 * Visitors receive the face-blurred derivative of a photo, produced on the
 * server by convex/imaging. Originals go only to staff with profiles.write and
 * to members whose active membership covers the profile (images.originals). A
 * photo is shown to customers only when `isPublishable` says so; every
 * customer-facing image path (profile data, preview and original URLs, the
 * /img endpoint) goes through it.
 */

/**
 * Version of the server blur. Bump it whenever the detection or blur changes:
 * every photo made with an older version is reprocessed automatically (see
 * photos.reprocessOutdated, run by a cron).
 *   1: server-side detection (face detector + MoveNet) and head smear.
 *   2: soft feathered edge beyond each head (the head itself stays fully covered).
 */
export const BLUR_VERSION = 2;

/** A queued photo that isn't picked up within this time is queued again. */
export const STUCK_AFTER_MS = 15 * 60 * 1000;

export type Photo = Doc<"profiles">["photos"][number];
export type ManualHeadInput = { x: number; y: number; size: number };

/** Customers may see this photo: it has a server-side blurred derivative and isn't quarantined. */
export function isPublishable(ph: Photo): ph is Photo & { blurredStorageId: Id<"_storage"> } {
  return !!ph.blurredStorageId && ph.status !== "needs_review" && ph.status !== "failed";
}

/** True when the photo was made with an older blur (or in the browser) and should be redone. */
export function isOutdated(ph: Photo): boolean {
  return ph.status !== "processing" && ph.blurVersion !== BLUR_VERSION;
}

export function isStuck(ph: Photo, now: number): boolean {
  return ph.status === "processing" && (ph.queuedAt ?? 0) < now - STUCK_AFTER_MS;
}

/** Copies a photo without the given keys (Convex documents can't hold `undefined`). */
export function without<K extends keyof Photo>(ph: Photo, ...keys: K[]): Photo {
  const out = { ...ph };
  for (const k of keys) delete out[k];
  return out;
}

/**
 * The photo queued for (re)processing with a new attempt number. Any live
 * derivative stays up until the new result replaces it. `mode` changes how it
 * is blurred: auto-detect (default), the whole photo, or hand-placed heads;
 * omitted, the photo keeps its current mode (so hand-placed blurs survive
 * algorithm updates).
 */
export function queued(ph: Photo, now: number, mode?: { manualHeads?: ManualHeadInput[]; wholeBlur?: boolean }): Photo {
  let next = without(ph, "error");
  if (mode) {
    next = without(next, "manualHeads", "wholeBlur");
    if (mode.wholeBlur) next.wholeBlur = true;
    else if (mode.manualHeads?.length) next.manualHeads = mode.manualHeads;
  }
  return { ...next, status: "processing", attempt: (ph.attempt ?? 0) + 1, queuedAt: now };
}

/** A newly uploaded original, queued for its first processing. Not shown to anyone until processed. */
export function newPhoto(storageId: Id<"_storage">, now: number): Photo {
  return { storageId, status: "processing", attempt: 1, queuedAt: now };
}

/**
 * Marks every photo (not already queued) as made with an older blur and starts
 * the reprocessing batches (photos.reprocessOutdated). Returns how many photos
 * will be reprocessed.
 */
export async function markAllForReprocessing(ctx: MutationCtx): Promise<number> {
  let count = 0;
  for (const p of await ctx.db.query("profiles").collect()) {
    const due = p.photos.filter((ph) => ph.status !== "processing");
    if (!due.length) continue;
    await ctx.db.patch(p._id, { photos: p.photos.map((ph) => (ph.status === "processing" ? ph : { ...ph, blurVersion: 0 })) });
    count += due.length;
  }
  await ctx.scheduler.runAfter(0, internal.photos.reprocessOutdated, {});
  return count;
}

/**
 * Schedules the server pipeline for already-saved queued photos, `spacingMs`
 * apart so a large batch doesn't run all at once.
 */
export async function scheduleProcessing(ctx: MutationCtx, profileId: Id<"profiles">, photos: Photo[], startDelayMs = 0, spacingMs = 0): Promise<void> {
  for (const [i, ph] of photos.entries()) {
    await ctx.scheduler.runAfter(startDelayMs + i * spacingMs, internal.imaging.pipeline.processPhoto, {
      profileId,
      storageId: ph.storageId,
      attempt: ph.attempt ?? 1,
    });
  }
}
