import postgres from "postgres";
import { cloudflare } from "../cloudflare";

export type Row = Record<string, unknown>;

/** Runs one statement. Parameters are strings (or null) and are cast in the SQL text. */
export type Executor = (text: string, params: (string | null)[]) => Promise<Row[]>;

/**
 * Where the runtime's SQL goes. `transaction` runs `fn` in one transaction;
 * read-write transactions are serializable, like Convex mutations, and are
 * retried on serialization failures.
 */
export interface Database {
  transaction<T>(mode: "read" | "write", fn: (exec: Executor) => Promise<T>): Promise<T>;
  /** A statement outside any transaction (actions, scheduler bookkeeping). */
  exec: Executor;
}

const RETRYABLE = new Set(["40001", "40P01"]);

export function isRetryable(err: unknown): boolean {
  return !!err && typeof err === "object" && RETRYABLE.has((err as { code?: string }).code ?? "");
}

export async function withRetries<T>(fn: () => Promise<T>, attempts = 6): Promise<T> {
  for (let i = 0; ; i++) {
    try {
      return await fn();
    } catch (err) {
      if (i + 1 >= attempts || !isRetryable(err)) throw err;
      await new Promise((r) => setTimeout(r, 10 * 2 ** i + Math.random() * 20));
    }
  }
}

function postgresDatabase(url: string, max = 5): Database {
  // For Supabase's transaction pooler (port 6543): `prepare: false`, and `max_pipeline: 1` so a connection never has
  // a second statement in flight. With pipelining, concurrent queries and transactions on one instance left
  // connections inside a transaction: the next `begin isolation level serializable` failed ("SET TRANSACTION
  // ISOLATION LEVEL must be called before any query") and later statements hung until the function timed out.
  const sql = postgres(url, { prepare: false, max, max_pipeline: 1, idle_timeout: 20, connect_timeout: 15, onnotice: () => {} });
  const exec = (s: postgres.Sql | postgres.TransactionSql): Executor => async (text, params) =>
    (await s.unsafe(text, params as string[])) as unknown as Row[];
  return {
    exec: exec(sql),
    transaction: (mode, fn) =>
      withRetries(() =>
        sql.begin(mode === "write" ? "isolation level serializable" : "read only", (tx) => fn(exec(tx))) as unknown as Promise<never>,
      ),
  };
}

let current: Database | null = null;
/** On Workers a connection belongs to the request that opened it, so each request gets its own client. */
const perRequest = new WeakMap<object, Database>();

export function database(): Database {
  if (current) return current;
  const url = process.env.DATABASE_URL;
  if (!url) throw new Error("DATABASE_URL is not set.");
  const request = cloudflare()?.ctx;
  if (request) {
    let db = perRequest.get(request);
    // A Worker request may have 6 connections open at once: leave room for R2, email and Telegram calls.
    if (!db) perRequest.set(request, (db = postgresDatabase(url, 3)));
    return db;
  }
  current = postgresDatabase(url);
  return current;
}

/** Tests swap in an in-process database. */
export function setDatabase(db: Database | null) {
  current = db;
}
