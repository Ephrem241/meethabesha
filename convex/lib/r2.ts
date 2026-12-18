import { AwsClient } from "aws4fetch";

/**
 * Cloudflare R2 (S3-compatible) access for profile photos.
 *
 * Files stay in Convex storage, which remains the source of truth; a copy is
 * kept in a private R2 bucket under the Convex storage id. `/img` still
 * authorizes every request against the live database, then redirects to a
 * short-lived presigned R2 URL, so the image bytes are sent by R2 (free
 * egress) instead of Convex.
 *
 * Configured by R2_ACCOUNT_ID, R2_ACCESS_KEY_ID, R2_SECRET_ACCESS_KEY and
 * R2_BUCKET. With any of them missing, R2 is off and /img streams from Convex
 * as before.
 */

type R2Config = { accountId: string; accessKeyId: string; secretAccessKey: string; bucket: string };

export function r2Config(): R2Config | null {
  const accountId = process.env.R2_ACCOUNT_ID;
  const accessKeyId = process.env.R2_ACCESS_KEY_ID;
  const secretAccessKey = process.env.R2_SECRET_ACCESS_KEY;
  const bucket = process.env.R2_BUCKET;
  if (!accountId || !accessKeyId || !secretAccessKey || !bucket) return null;
  return { accountId, accessKeyId, secretAccessKey, bucket };
}

function client(c: R2Config) {
  return new AwsClient({ accessKeyId: c.accessKeyId, secretAccessKey: c.secretAccessKey, service: "s3", region: "auto" });
}

function objectUrl(c: R2Config, storageId: string) {
  return `https://${c.accountId}.r2.cloudflarestorage.com/${encodeURIComponent(c.bucket)}/${encodeURIComponent(storageId)}`;
}

/** Uploads one file. Throws on failure. */
export async function putObject(c: R2Config, storageId: string, body: ArrayBuffer, contentType: string) {
  // Signed separately and sent with the bytes themselves: a signed Request would carry its body
  // as a stream, which Node sends chunked, and R2 refuses uploads without a Content-Length.
  const signed = await client(c).sign(objectUrl(c, storageId), { method: "PUT", body, headers: { "Content-Type": contentType } });
  const res = await fetch(signed.url, { method: "PUT", headers: signed.headers, body: new Uint8Array(body) });
  if (!res.ok) throw new Error(`R2 upload failed with HTTP ${res.status}`);
}

/**
 * Signing windows. Inside one window every request for the same file gets the
 * same URL, so browsers and Cloudflare can cache the image; each URL stays
 * valid for one extra window after its own ends.
 *  - previews (face-blurred, shown to everyone): 1-hour windows.
 *  - originals and staff images: 10-minute windows, matching their tokens.
 */
export const PREVIEW_WINDOW_MS = 60 * 60 * 1000;
export const ORIGINAL_WINDOW_MS = 10 * 60 * 1000;

function amzDate(ms: number) {
  return new Date(ms).toISOString().replace(/[-:]|\.\d{3}/g, "");
}

/** Presigned GET URL, identical for every call within the same window. */
export async function presignedGetUrl(c: R2Config, storageId: string, windowMs: number, now = Date.now()): Promise<string> {
  const start = Math.floor(now / windowMs) * windowMs;
  const url = new URL(objectUrl(c, storageId));
  url.searchParams.set("X-Amz-Expires", String(Math.floor((2 * windowMs) / 1000)));
  const signed = await client(c).sign(url.toString(), { method: "GET", aws: { signQuery: true, datetime: amzDate(start) } });
  return signed.url;
}
