import { describe, expect, test } from "vitest";
import { initDataHash, verifyInitData } from "./initData";
import { decodeCallback, encodeCallback } from "./callbacks";

const TOKEN = "123456789:TEST-bot-token-for-unit-tests";
const now = Date.UTC(2026, 10, 6, 12, 0, 0);
const nowSec = Math.floor(now / 1000);

async function signed(fields: Record<string, string>, token = TOKEN) {
  return new URLSearchParams({ ...fields, hash: await initDataHash(fields, token) }).toString();
}
const user = JSON.stringify({ id: 7001, first_name: "Abebe", username: "abebe", language_code: "am" });

describe("Telegram Mini App initData validation", () => {
  test("accepts data signed for our bot and returns the user", async () => {
    const res = await verifyInitData(await signed({ auth_date: String(nowSec - 60), query_id: "AAH", user }), TOKEN, { maxAgeSeconds: 3600, nowMs: now });
    expect(res.ok).toBe(true);
    if (res.ok) expect(res.user).toMatchObject({ id: 7001, username: "abebe" });
  });

  test("rejects tampered fields (e.g. a swapped user id)", async () => {
    const good = await signed({ auth_date: String(nowSec), user });
    const tampered = good.replace(encodeURIComponent('"id":7001'), encodeURIComponent('"id":7002'));
    expect(tampered).not.toBe(good);
    expect(await verifyInitData(tampered, TOKEN, { maxAgeSeconds: 3600, nowMs: now })).toEqual({ ok: false, reason: "bad_signature" });
  });

  test("rejects data signed with another bot's token", async () => {
    const other = await signed({ auth_date: String(nowSec), user }, "999:OTHER-token");
    expect(await verifyInitData(other, TOKEN, { maxAgeSeconds: 3600, nowMs: now })).toEqual({ ok: false, reason: "bad_signature" });
  });

  test("rejects stale and future-dated data", async () => {
    expect(await verifyInitData(await signed({ auth_date: String(nowSec - 7200), user }), TOKEN, { maxAgeSeconds: 3600, nowMs: now })).toEqual({ ok: false, reason: "expired" });
    expect(await verifyInitData(await signed({ auth_date: String(nowSec + 3600), user }), TOKEN, { maxAgeSeconds: 3600, nowMs: now })).toEqual({ ok: false, reason: "future" });
  });

  test("rejects missing hash, duplicate keys, bots, missing user and an unconfigured token", async () => {
    expect((await verifyInitData(`auth_date=${nowSec}&user=${encodeURIComponent(user)}`, TOKEN, { maxAgeSeconds: 60, nowMs: now })).ok).toBe(false);
    const dup = `${await signed({ auth_date: String(nowSec), user })}&auth_date=${nowSec}`;
    expect(await verifyInitData(dup, TOKEN, { maxAgeSeconds: 60, nowMs: now })).toEqual({ ok: false, reason: "malformed" });
    const bot = await signed({ auth_date: String(nowSec), user: JSON.stringify({ id: 5, is_bot: true }) });
    expect(await verifyInitData(bot, TOKEN, { maxAgeSeconds: 60, nowMs: now })).toEqual({ ok: false, reason: "bot_user" });
    expect(await verifyInitData(await signed({ auth_date: String(nowSec) }), TOKEN, { maxAgeSeconds: 60, nowMs: now })).toEqual({ ok: false, reason: "no_user" });
    expect(await verifyInitData(await signed({ auth_date: String(nowSec), user }), undefined, { maxAgeSeconds: 60, nowMs: now })).toEqual({ ok: false, reason: "not_configured" });
    expect(await verifyInitData("", TOKEN, { maxAgeSeconds: 60, nowMs: now })).toEqual({ ok: false, reason: "malformed" });
  });
});

describe("bot callback data", () => {
  test("round-trips every code within Telegram's 64-byte limit", () => {
    const id = "k57a2b3c4d5e6f7g8h9j0k1m2n3p4q5r";
    const all = [
      { k: "menu" },
      { k: "discover", reset: true },
      { k: "next" },
      { k: "view", profileId: id },
      { k: "unlockConfirm", profileId: id },
      { k: "reportReason", profileId: id, reason: "underage_concern" },
      { k: "filterAge", band: "26-35" },
      { k: "payStars", planId: id },
      { k: "setLocale", locale: "am" },
    ] as const;
    for (const c of all) {
      const data = encodeCallback(c);
      expect(new TextEncoder().encode(data).length).toBeLessThanOrEqual(64);
      expect(decodeCallback(data)).toEqual(c);
    }
  });

  test("rejects malformed or oversized data", () => {
    for (const bad of [undefined, "", "zz", "u:", "u:../../etc", "u:ABC DEF", "rr:k57a2b3c4d5e6f7g8h9j:99", "fa:1-2", "l:fr", "x".repeat(65)]) {
      expect(decodeCallback(bad)).toBeNull();
    }
  });
});
