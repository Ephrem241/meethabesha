import { convexToJson, ConvexError, type Value } from "convex/values";
import { after } from "next/server";
import { processDueJobs, FunctionNotFound, type RunState } from "./runtime/runtime";
import { ArgumentError } from "./runtime/validate";

/** The error a client may see: ConvexError data as thrown, everything else generic (as on Convex). */
export function errorBody(err: unknown): { message: string; data?: unknown } {
  if (err instanceof ConvexError) {
    const data = err.data as Value;
    const message =
      typeof data === "string" ? data : data && typeof data === "object" && typeof (data as { message?: unknown }).message === "string" ? (data as { message: string }).message : "Error";
    return { message, data: convexToJson(data) };
  }
  if (err instanceof FunctionNotFound || err instanceof ArgumentError) return { message: err.message };
  console.error(err);
  return { message: "Server Error" };
}

/** After the response is sent, runs jobs the request scheduled (delayed ones are left for the cron). */
export function afterResponse(state: RunState) {
  if (state.scheduled) after(() => processDueJobs().then(() => undefined, (e) => console.error("Job runner failed", e)));
}

export const noStore = { "Cache-Control": "no-store" };
