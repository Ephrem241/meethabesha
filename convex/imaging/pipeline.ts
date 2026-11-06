"use node";
import { v } from "convex/values";
import { internal } from "../_generated/api";
import { internalAction } from "../_generated/server";
import { processImage } from "./engine";

/**
 * Produces the customer-facing derivative of one photo on the server: reads
 * the private original, finds and blurs every head (or applies the admin's
 * hand-placed / whole-photo choice), stores the result and hands it to
 * photos.finishProcessing. Anything unexpected is reported as "failed", which
 * quarantines the photo; nothing is ever published without this step.
 */
export const processPhoto = internalAction({
  args: { profileId: v.id("profiles"), storageId: v.id("_storage"), attempt: v.number() },
  handler: async (ctx, args) => {
    const job = await ctx.runQuery(internal.photos.getJob, args);
    if (!job) return; // Removed, or superseded by a newer request.

    let result;
    try {
      const original = await ctx.storage.get(args.storageId);
      if (!original) throw new Error("The original file is missing.");
      result = await processImage(Buffer.from(await original.arrayBuffer()), { manualHeads: job.manualHeads, whole: job.wholeBlur });
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      console.error("Photo processing failed", args.profileId, message);
      await ctx.runMutation(internal.photos.finishProcessing, { ...args, outcome: "failed", error: message.slice(0, 300) });
      return;
    }

    if (result.outcome === "needs_review") {
      await ctx.runMutation(internal.photos.finishProcessing, { ...args, outcome: "needs_review", error: result.reason });
      return;
    }
    const blurredStorageId = await ctx.storage.store(new Blob([new Uint8Array(result.jpeg)], { type: "image/jpeg" }));
    await ctx.runMutation(internal.photos.finishProcessing, {
      ...args,
      outcome: "ready",
      blurredStorageId,
      faces: result.heads,
      mode: result.mode,
    });
  },
});
