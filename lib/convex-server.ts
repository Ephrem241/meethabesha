import { fetchQuery } from "convex/nextjs";
import type { FunctionReference, FunctionReturnType } from "convex/server";
import { convexUrl } from "@/lib/site";

/** Server-side public query for metadata/sitemaps; returns null if Convex isn't configured or unreachable. */
export async function safeFetchQuery<Q extends FunctionReference<"query">>(query: Q, args: Q["_args"]): Promise<FunctionReturnType<Q> | null> {
  try {
    return await fetchQuery(query, args, { url: convexUrl });
  } catch {
    return null;
  }
}
