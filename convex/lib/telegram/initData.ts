/**
 * Telegram Mini App `initData` validation (server side only).
 *
 * Per Telegram's spec: the data-check-string is every received field except
 * `hash`, sorted by key, as `key=value` lines joined by "\n". The secret key is
 * HMAC_SHA256(key = "WebAppData", message = bot token), and `hash` must equal
 * hex(HMAC_SHA256(key = secret, message = data-check-string)).
 *
 * Never trust `initDataUnsafe` on the client. Pure module (Web Crypto only),
 * usable from Convex queries, mutations and actions.
 */

export type TelegramWebAppUser = {
  id: number;
  first_name?: string;
  last_name?: string;
  username?: string;
  language_code?: string;
  is_bot?: boolean;
  is_premium?: boolean;
  photo_url?: string;
};

export type InitDataResult =
  | { ok: true; user: TelegramWebAppUser; authDate: number; fields: Record<string, string> }
  | { ok: false; reason: "malformed" | "missing_hash" | "bad_signature" | "expired" | "future" | "no_user" | "bot_user" | "not_configured" };

const MAX_LENGTH = 8192;
const enc = new TextEncoder();

function hexToBytes(hex: string): Uint8Array<ArrayBuffer> | null {
  if (!/^[0-9a-f]{64}$/i.test(hex)) return null;
  const out = new Uint8Array(32);
  for (let i = 0; i < 32; i++) out[i] = parseInt(hex.slice(i * 2, i * 2 + 2), 16);
  return out;
}

async function hmac(key: Uint8Array<ArrayBuffer>, message: string): Promise<Uint8Array<ArrayBuffer>> {
  const k = await crypto.subtle.importKey("raw", key, { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  return new Uint8Array(await crypto.subtle.sign("HMAC", k, enc.encode(message)));
}

/** Parses the raw query string, rejecting duplicate keys (they make the check string ambiguous). */
export function parseInitData(initData: string): Record<string, string> | null {
  if (typeof initData !== "string" || initData.length === 0 || initData.length > MAX_LENGTH) return null;
  const fields: Record<string, string> = {};
  try {
    for (const [k, v] of new URLSearchParams(initData)) {
      if (!k || Object.prototype.hasOwnProperty.call(fields, k)) return null;
      fields[k] = v;
    }
  } catch {
    return null;
  }
  return fields;
}

export function dataCheckString(fields: Record<string, string>) {
  return Object.keys(fields)
    .filter((k) => k !== "hash")
    .sort()
    .map((k) => `${k}=${fields[k]}`)
    .join("\n");
}

/** hex(HMAC_SHA256(HMAC_SHA256("WebAppData", botToken), dataCheckString)). Exported for tests. */
export async function initDataHash(fields: Record<string, string>, botToken: string) {
  const secret = await hmac(enc.encode("WebAppData"), botToken);
  const sig = await hmac(secret, dataCheckString(fields));
  return [...sig].map((b) => b.toString(16).padStart(2, "0")).join("");
}

export async function verifyInitData(
  initData: string,
  botToken: string | undefined,
  opts: { maxAgeSeconds: number; nowMs?: number },
): Promise<InitDataResult> {
  if (!botToken) return { ok: false, reason: "not_configured" };
  const fields = parseInitData(initData);
  if (!fields) return { ok: false, reason: "malformed" };
  const provided = fields.hash ? hexToBytes(fields.hash) : null;
  if (!provided) return { ok: false, reason: "missing_hash" };

  // Constant-time comparison via SubtleCrypto.verify.
  const secret = await hmac(enc.encode("WebAppData"), botToken);
  const key = await crypto.subtle.importKey("raw", secret, { name: "HMAC", hash: "SHA-256" }, false, ["verify"]);
  const valid = await crypto.subtle.verify("HMAC", key, provided, enc.encode(dataCheckString(fields)));
  if (!valid) return { ok: false, reason: "bad_signature" };

  const authDate = Number(fields.auth_date);
  if (!Number.isInteger(authDate) || authDate <= 0) return { ok: false, reason: "malformed" };
  const nowSec = Math.floor((opts.nowMs ?? Date.now()) / 1000);
  if (authDate > nowSec + 300) return { ok: false, reason: "future" };
  if (nowSec - authDate > opts.maxAgeSeconds) return { ok: false, reason: "expired" };

  if (!fields.user) return { ok: false, reason: "no_user" };
  let user: TelegramWebAppUser;
  try {
    user = JSON.parse(fields.user) as TelegramWebAppUser;
  } catch {
    return { ok: false, reason: "malformed" };
  }
  if (!user || typeof user.id !== "number" || !Number.isSafeInteger(user.id) || user.id <= 0) return { ok: false, reason: "no_user" };
  if (user.is_bot) return { ok: false, reason: "bot_user" };
  return { ok: true, user, authDate, fields };
}

/** Max initData age accepted for sign-in (Telegram refreshes it each time the Mini App opens). */
export const SIGN_IN_MAX_AGE_S = 24 * 60 * 60;
/** Stricter max age for linking a Telegram account to a website account. */
export const LINK_MAX_AGE_S = 60 * 60;
