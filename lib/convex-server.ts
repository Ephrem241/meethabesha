import { fetchQuery } from "convex/nextjs";
import type { FunctionReference, FunctionReturnType } from "convex/server";

/** Server-side public query for metadata/sitemaps; returns null if Convex isn't configured or unreachable. */
export async function safeFetchQuery<Q extends FunctionReference<"query">>(query: Q, args: Q["_args"]): Promise<FunctionReturnType<Q> | null> {
  if (!process.env.NEXT_PUBLIC_CONVEX_URL) return null;
  try {
    return await fetchQuery(query, args);
  } catch {
    return null;
  }
}
