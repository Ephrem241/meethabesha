import { internal } from "./_generated/api";
import { httpAction } from "./_generated/server";
import { verifyHmacSha256 } from "./lib/paymentProviders";

const REF_RE = /^[A-Za-z0-9._-]{6,100}$/;

/**
 * Chapa webhook. The payload is never trusted on its own: when
 * CHAPA_WEBHOOK_SECRET is set the HMAC signature must match, and in all cases
 * we only use the payload to learn WHICH reference to re-verify server-side.
 */
export const chapaWebhook = httpAction(async (ctx, req) => {
  const raw = await req.text();
  const secret = process.env.CHAPA_WEBHOOK_SECRET;
  if (secret) {
    const xSig = req.headers.get("x-chapa-signature");
    const cSig = req.headers.get("chapa-signature");
    const ok =
      (await verifyHmacSha256(secret, raw, xSig)) ||
      (await verifyHmacSha256(secret, raw, cSig)) ||
      (await verifyHmacSha256(secret, secret, cSig));
    if (!ok) return new Response("invalid signature", { status: 401 });
  }
  let reference: string | undefined;
  try {
    const body = JSON.parse(raw) as { tx_ref?: string; trx_ref?: string };
    reference = body.tx_ref ?? body.trx_ref;
  } catch {
    return new Response("bad request", { status: 400 });
  }
  if (!reference || !REF_RE.test(reference)) return new Response("ok", { status: 200 });
  await ctx.runAction(internal.payments.verifyAndApply, { reference });
  return new Response("ok", { status: 200 });
});

/** Chapa callback_url (GET with ?trx_ref=...). Triggers server-side verification only. */
export const chapaCallback = httpAction(async (ctx, req) => {
  const url = new URL(req.url);
  let reference = url.searchParams.get("trx_ref") ?? url.searchParams.get("tx_ref") ?? undefined;
  if (!reference && req.method === "POST") {
    try {
      const body = (await req.json()) as { trx_ref?: string; tx_ref?: string };
      reference = body.trx_ref ?? body.tx_ref;
    } catch {
      /* ignore */
    }
  }
  if (reference && REF_RE.test(reference)) {
    await ctx.runAction(internal.payments.verifyAndApply, { reference });
  }
  return new Response("ok", { status: 200 });
});
