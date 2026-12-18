// @vitest-environment node
import { readFileSync } from "node:fs";
import { PGlite } from "@electric-sql/pglite";
import { pg_trgm } from "@electric-sql/pglite/contrib/pg_trgm";
import { ConvexError } from "convex/values";
import { afterAll, beforeAll, beforeEach, describe, expect, test } from "vitest";
import { api, internal } from "@/convex/_generated/api";
import { identityFromRequest, signIn, signOut } from "../auth";
import { DbImpl } from "./db";
import { newId, TABLE_NUMBERS, tableOfId } from "./ids";
import { FunctionNotFound, processDueJobs, processRecurringJobs, recurringJobs, run, runMutation, runQuery, withMutationCtx, type Identity } from "./runtime";
import { setDatabase, type Database, type Executor } from "./sql";
import { tables } from "./tables";
import { ArgumentError } from "./validate";

/**
 * The runtime against a real Postgres (PGlite, in process) with the
 * production migrations, running real functions from convex/.
 */

let pg: PGlite;
let tableNames: string[] = [];

beforeAll(async () => {
  pg = await PGlite.create({ extensions: { pg_trgm } });
  for (const f of ["0001_init.sql", "0002_runtime.sql", "0005_cron_runs.sql"]) {
    await pg.exec(readFileSync(new URL(`../../../supabase/migrations/${f}`, import.meta.url), "utf8"));
  }
  tableNames = (await pg.query<{ t: string }>(`select tablename as t from pg_tables where schemaname = 'public'`)).rows.map((r) => r.t);
  const wrap = (q: { query: PGlite["query"] }): Executor => async (text, params) => (await q.query(text, params)).rows as Record<string, unknown>[];
  const db: Database = {
    exec: wrap(pg),
    transaction: (mode, fn) =>
      pg.transaction(async (tx) => {
        await tx.query(mode === "write" ? "set transaction isolation level serializable" : "set transaction read only");
        return fn(wrap(tx));
      }),
  };
  setDatabase(db);
  process.env.APP_SECRET = "test-secret";
}, 60_000);

afterAll(async () => {
  setDatabase(null);
  await pg?.close();
});

beforeEach(async () => {
  await pg.exec(`truncate ${tableNames.map((t) => `"${t}"`).join(", ")}`);
});

const write = <T>(fn: (db: DbImpl) => Promise<T>) => withMutationCtx((ctx) => fn(ctx.db));

async function addProfile(fields: Record<string, unknown> = {}) {
  return write(async (db) => {
    const now = Date.now();
    const id = await db.insert("profiles", {
      displayName: "Selam",
      dateOfBirth: "1995-05-05",
      city: "Addis Ababa",
      bio: "Hello",
      interests: ["Music", "Coffee"],
      languages: ["Amharic"],
      datingIntentions: ["Friendship"],
      photos: [],
      verificationStatus: "verified",
      publicationStatus: "published",
      publishedAt: now,
      featured: true,
      listRank: 0,
      searchText: "selam hello",
      createdAt: now,
      updatedAt: now,
      ...fields,
    });
    await db.insert("privateContacts", {
      profileId: id,
      phone: "+251911000111",
      consentStatus: "granted",
      photoConsent: true,
      ageVerifiedAt: now,
      updatedAt: now,
    });
    return id;
  });
}

