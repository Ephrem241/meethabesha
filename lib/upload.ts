import type { Id } from "@/convex/_generated/dataModel";

export const ACCEPTED_IMAGES = "image/jpeg,image/png,image/webp,image/avif";
export const MAX_IMAGE_BYTES = 8 * 1024 * 1024;

/** Uploads files to Convex storage via short-lived upload URLs. */
export async function uploadImages(files: File[], getUrl: () => Promise<string>): Promise<Id<"_storage">[]> {
  const ids: Id<"_storage">[] = [];
  for (const file of files) {
    if (!ACCEPTED_IMAGES.split(",").includes(file.type)) throw new Error(`${file.name}: only JPEG, PNG, WebP or AVIF images are allowed.`);
    if (file.size > MAX_IMAGE_BYTES) throw new Error(`${file.name} is larger than 8 MB.`);
    const url = await getUrl();
    const res = await fetch(url, { method: "POST", headers: { "Content-Type": file.type }, body: file });
    if (!res.ok) throw new Error(`Upload failed for ${file.name}`);
    const { storageId } = (await res.json()) as { storageId: Id<"_storage"> };
    ids.push(storageId);
  }
  return ids;
}
