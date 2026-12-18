import { randomBytes, scrypt as scryptCb, timingSafeEqual } from "node:crypto";

/**
 * Password hashing compatible with Convex Auth (Lucia's Scrypt), so every
 * password set before the move to Supabase keeps working.
 *
 * Format: `<salt hex>:<key hex>`. The salt is 16 random bytes as lowercase
 * hex, and the hex string itself (not its bytes) is the scrypt salt. The key is
 * scrypt(NFKC(password), salt, N=16384, r=16, p=1, 64 bytes).
 */
const N = 16384;
const R = 16;
const P = 1;
const KEY_LEN = 64;
const MAXMEM = 128 * N * R * 2;

function deriveKey(password: string, salt: string): Promise<Buffer> {
  return new Promise((resolve, reject) =>
    scryptCb(password.normalize("NFKC"), salt, KEY_LEN, { N, r: R, p: P, maxmem: MAXMEM }, (err, key) =>
      err ? reject(err) : resolve(key),
    ),
  );
}

export async function hashPassword(password: string): Promise<string> {
  const salt = randomBytes(16).toString("hex");
  return `${salt}:${(await deriveKey(password, salt)).toString("hex")}`;
}

export async function verifyPassword(hash: string, password: string): Promise<boolean> {
  const parts = hash.split(":");
  if (parts.length !== 2 || !/^[0-9a-f]+$/.test(parts[1]) || parts[1].length !== KEY_LEN * 2) return false;
  const [salt, keyHex] = parts;
  const expected = Buffer.from(keyHex, "hex");
  const actual = await deriveKey(password, salt);
  return timingSafeEqual(actual, expected);
}
