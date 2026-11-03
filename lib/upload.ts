import type { Id } from "@/convex/_generated/dataModel";

export const ACCEPTED_IMAGES = "image/jpeg,image/png,image/webp,image/avif";
export const MAX_IMAGE_BYTES = 8 * 1024 * 1024;

export function checkImage(file: File) {
  if (!ACCEPTED_IMAGES.split(",").includes(file.type)) throw new Error(`${file.name}: only JPEG, PNG, WebP or AVIF images are allowed.`);
  if (file.size > MAX_IMAGE_BYTES) throw new Error(`${file.name} is larger than 8 MB.`);
}

/** Uploads one file or generated image to Convex storage via a short-lived upload URL. */
export async function uploadBlob(blob: Blob, getUrl: () => Promise<string>, label = "image"): Promise<Id<"_storage">> {
  const url = await getUrl();
  const res = await fetch(url, { method: "POST", headers: { "Content-Type": blob.type }, body: blob });
  if (!res.ok) throw new Error(`Upload failed for ${label}`);
  const { storageId } = (await res.json()) as { storageId: Id<"_storage"> };
  return storageId;
}

/** Uploads files to Convex storage via short-lived upload URLs. */
export async function uploadImages(files: File[], getUrl: () => Promise<string>): Promise<Id<"_storage">[]> {
  const ids: Id<"_storage">[] = [];
  for (const file of files) {
    checkImage(file);
    ids.push(await uploadBlob(file, getUrl, file.name));
  }
  return ids;
}
