import { revalidateTag } from "next/cache";
import { convexToJson, jsonToConvex, type JSONValue, type Value } from "convex/values";
import { identityFromRequest } from "@/lib/server/auth";
import { afterResponse, errorBody, noStore } from "@/lib/server/respond";
import { run, type RunState } from "@/lib/server/runtime/runtime";
import { SITE_TEXTS_TAG } from "@/lib/site-texts";

/**
 * Calls public backend functions for the browser (replaces the Convex client
 * connection). Body: `{ path, args }` for one call, or `{ batch: [{ path, args }] }`
 * for several queries at once. Each result is `{ ok: true, value }` or
 * `{ ok: false, error }`. The caller is identified by its bearer token.
 */
export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

type Call = { path: string; args?: unknown; kind?: "query" | "mutation" | "action" };

async function one(call: Call, identity: Awaited<ReturnType<typeof identityFromRequest>>, state: RunState, onlyQueries: boolean) {
  try {
    if (typeof call?.path !== "string") throw new Error("Bad request");
    const args = jsonToConvex((call.args ?? {}) as JSONValue);
    const value = await run(call.path, args, {
      identity,
      visibility: "public",
      state,
      expect: onlyQueries ? "query" : call.kind,
    });
    // The public pages are cached: show a changed text right away.
    if (!onlyQueries && call.kind === "mutation" && call.path.startsWith("siteTexts:")) revalidateTag(SITE_TEXTS_TAG);
    return { ok: true as const, value: convexToJson(value as Value) };
  } catch (err) {
    return { ok: false as const, error: errorBody(err) };
  }
}

export async function POST(req: Request) {
  // Plain form posts can't set this header, so cross-site form submissions are refused.
  if (req.headers.get("x-rpc") !== "1") return Response.json({ error: "Bad request" }, { status: 400 });
  let body: { path?: string; args?: unknown; kind?: Call["kind"]; batch?: Call[] };
  try {
    body = await req.json();
  } catch {
    return Response.json({ error: "Bad request" }, { status: 400 });
  }
  const identity = await identityFromRequest(req);
  const state: RunState = { scheduled: false };
  let result;
  if (Array.isArray(body.batch)) {
    result = { batch: await Promise.all(body.batch.slice(0, 50).map((c) => one(c, identity, state, true))) };
  } else {
    result = await one(body as Call, identity, state, false);
  }
  afterResponse(state);
  return Response.json({ ...result, signedIn: !!identity }, { headers: noStore });
}
