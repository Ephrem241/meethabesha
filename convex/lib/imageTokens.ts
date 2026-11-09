/**
 * Signed image URLs.
 *
 * Profile photos are never handed out as raw storage URLs (those are permanent
 * and can't be revoked). Every photo is served by the `/img` HTTP action in
 * `convex/images.ts`, which only accepts a token signed here and then
 * re-checks authorization against the live database on every request.
 *
 * Token kinds:
 *  - "p" preview:  the server-made face-blurred derivative, bound to (profile,
 *                  derivative file). What visitors and members whose plan
 *                  doesn't cover the profile get. No expiry (stable, so
 *                  server-rendered pages and link previews work), but revoked
 *                  the moment the profile stops being publicly visible or the
 *                  photo is quarantined or reprocessed.
 *  - "o" original: the unblurred original, bound to (member, profile, file).
 *                  Only minted for members whose active membership covers the
 *                  profile's category, and re-checked against the member's
 *                  current subscription on every request. Expires after 10–15
 *                  minutes.
 *  - "s" staff:    admin panel images, bound to the staff user. Originals need
 *                  profiles.write; blurred derivatives any staff role. Expires
 *                  like "o".
 */

export const IMAGE_BUCKET_MS = 5 * 60 * 1000;
const VERSION = "1";

export type ImageGrant =
  | { kind: "p"; profileId: string; storageId: string }
  | { kind: "o" | "s"; profileId: string; storageId: string; userId: string; expiresAt: number }
  /** Profile inquiry attachment, bound to (message, file, viewer). `profileId` holds the message id. */
  | { kind: "a"; profileId: string; storageId: string; userId: string; expiresAt: number };

const enc = new TextEncoder();

function toBase64Url(bytes: Uint8Array): string {
  let bin = "";
  for (const b of bytes) bin += String.fromCharCode(b);
  return btoa(bin).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function fromBase64Url(s: string): Uint8Array<ArrayBuffer> | null {
  if (!/^[A-Za-z0-9_-]*$/.test(s)) return null;
  try {
    const bin = atob(s.replace(/-/g, "+").replace(/_/g, "/") + "===".slice((s.length + 3) % 4));
    return Uint8Array.from(bin, (c) => c.charCodeAt(0));
  } catch {
    return null;
  }
}

let cached: { material: string; key: Promise<CryptoKey> } | null = null;

/**
 * HMAC key. Uses IMAGE_SIGNING_SECRET when set; otherwise derives a dedicated
 * key from JWT_PRIVATE_KEY (always present on a deployment with working auth),
 * so image URLs work without extra configuration. With neither, signing fails
 * closed.
 */
function signingKey(): Promise<CryptoKey> {
  const explicit = process.env.IMAGE_SIGNING_SECRET;
  const jwt = process.env.JWT_PRIVATE_KEY;
  const material = explicit && explicit.length >= 16 ? `explicit:${explicit}` : jwt ? `derived:${jwt}` : null;
  if (!material) throw new Error("Image signing is not configured: set IMAGE_SIGNING_SECRET.");
  if (cached?.material === material) return cached.key;
  const key = (async () => {
    let raw: Uint8Array<ArrayBuffer>;
    if (material.startsWith("explicit:")) {
      raw = enc.encode(explicit!);
    } else {
      const base = await crypto.subtle.importKey("raw", enc.encode(jwt!), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
      raw = new Uint8Array(await crypto.subtle.sign("HMAC", base, enc.encode("meethabesha:image-urls:v1")));
    }
    return await crypto.subtle.importKey("raw", raw, { name: "HMAC", hash: "SHA-256" }, false, ["sign", "verify"]);
  })();
  cached = { material, key };
  return key;
}

function payloadOf(g: ImageGrant): string {
  const userId = g.kind === "p" ? "" : g.userId;
  const exp = g.kind === "p" ? "" : String(g.expiresAt);
  return [VERSION, g.kind, g.profileId, g.storageId, userId, exp].join(":");
}

export async function signImageGrant(g: ImageGrant): Promise<string> {
  const payload = enc.encode(payloadOf(g));
  const sig = new Uint8Array(await crypto.subtle.sign("HMAC", await signingKey(), payload));
  return `${toBase64Url(payload)}.${toBase64Url(sig)}`;
}

/**
 * Checks the signature (constant time, via SubtleCrypto.verify) and expiry.
 * Returns the grant, or null for anything malformed, forged or expired.
 */
export async function verifyImageToken(token: string, now = Date.now()): Promise<ImageGrant | null> {
  if (token.length > 1024) return null;
  const parts = token.split(".");
  if (parts.length !== 2) return null;
  const payload = fromBase64Url(parts[0]);
  const sig = fromBase64Url(parts[1]);
  if (!payload || !sig || sig.length !== 32) return null;
  const ok = await crypto.subtle.verify("HMAC", await signingKey(), sig, payload);
  if (!ok) return null;
  const [version, kind, profileId, storageId, userId, exp] = new TextDecoder().decode(payload).split(":");
  if (version !== VERSION || !profileId || !storageId) return null;
  if (kind === "p") return { kind, profileId, storageId };
  if (kind !== "o" && kind !== "s" && kind !== "a") return null;
  const expiresAt = Number(exp);
  if (!userId || !Number.isFinite(expiresAt) || expiresAt <= now) return null;
  return { kind, profileId, storageId, userId, expiresAt };
}

/**
 * Expiry for tokens minted by a query. Queries must not depend on the clock for
 * caching, so callers pass a client time bucket that changes every 5 minutes;
 * the expiry itself always comes from the server clock and lands 10–15 minutes
 * ahead, so a result cached for one bucket stays valid for at least 5 minutes.
 */
export function expiringTokenDeadline(now = Date.now()): number {
  return (Math.floor(now / IMAGE_BUCKET_MS) + 3) * IMAGE_BUCKET_MS;
}

export function imageUrl(token: string): string {
  const base = (process.env.CONVEX_SITE_URL ?? "").replace(/\/$/, "");
  return `${base}/img?t=${encodeURIComponent(token)}`;
}

export async function previewImageUrl(profileId: string, blurredStorageId: string) {
  return imageUrl(await signImageGrant({ kind: "p", profileId, storageId: blurredStorageId }));
}

/**
 * Profile inquiry attachment URL for one viewer (the conversation owner or
 * inquiry staff). Served by /inquiry-attachment, never by /img.
 */
export async function inquiryAttachmentUrl(userId: string, messageId: string, storageId: string, expiresAt: number) {
  const token = await signImageGrant({ kind: "a", userId, profileId: messageId, storageId, expiresAt });
  const base = (process.env.CONVEX_SITE_URL ?? "").replace(/\/$/, "");
  return `${base}/inquiry-attachment?t=${encodeURIComponent(token)}`;
}

/** Unblurred original for a member whose membership covers the profile (see images.originals). */
export async function memberOriginalUrl(userId: string, profileId: string, storageId: string, expiresAt: number) {
  return imageUrl(await signImageGrant({ kind: "o", userId, profileId, storageId, expiresAt }));
}

/** Staff-only image URL (admin panel). Customers never receive these. */
export async function staffImageUrl(userId: string, profileId: string, storageId: string, expiresAt: number) {
  return imageUrl(await signImageGrant({ kind: "s", userId, profileId, storageId, expiresAt }));
}
