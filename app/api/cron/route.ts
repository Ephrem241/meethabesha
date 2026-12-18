import { timingSafeEqual } from "node:crypto";
import { processDueJobs } from "@/lib/server/runtime/runtime";

/**
 * Runs due scheduled jobs. Called every minute by Supabase pg_cron (pg_net),
 * with `Authorization: Bearer <CRON_SECRET>`.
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
  const ran = await processDueJobs(45_000);
  return Response.json({ ran });
}

export const GET = handle;
export const POST = handle;
