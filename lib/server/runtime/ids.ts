import { randomBytes } from "node:crypto";

/**
 * Document ids in Convex's format, so ids imported from Convex and ids made
 * here look the same and every id says which table it belongs to.
 *
 * An id is base32 (Convex's alphabet) of: varint(table number), 16 random
 * bytes, 2 check bytes. Decoding the leading varint gives the table, which is
 * how `db.get(id)` finds a row without being told the table.
 *
 * Numbers of tables that held rows in Convex were read from those rows and must
 * not change. Tables that were empty at the move got new numbers (10101+; below 16384 so every id has the same length).
 */
export const TABLE_NUMBERS: Record<string, number> = {
  auditLogs: 10001,
  authAccounts: 10002,
  authSessions: 10005,
  contactCredits: 10009,
  contactUnlocks: 10010,
  creditAdjustments: 10011,
  favorites: 10012,
  paymentAccounts: 10013,
  payments: 10014,
  plans: 10015,
  privateContacts: 10016,
  profiles: 10017,
  rateLimits: 10018,
  settings: 10021,
  subscriptions: 10022,
  users: 10023,
  discoveryPreferences: 10026,
  profileInquiries: 10027,
  profileInquiryMessages: 10028,
  telegramAccounts: 10029,
  telegramChatState: 10030,
  telegramDailyActive: 10031,
  telegramDailyStats: 10032,
  telegramLinkTokens: 10033,
  telegramSessions: 10034,
  telegramUpdates: 10035,
  meetingAvailability: 10039,
  meetingOwnerChannels: 10041,
  supportConversations: 10044,
  supportMessages: 10045,
  // Empty at the move.
  blocks: 10101,
  reports: 10102,
  removalRequests: 10103,
  pushSubscriptions: 10104,
  meetingOwnerLinkTokens: 10105,
  meetingRequests: 10106,
  meetingResponseTokens: 10107,
  meetingNotifications: 10108,
  meetingAuditLogs: 10109,
  authRefreshTokens: 10110,
  authVerificationCodes: 10111,
  authVerifiers: 10112,
  authRateLimits: 10113,
  r2Files: 10114,
  passwordResets: 10115,
  // System tables.
  _storage: 540,
  _scheduled_functions: 10200,
};

const TABLE_BY_NUMBER = new Map(Object.entries(TABLE_NUMBERS).map(([t, n]) => [n, t]));

const ALPHABET = "0123456789abcdefghjkmnpqrstvwxyz";
const DECODE = new Map([...ALPHABET].map((c, i) => [c, i]));

function encode(bytes: Uint8Array): string {
  let out = "";
  let bits = 0;
  let value = 0;
  for (const b of bytes) {
    value = ((value << 8) | b) & 0xffff;
    bits += 8;
    while (bits >= 5) {
      bits -= 5;
      out += ALPHABET[(value >> bits) & 31];
    }
  }
  if (bits > 0) out += ALPHABET[(value << (5 - bits)) & 31];
  return out;
}

function decode(s: string): number[] | null {
  const out: number[] = [];
  let bits = 0;
  let value = 0;
  for (const c of s) {
    const d = DECODE.get(c);
    if (d === undefined) return null;
    value = ((value << 5) | d) & 0xffff;
    bits += 5;
    if (bits >= 8) {
      bits -= 8;
      out.push((value >> bits) & 255);
    }
  }
  return out;
}

function varint(n: number): number[] {
  const out: number[] = [];
  while (n >= 0x80) {
    out.push((n & 0x7f) | 0x80);
    n >>>= 7;
  }
  out.push(n);
  return out;
}

/** The table an id belongs to, or null if it isn't a well-formed id of a known table. */
export function tableOfId(id: unknown): string | null {
  if (typeof id !== "string" || id.length < 31 || id.length > 37) return null;
  const bytes = decode(id);
  if (!bytes) return null;
  let n = 0;
  let shift = 0;
  let i = 0;
  for (;;) {
    if (i >= bytes.length || i > 3) return null;
    const b = bytes[i++];
    n |= (b & 0x7f) << shift;
    shift += 7;
    if (!(b & 0x80)) break;
  }
  // Table number, 16 id bytes, 2 check bytes.
  if (bytes.length - i !== 18) return null;
  return TABLE_BY_NUMBER.get(n) ?? null;
}

export function newId(table: string): string {
  const n = TABLE_NUMBERS[table];
  if (n === undefined) throw new Error(`No table number for "${table}"`);
  const body = [...varint(n), ...randomBytes(16)];
  let a = 0;
  let b = 0;
  for (const x of body) {
    a = (a + x) % 255;
    b = (b + a) % 255;
  }
  return encode(Uint8Array.from([...body, a, b]));
}