describe("ids", () => {
  test("ids imported from Convex decode to their table, and new ids round-trip", () => {
    expect(tableOfId("mx702m82j3p7qh3aje64qrbht18jty3r")).toBe("users");
    expect(tableOfId("m5700nt25rfvtph2hd49q3kyks8j5692")).toBe("profiles");
    expect(tableOfId("kg203pcwx5qgr5kemjq30f8wmd8k1z9g")).toBe("_storage");
    for (const t of ["users", "profiles", "blocks", "_storage"]) {
      const id = newId(t);
      expect(id).toMatch(/^[0-9a-hjkmnp-tv-z]{32}$/);
      expect(tableOfId(id)).toBe(t);
    }
    for (const bad of ["", "abc", "x".repeat(32), "mx702m82j3p7qh3aje64qrbht18jty3", null, 42]) expect(tableOfId(bad)).toBeNull();
    // Unique, and below 16384 so every id is 32 characters.
    const numbers = Object.values(TABLE_NUMBERS);
    expect(new Set(numbers).size).toBe(numbers.length);
    for (const n of numbers) expect(n).toBeLessThan(16384);
    // Every table in the schema has a number.
    for (const t of tables().keys()) expect(TABLE_NUMBERS[t], t).toBeDefined();
  });

  test("every schema table exists in the migrations (Convex Auth's unused internals aside)", () => {
    const unused = new Set(["authVerificationCodes", "authVerifiers", "authRateLimits"]);
    for (const t of tables().keys()) if (!unused.has(t)) expect(tableNames, t).toContain(t);
  });
});

