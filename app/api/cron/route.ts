import { timingSafeEqual } from "node:crypto";
import { processDueJobs, processRecurringJobs } from "@/lib/server/runtime/runtime";

/**
 * Called every minute by Supabase pg_cron (pg_net) with
 * `Authorization: Bearer <CRON_SECRET>`. Runs the recurring jobs from
 * convex/crons.ts whose interval has passed, then the scheduled jobs that are
 * due (including any the recurring jobs just scheduled).
 */
export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

function authorized(req: Request) {
  const secret = process.env.CRON_SECRET;
  if (!secret) return false;
  const given = Buffer.from(req.headers.get("authorization") ?? "");
  const expected = Buffer.from(`Bearer ${secret}`);
  return given.length === expected.length && timingSafeEqual(given, expected);
}

async function handle(req: Request) {
  if (!authorized(req)) return new Response("Unauthorized", { status: 401 });
  const started = Date.now();
  const recurring = await processRecurringJobs();
  const ran = await processDueJobs(Math.max(5_000, 45_000 - (Date.now() - started)));
  return Response.json({ ran, recurring });
}

export const GET = handle;
export const POST = handle;
