import { getFunctionName } from "convex/server";
import { ConvexError, jsonToConvex, type JSONValue } from "convex/values";
import { DbImpl } from "./db";
import { newId } from "./ids";
import { modules } from "./modules.gen";
import { database, type Executor } from "./sql";
import * as storage from "./storage";
import { validateArgs } from "./validate";

/**
 * Runs the functions in convex/ (queries, mutations, actions, HTTP actions)
 * on Postgres and R2, with the same `ctx` they had on Convex:
 *
 *  - a query runs in a read-only transaction;
 *  - a mutation runs in one serializable transaction, retried on conflicts,
 *    and nested `runQuery`/`runMutation` calls join it;
 *  - an action runs outside any transaction; each of its `runQuery` and
 *    `runMutation` calls is its own transaction;
 *  - `ctx.scheduler` writes to `scheduledJobs` (in the caller's transaction),
 *    and `processDueJobs` runs what is due.
 */

export type Identity = { userId: string; sessionId: string } | null;
export type Visibility = "public" | "internal";
type Kind = "query" | "mutation" | "action";

type RegisteredFn = {
  _handler: (ctx: unknown, args: unknown) => unknown;
  exportArgs?: () => string;
  isQuery?: boolean;
  isMutation?: boolean;
  isAction?: boolean;
  isPublic?: boolean;
  isInternal?: boolean;
};

export class FunctionNotFound extends Error {}

/** Shared by everything one request runs, so the route can start due jobs afterwards. */
export type RunState = { scheduled: boolean };

function kindOf(fn: RegisteredFn): Kind {
  return fn.isQuery ? "query" : fn.isMutation ? "mutation" : "action";
}

function nameOf(ref: unknown): string {
  return typeof ref === "string" ? ref : getFunctionName(ref as never);
}

export async function resolve(name: string, visibility: Visibility): Promise<{ fn: RegisteredFn; kind: Kind }> {
  const [path, exportName = "default"] = name.split(":");
  const load = modules[path.replace(/\.js$/, "")];
  if (!load) throw new FunctionNotFound(`Could not find function ${name}`);
  const fn = (await load())[exportName] as RegisteredFn | undefined;
  if (!fn || typeof fn._handler !== "function" || (!fn.isQuery && !fn.isMutation && !fn.isAction)) {
    throw new FunctionNotFound(`Could not find function ${name}`);
  }
  if (visibility === "public" && !fn.isPublic) throw new FunctionNotFound(`Could not find public function ${name}`);
  return { fn, kind: kindOf(fn) };
}

function authFor(identity: Identity) {
  return {
    getUserIdentity: async () => {
      if (!identity) return null;
      const issuer = storage.siteOrigin();
      const subject = `${identity.userId}|${identity.sessionId}`;
      return { subject, issuer, tokenIdentifier: `${issuer}|${subject}` };
    },
  };
}

function schedulerFor(exec: Executor, state: RunState) {
  const schedule = async (runAt: number, ref: unknown, args: unknown = {}) => {
    const id = newId("_scheduled_functions");
    await exec(
      `insert into "scheduledJobs" ("_id", "name", "args", "runAt", "state") values ($1::text, $2::text, $3::text::jsonb, $4::text::double precision, 'pending')`,
      [id, nameOf(ref), JSON.stringify(args ?? {}), String(runAt)],
    );
    state.scheduled = true;
    return id;
  };
  return {
    runAfter: (delayMs: number, ref: unknown, args?: unknown) => schedule(Date.now() + Math.max(0, delayMs), ref, args),
    runAt: (ts: number | Date, ref: unknown, args?: unknown) => schedule(typeof ts === "number" ? ts : ts.getTime(), ref, args),
    cancel: async (id: string) => {
      await exec(`update "scheduledJobs" set "state" = 'canceled' where "_id" = $1::text and "state" = 'pending'`, [id]);
    },
  };
}

function storageReader() {
  return {
    getUrl: (id: string) => storage.getUrl(id),
    getMetadata: async () => null,
  };
}

function storageWriter(exec: Executor) {
  return {
    ...storageReader(),
    generateUploadUrl: async () => storage.uploadUrl(),
    delete: (id: string) => storage.remove(exec, id),
  };
}

function storageAction() {
  const exec = database().exec;
  return {
    ...storageWriter(exec),
    get: (id: string) => storage.getBlob(id),
    store: (blob: Blob) => storage.store(exec, blob),
  };
}

function queryCtx(db: DbImpl, identity: Identity) {
  const ctx = {
    db,
    auth: authFor(identity),
    storage: storageReader(),
    runQuery: async (ref: unknown, args?: unknown) => callIn(ctx, "query", nameOf(ref), args ?? {}),
  };
  return ctx;
}