describe("db", () => {
  test("documents keep Convex's shape: absent fields stay absent, arrays and objects round-trip", async () => {
    const id = await addProfile({ photos: [{ storageId: "s1", status: "ready", faces: 1 }], listRank: undefined });
    const doc = await write((db) => db.get(id));
    expect(doc).toMatchObject({ _id: id, displayName: "Selam", interests: ["Music", "Coffee"], photos: [{ storageId: "s1", status: "ready", faces: 1 }], featured: true });
    expect(typeof doc!._creationTime).toBe("number");
    expect("listRank" in doc!).toBe(false);
    expect("gender" in doc!).toBe(false);
  });

  test("patch sets and removes fields, replace swaps the document, delete removes it", async () => {
    const id = await addProfile({ gender: "female" });
    await write((db) => db.patch(id, { city: "Hawassa", gender: undefined, interests: [] }));
    let doc = await write((db) => db.get(id));
    expect(doc).toMatchObject({ city: "Hawassa", interests: [] });
    expect("gender" in doc!).toBe(false);

    const { _id, _creationTime, ...rest } = doc!;
    await write((db) => db.replace(id, { ...rest, bio: "New", approximateLocation: undefined }));
    doc = await write((db) => db.get(id));
    expect(doc).toMatchObject({ _id, _creationTime, bio: "New" });

    const contact = await write((db) => db.query("privateContacts").first());
    await write((db) => db.delete(contact!._id as string));
    expect(await write((db) => db.get(contact!._id as string))).toBeNull();
    await expect(write((db) => db.patch(contact!._id as string, { phone: "x" }))).rejects.toThrow(/nonexistent/);
  });

  test("JSON columns hold any value, strings and null included", async () => {
    for (const value of ["text", "", 0, true, null, ["a"], { a: { b: 1 } }]) {
      const id = await write((db) => db.insert("settings", { key: `k${JSON.stringify(value)}`, value, updatedAt: 1 }));
      expect((await write((db) => db.get(id)))?.value).toEqual(value);
    }
  });

  test("unknown fields are refused, like a schema validation error", async () => {
    await expect(write((db) => db.insert("favorites", { userId: newId("users"), profileId: newId("profiles"), createdAt: 1, nope: 1 }))).rejects.toThrow(/not in the schema/);
  });

  test("index ranges, order, filters, take/first/unique and pagination", async () => {
    const ids: string[] = [];
    for (let i = 0; i < 7; i++) ids.push(await addProfile({ displayName: `P${i}`, city: i % 2 ? "Adama" : "Addis Ababa", listRank: i < 2 ? undefined : i }));
    const q = (db: DbImpl) => db.query("profiles");

    // Index order: missing values first ascending, last descending; then _creationTime.
    const asc = await write((db) => q(db).withIndex("by_publication", (r) => r.eq("publicationStatus", "published")).collect());
    expect(asc.map((d) => d.displayName)).toEqual(["P0", "P1", "P2", "P3", "P4", "P5", "P6"]);
    const desc = await write((db) => q(db).withIndex("by_publication", (r) => r.eq("publicationStatus", "published")).order("desc").take(3));
    expect(desc.map((d) => d.displayName)).toEqual(["P6", "P5", "P4"]);

    // Upper bounds include missing values (they sort first); lower bounds don't.
    const lt = await write((db) => q(db).withIndex("by_publication", (r) => r.eq("publicationStatus", "published").lt("listRank", 4)).collect());
    expect(lt.map((d) => d.displayName)).toEqual(["P0", "P1", "P2", "P3"]);
    const gte = await write((db) => q(db).withIndex("by_publication", (r) => r.eq("publicationStatus", "published").gte("listRank", 5)).collect());
    expect(gte.map((d) => d.displayName)).toEqual(["P5", "P6"]);

    // Filters run on what the index returns.
    const adama = await write((db) => q(db).filter((f) => f.and(f.eq(f.field("city"), "Adama"), f.neq(f.field("displayName"), "P3"))).collect());
    expect(adama.map((d) => d.displayName)).toEqual(["P1", "P5"]);
    expect((await write((db) => q(db).filter((f) => f.eq(f.field("displayName"), "P4")).unique()))?._id).toBe(ids[4]);
    await expect(write((db) => q(db).withIndex("by_publication_city", (r) => r.eq("publicationStatus", "published").eq("city", "Adama")).unique())).rejects.toThrow(/more than one/);
    expect(await write((db) => q(db).filter((f) => f.eq(f.field("displayName"), "none")).first())).toBeNull();

    // Pagination with a filter walks the whole range exactly once.
    const seen: string[] = [];
    let cursor: string | null = null;
    for (let guard = 0; guard < 10; guard++) {
      const page: { page: Record<string, unknown>[]; isDone: boolean; continueCursor: string } = await write((db) =>
        q(db).withIndex("by_publication", (r) => r.eq("publicationStatus", "published")).order("desc").filter((f) => f.neq(f.field("city"), "Adama")).paginate({ numItems: 2, cursor }),
      );
      seen.push(...page.page.map((d) => d.displayName as string));
      if (page.isDone) break;
      cursor = page.continueCursor;
    }
    expect(seen).toEqual(["P6", "P4", "P2", "P0"]);
  });

  test("search index: every term must appear", async () => {
    await addProfile({ displayName: "A", searchText: "selam addis coffee" });
    await addProfile({ displayName: "B", searchText: "hana adama music" });
    type SearchBuilder = { search: (f: string, t: string) => { eq: (f: string, v: string) => unknown } };
    const r = await write((db) =>
      db.query("profiles").withSearchIndex("search_text", (s) => (s as SearchBuilder).search("searchText", "add cof").eq("publicationStatus", "published")).collect(),
    );
    expect(r.map((d) => d.displayName)).toEqual(["A"]);
  });

  test("a failed mutation writes nothing", async () => {
    await expect(
      withMutationCtx(async (ctx) => {
        await ctx.db.insert("favorites", { userId: newId("users"), profileId: newId("profiles"), createdAt: 1 });
        throw new ConvexError("nope");
      }),
    ).rejects.toThrow();
    expect((await pg.query(`select count(*)::int as n from favorites`)).rows[0]).toEqual({ n: 0 });
  });
});

