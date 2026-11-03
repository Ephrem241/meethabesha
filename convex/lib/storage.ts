import { ConvexError } from "convex/values";
import type { Id } from "../_generated/dataModel";
import type { MutationCtx } from "../_generated/server";

export const MAX_IMAGE_BYTES = 8 * 1024 * 1024;

/**
 * Checks uploaded files are JPEG/PNG/WebP/AVIF images of at most 8 MB.
 * Invalid files are deleted from storage before throwing.
 */
export async function validateUploadedImages(ctx: MutationCtx, ids: Id<"_storage">[]) {
  for (const id of ids) {
    const meta = await ctx.db.system.get(id);
    if (!meta) throw new ConvexError("Uploaded file not found.");
    if (!meta.contentType || !/^image\/(jpeg|png|webp|avif)$/.test(meta.contentType)) {
      await ctx.storage.delete(id);
      throw new ConvexError("Only JPEG, PNG, WebP or AVIF images are allowed.");
    }
    if (meta.size > MAX_IMAGE_BYTES) {
      await ctx.storage.delete(id);
      throw new ConvexError("Images must be 8 MB or smaller.");
    }
  }
}