function mutationCtx(db: DbImpl, identity: Identity, state: RunState) {
  const ctx = {
    db,
    auth: authFor(identity),
    storage: storageWriter(db.exec),
    scheduler: schedulerFor(db.exec, state),
    runQuery: async (ref: unknown, args?: unknown) => callIn(queryCtx(db, identity), "query", nameOf(ref), args ?? {}),
    runMutation: async (ref: unknown, args?: unknown) => callIn(ctx, "mutation", nameOf(ref), args ?? {}),
  };
  return ctx;
}

function actionCtx(identity: Identity, state: RunState) {
  return {
    auth: authFor(identity),
    storage: storageAction(),
    scheduler: schedulerFor(database().exec, state),
    runQuery: (ref: unknown, args?: unknown) => run(nameOf(ref), args ?? {}, { identity, visibility: "internal", state, expect: "query" }),
    runMutation: (ref: unknown, args?: unknown) => run(nameOf(ref), args ?? {}, { identity, visibility: "internal", state, expect: "mutation" }),
    runAction: (ref: unknown, args?: unknown) => run(nameOf(ref), args ?? {}, { identity, visibility: "internal", state, expect: "action" }),
  };
}

/** A nested call inside a running query or mutation (same transaction). */
async function callIn(ctx: unknown, expect: Kind, name: string, args: unknown) {
  const { fn, kind } = await resolve(name, "internal");
  if (kind !== expect) throw new Error(`${name} is a ${kind}, not a ${expect}.`);
  validateArgs(fn, args);
  return normalize(await fn._handler(ctx, args));
}

function normalize(result: unknown) {
  return result === undefined ? null : result;
}

export type RunOptions = {
  identity?: Identity;
  visibility?: Visibility;
  state?: RunState;
  /** Refuse to run a function of another kind. */
  expect?: Kind;
};

/** Runs a function by name ("module/path:export") or reference. */
export async function run(ref: unknown, args: unknown, opts: RunOptions = {}): Promise<unknown> {
  const name = nameOf(ref);
  const identity = opts.identity ?? null;
  const state = opts.state ?? { scheduled: false };
  const { fn, kind } = await resolve(name, opts.visibility ?? "internal");
  if (opts.expect && kind !== opts.expect) throw new Error(`${name} is a ${kind}, not a ${opts.expect}.`);
  validateArgs(fn, args);
  const db = database();
  switch (kind) {
    case "query":
      return db.transaction("read", async (exec) => normalize(await fn._handler(queryCtx(new DbImpl(exec, false), identity), args)));
    case "mutation":
      return db.transaction("write", async (exec) => normalize(await fn._handler(mutationCtx(new DbImpl(exec, true), identity, state), args)));
    case "action":
      return normalize(await fn._handler(actionCtx(identity, state), args));
  }
}

/** Runs a function of the given kind, for callers that already know it. */
export const runQuery = (ref: unknown, args: unknown = {}, opts: RunOptions = {}) => run(ref, args, { ...opts, expect: "query" });
export const runMutation = (ref: unknown, args: unknown = {}, opts: RunOptions = {}) => run(ref, args, { ...opts, expect: "mutation" });
export const runAction = (ref: unknown, args: unknown = {}, opts: RunOptions = {}) => run(ref, args, { ...opts, expect: "action" });

/** Runs a database transaction with a Convex-style `ctx` directly (auth flows, scripts). */
export async function withMutationCtx<T>(fn: (ctx: ReturnType<typeof mutationCtx>) => Promise<T>, state: RunState = { scheduled: false }, identity: Identity = null) {
  return database().transaction("write", (exec) => fn(mutationCtx(new DbImpl(exec, true), identity, state)));
}

export function newActionCtx(state: RunState = { scheduled: false }, identity: Identity = null) {
  return actionCtx(identity, state);
}

type HttpRouter = { lookup: (path: string, method: string) => [{ _handler: (ctx: unknown, req: Request) => Promise<Response> }, string, string] | null };

/** Serves a request with the HTTP actions in convex/http.ts. `path` is the path inside the HTTP routes. */
export async function runHttp(path: string, req: Request, state: RunState): Promise<Response> {
  const router = (await import("@/convex/http")).default as unknown as HttpRouter;
  const match = router.lookup(path, req.method === "HEAD" ? "GET" : req.method);
  if (!match) return new Response("Not found", { status: 404 });
  return match[0]._handler(actionCtx(null, state), req);
}

// Recurring jobs (convex/crons.ts).

type CronSchedule = { type: string; seconds?: number; minutes?: number; hours?: number };
type CronEntry = { name: string; args: unknown[]; schedule: CronSchedule };
export type RecurringJob = { key: string; name: string; args: Record<string, unknown>; everyMs: number };

/** A job counts as due this much before its interval is up, so minute ticks don't push it a minute later each time. */
const CRON_SLACK_MS = 30_000;

