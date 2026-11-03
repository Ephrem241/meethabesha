import type { Id } from "@/convex/_generated/dataModel";
import { blurFaces, type BlurResult } from "./face-blur";
import { checkImage, uploadBlob } from "./upload";

/** A photo picked in the admin, with its face-blurred copy generated locally. */
export type PreparedPhoto = {
  file: File;
  originalUrl: string;
  blurred: BlurResult;
  blurredUrl: string;
};

export async function preparePhoto(file: File): Promise<PreparedPhoto> {
  checkImage(file);
  const blurred = await blurFaces(file);
  return { file, originalUrl: URL.createObjectURL(file), blurred, blurredUrl: URL.createObjectURL(blurred.blob) };
}

/** Replaces the blurred copy with a whole-photo blur (for when detection missed a face). */
export async function blurWholePhoto(p: PreparedPhoto): Promise<PreparedPhoto> {
  URL.revokeObjectURL(p.blurredUrl);
  const blurred = await blurFaces(p.file, { whole: true });
  return { ...p, blurred, blurredUrl: URL.createObjectURL(blurred.blob) };
}

export function releasePhoto(p: PreparedPhoto) {
  URL.revokeObjectURL(p.originalUrl);
  URL.revokeObjectURL(p.blurredUrl);
}

/** Uploads each original and its blurred copy; returns the pairs for create/addPhotos. */
export async function uploadPreparedPhotos(
  photos: PreparedPhoto[],
  getUrl: () => Promise<string>,
): Promise<{ storageId: Id<"_storage">; blurredStorageId: Id<"_storage"> }[]> {
  const out = [];
  for (const p of photos) {
    const storageId = await uploadBlob(p.file, getUrl, p.file.name);
    const blurredStorageId = await uploadBlob(p.blurred.blob, getUrl, `${p.file.name} (blurred)`);
    out.push({ storageId, blurredStorageId });
  }
  return out;
}
