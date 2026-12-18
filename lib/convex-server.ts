import "server-only";
import type { FunctionReference, FunctionReturnType } from "convex/server";
import { unstable_rethrow } from "next/navigation";
import { runQuery } from "@/lib/server/runtime/runtime";

export type QueryOutcome<T> = { ok: true; value: T } | { ok: false };

/** Server-side public query (no signed-in user) that reports failure instead of throwing, so callers can tell "no result" from "database unreachable". */
export async function tryFetchQuery<Q extends FunctionReference<"query">>(query: Q, args: Q["_args"]): Promise<QueryOutcome<FunctionReturnType<Q>>> {
  try {
    return { ok: true, value: (await runQuery(query, args, { visibility: "public" })) as FunctionReturnType<Q> };
  } catch (e) {
    unstable_rethrow(e); // let Next.js control-flow errors (dynamic usage, notFound, redirect) propagate
    console.error("Server query failed", e);
    return { ok: false };
  }
}

/** Server-side public query for metadata/sitemaps; returns null if the database is unreachable. */
export async function safeFetchQuery<Q extends FunctionReference<"query">>(query: Q, args: Q["_args"]): Promise<FunctionReturnType<Q> | null> {
  const r = await tryFetchQuery(query, args);
  return r.ok ? r.value : null;
}