/** The recurring jobs declared in convex/crons.ts. Only `crons.interval(...)` is supported. */
export async function recurringJobs(): Promise<RecurringJob[]> {
  const mod = (await import("@/convex/crons")).default as unknown as { crons: Record<string, CronEntry> };
  return Object.entries(mod.crons).map(([key, c]) => {
    const s = c.schedule;
    if (s.type !== "interval") throw new Error(`Cron "${key}": only crons.interval is supported, not ${s.type}.`);
    const everyMs = ((s.seconds ?? 0) + (s.minutes ?? 0) * 60 + (s.hours ?? 0) * 3600) * 1000;
    const args = (c.args[0] === undefined ? {} : jsonToConvex(c.args[0] as JSONValue)) as Record<string, unknown>;
    return { key, name: c.name, args, everyMs };
  });
}

/**
 * Runs every recurring job whose interval has passed. Each job is claimed by
 * one conditional upsert on "cronRuns", so concurrent callers never run the
 * same job twice, and a job that fails is tried again at its next interval.
 * Returns the keys of the jobs that ran.
 */
export async function processRecurringJobs(): Promise<{ ran: string[]; failed: string[] }> {
  const db = database();
  const ran: string[] = [];
  const failed: string[] = [];
  await Promise.all(
    (await recurringJobs()).map(async (job) => {
      const now = Date.now();
      const claimed = await db.exec(
        `insert into "cronRuns" ("name", "lastStartedAt") values ($1::text, $2::text::double precision)
         on conflict ("name") do update set "lastStartedAt" = excluded."lastStartedAt"
         where "cronRuns"."lastStartedAt" <= $3::text::double precision
         returning "name"`,
        [job.key, String(now), String(now - job.everyMs + CRON_SLACK_MS)],
      );
      if (!claimed.length) return;
      let error: string | null = null;
      try {
        await run(job.name, job.args, { state: { scheduled: false } });
        ran.push(job.key);
      } catch (err) {
        error = err instanceof ConvexError ? JSON.stringify(err.data) : err instanceof Error ? err.message : String(err);
        console.error(`Recurring job "${job.key}" (${job.name}) failed:`, error);
        failed.push(job.key);
      }
      await db.exec(`update "cronRuns" set "lastFinishedAt" = $2::text::double precision, "lastError" = $3::text where "name" = $1::text`, [
        job.key,
        String(Date.now()),
        error?.slice(0, 2000) ?? null,
      ]);
    }),
  );
  return { ran, failed };
}

// Scheduled jobs.

const JOB_BATCH = 10;
const STALE_RUNNING_MS = 10 * 60 * 1000;
const MAX_ATTEMPTS = 3;

/**
 * Runs scheduled jobs that are due, until none are left or `budgetMs` is
 * used. Jobs are claimed with `skip locked`, so concurrent runners never run
 * the same job. Jobs named in `skip` are left for a later run. Returns how many ran.
 */
export async function processDueJobs(budgetMs = 25_000, skip: string[] = []): Promise<number> {
  const db = database();
  const started = Date.now();
  let ran = 0;
  // Jobs whose runner died are retried.
  await db.exec(
    `update "scheduledJobs" set "state" = case when "attempts" >= ${MAX_ATTEMPTS} then 'failed' else 'pending' end
     where "state" = 'running' and "startedAt" < $1::text::double precision`,
    [String(Date.now() - STALE_RUNNING_MS)],
  );
  while (Date.now() - started < budgetMs) {
    const jobs = await db.exec(
      `update "scheduledJobs" set "state" = 'running', "startedAt" = $1::text::double precision, "attempts" = "attempts" + 1
       where "_id" in (
         select "_id" from "scheduledJobs" where "state" = 'pending' and "runAt" <= $1::text::double precision
           and not ($2::text::jsonb ? "name")
         order by "runAt" limit ${JOB_BATCH} for update skip locked)
       returning "_id", "name", "args"`,
      [String(Date.now()), JSON.stringify(skip)],
    );
    if (!jobs.length) break;
    await Promise.all(
      jobs.map(async (job) => {
        const state: RunState = { scheduled: false };
        try {
          const args = typeof job.args === "string" ? JSON.parse(job.args) : job.args;
          await run(job.name as string, args ?? {}, { state });
          await db.exec(`update "scheduledJobs" set "state" = 'success', "completedAt" = $2::text::double precision where "_id" = $1::text`, [
            job._id as string,
            String(Date.now()),
          ]);
        } catch (err) {
          const message = err instanceof ConvexError ? JSON.stringify(err.data) : err instanceof Error ? err.message : String(err);
          console.error(`Scheduled job ${job.name} failed:`, message);
          await db.exec(
            `update "scheduledJobs" set "state" = 'failed', "completedAt" = $2::text::double precision, "error" = $3::text where "_id" = $1::text`,
            [job._id as string, String(Date.now()), message.slice(0, 2000)],
          );
        }
        ran++;
      }),
    );
  }
  return ran;
}
