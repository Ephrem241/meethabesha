import { ConvexError } from "convex/values";
import { HOUR } from "./time";

/**
 * Owner response links and owner Telegram setup links.
 *
 * - Tokens are 32 random bytes (256 bits) from the Web Crypto CSPRNG, base64url (43 chars).
 * - Only an HMAC-SHA256 of the token, keyed with MEETING_RESPONSE_TOKEN_SECRET and
 *   domain-separated per purpose, is ever stored. A database copy alone cannot be
 *   turned back into working links.
 * - Raw tokens exist only in memory while a message is being sent (or once, in the
 *   admin's manual-link dialog). They are never written to the database, to
 *   scheduled-function arguments or to logs.
 */

const TOKEN_RE = /^[A-Za-z0-9_-]{43}$/;
export const OWNER_LINK_TTL_MS = 72 * HOUR;
const MIN_SECRET_LENGTH = 32;

function toBase64Url(bytes: Uint8Array) {
  let bin = "";
  for (const b of bytes) bin += String.fromCharCode(b);
  return btoa(bin).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

export function newToken() {
  return toBase64Url(crypto.getRandomValues(new Uint8Array(32)));
}

export function isTokenShape(token: unknown): token is string {
  return typeof token === "string" && TOKEN_RE.test(token);
}

function secret() {
  const s = process.env.MEETING_RESPONSE_TOKEN_SECRET;
  return s && s.length >= MIN_SECRET_LENGTH ? s : null;
}

export function tokenSecretConfigured() {
  return secret() !== null;
}

let cachedKey: { secret: string; key: Promise<CryptoKey> } | null = null;

function hmacKey(s: string) {
  if (!cachedKey || cachedKey.secret !== s) {
    cachedKey = { secret: s, key: crypto.subtle.importKey("raw", new TextEncoder().encode(s), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]) };
  }
  return cachedKey.key;
}

async function hmacHex(purpose: string, token: string) {
  const s = secret();
  if (!s) throw notConfigured();
  const sig = new Uint8Array(await crypto.subtle.sign("HMAC", await hmacKey(s), new TextEncoder().encode(`${purpose}:${token}`)));
  return [...sig].map((b) => b.toString(16).padStart(2, "0")).join("");
}

/** Stored form of an owner response token. */
export function hashResponseToken(token: string) {
  return hmacHex("meeting-response:v1", token);
}

/** Stored form of an owner Telegram setup token. */
export function hashOwnerLinkToken(token: string) {
  return hmacHex("meeting-owner-link:v1", token);
}

/**
 * Base URL for owner response links: MEETING_RESPONSE_BASE_URL, else SITE_URL.
 * Must be https, except a localhost URL during development. Null if unusable.
 */
export function responseBaseUrl() {
  const raw = (process.env.MEETING_RESPONSE_BASE_URL || process.env.SITE_URL || "").trim().replace(/\/+$/, "");
  if (!raw) return null;
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    return null;
  }
  const local = url.hostname === "localhost" || url.hostname === "127.0.0.1";
  if (url.protocol !== "https:" && !(local && url.protocol === "http:")) return null;
  if (url.search || url.hash || url.username || url.password) return null;
  return raw;
}

export function responseUrl(token: string) {
  const base = responseBaseUrl();
  if (!base) throw notConfigured();
  return `${base}/meeting/respond/${token}`;
}

/** Whether meeting requests can be accepted at all: a token secret and a usable link base URL. */
export function meetingsConfigured() {
  return tokenSecretConfigured() && responseBaseUrl() !== null;
}

export function notConfigured() {
  return new ConvexError({ code: "MEETINGS_NOT_CONFIGURED", message: "Meeting requests are not available yet. Please try again later." });
}
