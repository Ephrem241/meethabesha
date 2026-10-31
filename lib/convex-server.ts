import { fetchQuery } from "convex/nextjs";
import type { FunctionReference, FunctionReturnType } from "convex/server";
import { unstable_rethrow } from "next/navigation";
import { convexUrl } from "@/lib/site";

export type QueryOutcome<T> = { ok: true; value: T } | { ok: false };

/** Server-side public query that reports failure instead of throwing, so callers can tell "no result" from "Convex unreachable". */
export async function tryFetchQuery<Q extends FunctionReference<"query">>(query: Q, args: Q["_args"]): Promise<QueryOutcome<FunctionReturnType<Q>>> {
  try {
    return { ok: true, value: await fetchQuery(query, args, { url: convexUrl }) };
  } catch (e) {
    unstable_rethrow(e); // let Next.js control-flow errors (dynamic usage, notFound, redirect) propagate
    return { ok: false };
  }
}

/** Server-side public query for metadata/sitemaps; returns null if Convex isn't configured or unreachable. */
export async function safeFetchQuery<Q extends FunctionReference<"query">>(query: Q, args: Q["_args"]): Promise<FunctionReturnType<Q> | null> {
  const r = await tryFetchQuery(query, args);
  return r.ok ? r.value : null;
}
