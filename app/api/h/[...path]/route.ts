import { afterResponse } from "@/lib/server/respond";
import { runHttp, type RunState } from "@/lib/server/runtime/runtime";

/**
 * The HTTP actions in convex/http.ts (signed images, inquiry attachments,
 * Telegram and WhatsApp webhooks), served under /api/h. CONVEX_SITE_URL must
 * be `<site>/api/h` so the URLs the backend builds point here.
 */
export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

async function handle(req: Request, { params }: { params: Promise<{ path: string[] }> }) {
  const { path } = await params;
  const state: RunState = { scheduled: false };
  try {
    const res = await runHttp(`/${path.join("/")}`, req, state);
    afterResponse(state);
    return res;
  } catch (err) {
    console.error(err);
    afterResponse(state);
    return new Response("Server Error", { status: 500 });
  }
}

export const GET = handle;
export const POST = handle;
