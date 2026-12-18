import { createHash, createHmac, timingSafeEqual } from "node:crypto";
import { AwsClient } from "aws4fetch";
import { presignedGetUrl, putObject, r2Config } from "@/convex/lib/r2";
import { newId } from "./ids";
import type { Executor } from "./sql";

/**
 * Convex's `ctx.storage` on Cloudflare R2. Files live in a private bucket
 * under their storage id; their metadata (size, type, sha256) is in `files`.
 */

const URL_WINDOW_MS = 60 * 60 * 1000;
export const MAX_UPLOAD_BYTES = 10 * 1024 * 1024;

export function requireR2() {
  const c = r2Config();
  if (!c) throw new Error("R2 is not configured: set R2_ACCOUNT_ID, R2_ACCESS_KEY_ID, R2_SECRET_ACCESS_KEY and R2_BUCKET.");
  return c;
}

function client() {
  const c = requireR2();
  return { c, aws: new AwsClient({ accessKeyId: c.accessKeyId, secretAccessKey: c.secretAccessKey, service: "s3", region: "auto" }) };
}

export function objectUrl(storageId: string) {
  const c = requireR2();
  return `https://${c.accountId}.r2.cloudflarestorage.com/${encodeURIComponent(c.bucket)}/${encodeURIComponent(storageId)}`;
}

export async function getUrl(storageId: string): Promise<string> {
  return presignedGetUrl(requireR2(), storageId, URL_WINDOW_MS);
}

export async function getBlob(storageId: string): Promise<Blob | null> {
  const { aws } = client();
  const res = await aws.fetch(objectUrl(storageId));
  if (res.status === 404) return null;
  if (!res.ok) throw new Error(`R2 read failed with HTTP ${res.status}`);
  const type = res.headers.get("content-type") ?? "application/octet-stream";
  return new Blob([await res.arrayBuffer()], { type });
}

export async function headObject(storageId: string): Promise<{ size: number; contentType: string } | null> {
  const { aws } = client();
  const res = await aws.fetch(objectUrl(storageId), { method: "HEAD" });
  if (res.status === 404) return null;
  if (!res.ok) throw new Error(`R2 head failed with HTTP ${res.status}`);
  return { size: Number(res.headers.get("content-length") ?? 0), contentType: res.headers.get("content-type") ?? "application/octet-stream" };
}

export async function deleteObject(storageId: string) {
  const { aws } = client();
  const res = await aws.fetch(objectUrl(storageId), { method: "DELETE" });
  if (!res.ok && res.status !== 404) throw new Error(`R2 delete failed with HTTP ${res.status}`);
}

/** Presigned PUT for a browser upload, valid for 10 minutes. */
export async function presignedPutUrl(storageId: string, contentType: string): Promise<string> {
  const { aws } = client();
  const url = new URL(objectUrl(storageId));
  url.searchParams.set("X-Amz-Expires", "600");
  const signed = await aws.sign(url.toString(), { method: "PUT", headers: { "Content-Type": contentType }, aws: { signQuery: true } });
  return signed.url;
}

export async function recordFile(exec: Executor, id: string, size: number, contentType: string, sha256 = "") {
  await exec(
    `insert into "files" ("_id", "contentType", "size", "sha256") values ($1::text, $2::text, $3::text::bigint, $4::text) on conflict ("_id") do nothing`,
    [id, contentType, String(size), sha256],
  );
}

export async function store(exec: Executor, blob: Blob): Promise<string> {
  const id = newId("_storage");
  const bytes = await blob.arrayBuffer();
  const type = blob.type || "application/octet-stream";
  await putObject(requireR2(), id, bytes, type);
  const sha256 = createHash("sha256").update(Buffer.from(bytes)).digest("base64");
  await recordFile(exec, id, bytes.byteLength, type, sha256);
  return id;
}

export async function remove(exec: Executor, storageId: string) {
  await deleteObject(storageId);
  await exec(`delete from "files" where "_id" = $1::text`, [storageId]);
}

// Upload URLs: `generateUploadUrl()` returns /api/upload?t=<token>, a one-hour grant to upload files.
function secret() {
  const s = process.env.APP_SECRET ?? process.env.IMAGE_SIGNING_SECRET;
  if (!s) throw new Error("APP_SECRET is not set.");
  return s;
}

function sign(payload: string) {
  return createHmac("sha256", secret()).update(payload).digest("base64url");
}

export function siteOrigin() {
  return (process.env.SITE_URL ?? process.env.NEXT_PUBLIC_SITE_URL ?? "http://localhost:3000").replace(/\/$/, "");
}

export function uploadUrl(): string {
  const payload = Buffer.from(JSON.stringify({ exp: Date.now() + 60 * 60 * 1000 })).toString("base64url");
  return `${siteOrigin()}/api/upload?t=${payload}.${sign(payload)}`;
}

export function verifyUploadToken(token: string | null): boolean {
  if (!token) return false;
  const [payload, sig] = token.split(".");
  if (!payload || !sig) return false;
  const expected = Buffer.from(sign(payload));
  const given = Buffer.from(sig);
  if (expected.length !== given.length || !timingSafeEqual(expected, given)) return false;
  try {
    const { exp } = JSON.parse(Buffer.from(payload, "base64url").toString()) as { exp: number };
    return typeof exp === "number" && exp > Date.now();
  } catch {
    return false;
  }
}

/** Signs a pending upload's storage id, so only the uploader can finish it. */
export function signUpload(storageId: string, contentType: string) {
  return sign(`upload:${storageId}:${contentType}`);
}

export function verifyUpload(storageId: string, contentType: string, sig: string) {
  const expected = Buffer.from(signUpload(storageId, contentType));
  const given = Buffer.from(sig);
  return expected.length === given.length && timingSafeEqual(expected, given);
}