describe("functions", () => {
  test("sign up, sign in, call functions as that user, sign out", async () => {
    const { token } = await signIn("password", { flow: "signUp", email: "abebe@example.com", password: "secret123", adult: "true", name: "Abebe" });
    expect(token).toBeTruthy();
    const req = (t: string | null) => new Request("http://localhost/api/rpc", { headers: t ? { authorization: `Bearer ${t}` } : {} });
    const identity = await identityFromRequest(req(token!));
    expect(identity).not.toBeNull();

    const viewer = (await runQuery(api.users.viewer, {}, { identity, visibility: "public" })) as { _id: string; email: string; role: string };
    expect(viewer).toMatchObject({ email: "abebe@example.com", role: "customer" });

    // Wrong password, then the right one (by email, any case).
    await expect(signIn("password", { flow: "signIn", email: "abebe@example.com", password: "wrong-pass1" })).rejects.toThrow(ConvexError);
    const again = await signIn("password", { flow: "signIn", email: "ABEBE@example.com", password: "secret123" });
    expect(again.token).toBeTruthy();

    // Favorites: a mutation and the query that reads it.
    const profileId = await addProfile();
    expect(await runMutation(api.favorites.toggle, { profileId }, { identity, visibility: "public" })).toBe(true);
    expect(await runQuery(api.favorites.myIds, {}, { identity, visibility: "public" })).toEqual([profileId]);
    expect(await runQuery(api.favorites.myIds, {}, { identity: null, visibility: "public" })).toEqual([]);

    await signOut(token);
    expect(await identityFromRequest(req(token!))).toBeNull();
    expect(await identityFromRequest(req(again.token!))).not.toBeNull();
    expect(await identityFromRequest(req("not-a-valid-token-at-all-xx"))).toBeNull();
  });

  test("password reset needs a delivery channel; an unknown email is refused", async () => {
    await signIn("password", { flow: "signUp", email: "a@b.co", password: "secret123", adult: "true" });
    await expect(signIn("password", { flow: "reset", email: "nobody@b.co" })).rejects.toThrow(/couldn't find/);
    // Neither the Telegram bot nor email is configured in tests.
    await expect(signIn("password", { flow: "reset", email: "a@b.co" })).rejects.toThrow(/couldn't send a reset code/);
  });

  test("arguments are validated and internal functions aren't public", async () => {
    await expect(runMutation(api.favorites.toggle, { profileId: "nope" }, { visibility: "public" })).rejects.toThrow(ArgumentError);
    await expect(runMutation(api.favorites.toggle, { profileId: newId("users") }, { visibility: "public" })).rejects.toThrow(ArgumentError);
    await expect(runQuery(api.favorites.myIds, { extra: 1 }, { visibility: "public" })).rejects.toThrow(/unexpected field/);
    await expect(run("plans:seedDefaults", {}, { visibility: "public" })).rejects.toThrow(FunctionNotFound);
    await expect(run("nope:nothing", {}, { visibility: "public" })).rejects.toThrow(FunctionNotFound);
    // A signed-out caller gets the function's own error.
    await expect(runMutation(api.favorites.toggle, { profileId: newId("profiles") }, { identity: null, visibility: "public" })).rejects.toThrow(ConvexError);
  });

  test("a deleted session is refused even with a valid-looking identity", async () => {
    const { token } = await signIn("password", { flow: "signUp", email: "s@b.co", password: "secret123", adult: "true" });
    const identity = (await identityFromRequest(new Request("http://x", { headers: { authorization: `Bearer ${token}` } }))) as NonNullable<Identity>;
    await pg.query(`delete from "authSessions"`);
    expect(await runQuery(api.users.viewer, {}, { identity, visibility: "public" })).toBeNull();
  });

  test("scheduled functions run once, after the transaction commits", async () => {
    const state = { scheduled: false };
    await withMutationCtx(async (ctx) => {
      await ctx.scheduler.runAfter(0, internal.plans.seedDefaults, {});
      await ctx.scheduler.runAfter(60_000, internal.plans.seedDefaults, {});
    }, state);
    expect(state.scheduled).toBe(true);
    expect(await processDueJobs()).toBe(1);
    expect(await processDueJobs()).toBe(0);
    const plans = (await runQuery(api.plans.listActive, {}, { visibility: "public" })) as unknown[];
    expect(plans).toHaveLength(3);
    const jobs = (await pg.query<{ state: string }>(`select state from "scheduledJobs" order by "runAt"`)).rows.map((r) => r.state);
    expect(jobs).toEqual(["success", "pending"]);

    // A job scheduled by a mutation that then fails is never run.
    await expect(
      withMutationCtx(async (ctx) => {
        await ctx.scheduler.runAfter(0, internal.plans.seedDefaults, {});
        throw new Error("rolled back");
      }),
    ).rejects.toThrow();
    expect((await pg.query(`select count(*)::int as n from "scheduledJobs"`)).rows[0]).toEqual({ n: 2 });
  });

  test("recurring jobs: every job in convex/crons.ts is read with its interval", async () => {
    const jobs = await recurringJobs();
    expect(jobs.map((j) => [j.key, j.name, j.everyMs / 60_000])).toEqual([
      ["expire subscriptions", "subscriptions:expireDue", 15],
      ["cancel unpaid payments", "payments:cleanupStalePending", 60],
      ["reprocess outdated photos", "photos:reprocessOutdated", 15],
      ["telegram cleanup", "telegram/updates:cleanup", 60],
      ["meeting sweep", "meetings:sweep", 10],
      ["meeting retention", "meetings:retention", 24 * 60],
    ]);
  });

  test("recurring jobs run once per interval, and a due one runs again", async () => {
    const now = Date.now();
    const [overdue, current] = await write(async (db) => {
      const userId = await db.insert("users", { email: "m@test.local" });
      const planId = await db.insert("plans", {
        name: "VIP", code: "vip", tier: "VIP", price: 1, currency: "ETB", billingInterval: "month", contactAllowance: 1,
        features: [], perks: { advancedFilters: false, prioritySupport: false }, isPopular: false, isActive: true, displayOrder: 1, updatedAt: now,
      });
      const sub = (end: number) => db.insert("subscriptions", {
        userId, planId, planCode: "vip", planName: "VIP", status: "active", startDate: now - 40 * 86_400_000,
        currentPeriodStart: now - 40 * 86_400_000, currentPeriodEnd: end, renewalDate: end, paymentProvider: "manual",
        advancedFilters: false, updatedAt: now,
      });
      return [await sub(now - 60_000), await sub(now + 86_400_000)];
    });
    const statusOf = async (id: string) => ((await pg.query<{ status: string }>(`select status from subscriptions where "_id" = $1`, [id])).rows[0].status);

    const first = await processRecurringJobs();
    expect([...first.ran, ...first.failed].sort()).toEqual((await recurringJobs()).map((j) => j.key).sort());
    expect(first.ran).toContain("expire subscriptions");
    expect(await statusOf(overdue)).toBe("expired");
    expect(await statusOf(current)).toBe("active");

    // Called again a minute later: nothing is due yet, so nothing runs.
    expect(await processRecurringJobs()).toEqual({ ran: [], failed: [] });

    // 15 minutes on (less the slack), the 15-minute jobs are due again; the hourly ones are not.
    await pg.query(`update "cronRuns" set "lastStartedAt" = "lastStartedAt" - $1`, [15 * 60_000 - 29_000]);
    const again = await processRecurringJobs();
    expect([...again.ran, ...again.failed].sort()).toEqual(["expire subscriptions", "reprocess outdated photos", "meeting sweep"].sort());
    const row = (await pg.query<{ lastFinishedAt: number | null }>(`select "lastFinishedAt" from "cronRuns" where name = 'expire subscriptions'`)).rows[0];
    expect(row.lastFinishedAt).toBeGreaterThan(now);
  });

  test("two overlapping callers never run the same recurring job twice", async () => {
    const [a, b] = await Promise.all([processRecurringJobs(), processRecurringJobs()]);
    const all = [...a.ran, ...a.failed, ...b.ran, ...b.failed];
    expect(all.sort()).toEqual((await recurringJobs()).map((j) => j.key).sort());
  });
});
