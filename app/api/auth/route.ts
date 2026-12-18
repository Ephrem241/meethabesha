import { bearerToken, signIn, signOut } from "@/lib/server/auth";
import { errorBody, noStore } from "@/lib/server/respond";

/**
 * Sign-in, sign-up, password reset (`{ action: "signIn", provider, params }`)
 * and sign-out (`{ action: "signOut" }`, with the bearer token).
 */
export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(req: Request) {
  if (req.headers.get("x-rpc") !== "1") return Response.json({ error: "Bad request" }, { status: 400 });
  let body: { action?: string; provider?: string; params?: Record<string, unknown> };
  try {
    body = await req.json();
  } catch {
    return Response.json({ error: "Bad request" }, { status: 400 });
  }
  try {
    if (body.action === "signOut") {
      await signOut(bearerToken(req));
      return Response.json({ ok: true }, { headers: noStore });
    }
    if (body.action === "signIn" && typeof body.provider === "string") {
      const result = await signIn(body.provider, body.params ?? {});
      return Response.json({ ok: true, ...result }, { headers: noStore });
    }
    return Response.json({ error: "Bad request" }, { status: 400 });
  } catch (err) {
    return Response.json({ ok: false, error: errorBody(err) }, { headers: noStore });
  }
}
