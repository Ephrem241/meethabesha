import { newId } from "@/lib/server/runtime/ids";
import { database } from "@/lib/server/runtime/sql";
import * as storage from "@/lib/server/runtime/storage";

/**
 * File uploads, for URLs from `ctx.storage.generateUploadUrl()`
 * (`/api/upload?t=<signed grant>`). Returns `{ storageId }`, as Convex did.
 *
 *  - Small files (up to 4 MB) are posted here as the raw body and stored in R2.
 *  - Larger files go straight to R2 (Vercel limits request bodies to 4.5 MB):
 *    `{ start: { contentType, size } }` returns a presigned PUT URL, then
 *    `{ finish: { storageId, contentType, sig } }` records the uploaded file.
 */
export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const DIRECT_LIMIT = 4 * 1024 * 1024;

function bad(message: string, status = 400) {
  return Response.json({ error: message }, { status });
}

export async function POST(req: Request) {
  if (!storage.verifyUploadToken(new URL(req.url).searchParams.get("t"))) return bad("Upload link expired. Please try again.", 403);
  const type = req.headers.get("content-type") ?? "application/octet-stream";

  if (type.startsWith("application/json")) {
    const body = (await req.json().catch(() => null)) as {
      start?: { contentType?: string; size?: number };
      finish?: { storageId?: string; contentType?: string; sig?: string };
    } | null;
    if (body?.start) {
      const contentType = String(body.start.contentType || "application/octet-stream");
      const size = Number(body.start.size);
      if (!Number.isFinite(size) || size <= 0 || size > storage.MAX_UPLOAD_BYTES) return bad("File too large.");
      const storageId = newId("_storage");
      return Response.json({
        storageId,
        uploadUrl: await storage.presignedPutUrl(storageId, contentType),
        sig: storage.signUpload(storageId, contentType),
      });
    }
    if (body?.finish) {
      const { storageId = "", contentType = "", sig = "" } = body.finish;
      if (!storage.verifyUpload(storageId, contentType, sig)) return bad("Bad upload.", 403);
      const head = await storage.headObject(storageId);
      if (!head) return bad("Upload not found.", 404);
      if (head.size > storage.MAX_UPLOAD_BYTES) {
        await storage.deleteObject(storageId);
        return bad("File too large.");
      }
      await storage.recordFile(database().exec, storageId, head.size, head.contentType);
      return Response.json({ storageId });
    }
    return bad("Bad request.");
  }

  const length = Number(req.headers.get("content-length") ?? 0);
  if (length > DIRECT_LIMIT) return bad("File too large for a direct upload.", 413);
  const bytes = await req.arrayBuffer();
  if (bytes.byteLength === 0 || bytes.byteLength > DIRECT_LIMIT) return bad("File too large for a direct upload.", 413);
  const storageId = await storage.store(database().exec, new Blob([bytes], { type }));
  return Response.json({ storageId });
}
