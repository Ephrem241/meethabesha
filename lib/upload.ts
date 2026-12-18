import type { Id } from "@/convex/_generated/dataModel";

export const ACCEPTED_IMAGES = "image/jpeg,image/png,image/webp,image/avif";
export const MAX_IMAGE_BYTES = 8 * 1024 * 1024;

export function checkImage(file: File) {
  if (!ACCEPTED_IMAGES.split(",").includes(file.type)) throw new Error(`${file.name}: only JPEG, PNG, WebP or AVIF images are allowed.`);
  if (file.size > MAX_IMAGE_BYTES) throw new Error(`${file.name} is larger than 8 MB.`);
}

/** Files up to this size are posted to the upload URL itself; larger ones go straight to storage. */
const DIRECT_UPLOAD_LIMIT = 4 * 1024 * 1024;

/** Uploads one file or generated image to storage via a short-lived upload URL (see app/api/upload). */
export async function uploadBlob(blob: Blob, getUrl: () => Promise<string>, label = "image"): Promise<Id<"_storage">> {
  const url = await getUrl();
  const type = blob.type || "application/octet-stream";
  if (blob.size <= DIRECT_UPLOAD_LIMIT) {
    const res = await fetch(url, { method: "POST", headers: { "Content-Type": type }, body: blob });
    if (!res.ok) throw new Error(`Upload failed for ${label}`);
    return ((await res.json()) as { storageId: Id<"_storage"> }).storageId;
  }
  const json = (body: unknown) => ({ method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  const start = await fetch(url, json({ start: { contentType: type, size: blob.size } }));
  if (!start.ok) throw new Error(`Upload failed for ${label}`);
  const { storageId, uploadUrl, sig } = (await start.json()) as { storageId: string; uploadUrl: string; sig: string };
  const put = await fetch(uploadUrl, { method: "PUT", headers: { "Content-Type": type }, body: blob });
  if (!put.ok) throw new Error(`Upload failed for ${label}`);
  const finish = await fetch(url, json({ finish: { storageId, contentType: type, sig } }));
  if (!finish.ok) throw new Error(`Upload failed for ${label}`);
  return ((await finish.json()) as { storageId: Id<"_storage"> }).storageId;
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
