import { internal } from "../_generated/api";
import { httpAction } from "../_generated/server";
import { callTelegram } from "../lib/telegram/api";
import type { TgUpdate, TgUser } from "../lib/telegram/types";

/**
 * POST /telegram/webhook (registered with setWebhook + secret_token).
 *
 * Authentication: Telegram sends the secret in the
 * X-Telegram-Bot-Api-Secret-Token header; anything else is rejected before
 * the body is read. With no secret configured the endpoint fails closed.
 *
 * Updates are deduplicated by update_id (Telegram retries deliveries), then
 * processed asynchronously so the webhook answers immediately. Pre-checkout
 * queries are answered here, synchronously, because Telegram expects an
 * answer within 10 seconds.
 */
export const MAX_BODY_BYTES = 1_000_000;

const enc = new TextEncoder();

async function digest(s: string) {
  return new Uint8Array(await crypto.subtle.digest("SHA-256", enc.encode(s)));
}

/** Length-independent constant-time comparison (compares SHA-256 digests). */
export async function secretsEqual(a: string, b: string) {
  const [x, y] = await Promise.all([digest(a), digest(b)]);
  let diff = 0;
  for (let i = 0; i < x.length; i++) diff |= x[i] ^ y[i];
  return diff === 0 && a.length === b.length;
}

/** Keeps only the fields the bot reads, so nothing else from Telegram is stored or scheduled. */
export function sanitizeUpdate(u: TgUpdate): TgUpdate {
  const user = (x: TgUser | undefined): TgUser | undefined =>
    x ? { id: x.id, is_bot: !!x.is_bot, first_name: String(x.first_name ?? "").slice(0, 64), username: x.username?.slice(0, 64), language_code: x.language_code?.slice(0, 16) } : undefined;
  const out: TgUpdate = { update_id: u.update_id };
  if (u.message) {
    out.message = {
      message_id: u.message.message_id,
      from: user(u.message.from),
      chat: { id: u.message.chat.id, type: u.message.chat.type },
      date: u.message.date,
      text: typeof u.message.text === "string" ? u.message.text.slice(0, 4096) : undefined,
      caption: typeof u.message.caption === "string" ? u.message.caption.slice(0, 256) : undefined,
      photo: Array.isArray(u.message.photo)
        ? u.message.photo.slice(-6).map((p) => ({
            file_id: String(p.file_id ?? "").slice(0, 256),
            file_unique_id: String(p.file_unique_id ?? "").slice(0, 128),
            width: Number(p.width) || 0,
            height: Number(p.height) || 0,
            ...(typeof p.file_size === "number" ? { file_size: p.file_size } : {}),
          }))
        : undefined,
      document: u.message.document
        ? {
            file_id: String(u.message.document.file_id ?? "").slice(0, 256),
            file_unique_id: String(u.message.document.file_unique_id ?? "").slice(0, 128),
            ...(u.message.document.file_name ? { file_name: String(u.message.document.file_name).slice(0, 256) } : {}),
            ...(u.message.document.mime_type ? { mime_type: String(u.message.document.mime_type).slice(0, 128) } : {}),
            ...(typeof u.message.document.file_size === "number" ? { file_size: u.message.document.file_size } : {}),
          }
        : undefined,
      successful_payment: u.message.successful_payment
        ? {
            currency: u.message.successful_payment.currency,
            total_amount: u.message.successful_payment.total_amount,
            invoice_payload: String(u.message.successful_payment.invoice_payload).slice(0, 128),
            telegram_payment_charge_id: String(u.message.successful_payment.telegram_payment_charge_id).slice(0, 256),
            provider_payment_charge_id: u.message.successful_payment.provider_payment_charge_id?.slice(0, 256),
          }
        : undefined,
    };
  }
  if (u.callback_query) {
    out.callback_query = {
      id: u.callback_query.id,
      from: user(u.callback_query.from)!,
      message: u.callback_query.message ? { message_id: u.callback_query.message.message_id, chat: { id: u.callback_query.message.chat.id, type: u.callback_query.message.chat.type } } : undefined,
      data: u.callback_query.data?.slice(0, 64),
    };
  }
  if (u.my_chat_member) {
    out.my_chat_member = {
      chat: { id: u.my_chat_member.chat.id, type: u.my_chat_member.chat.type },
      from: user(u.my_chat_member.from)!,
      new_chat_member: { status: String(u.my_chat_member.new_chat_member?.status ?? "") },
    };
  }
  return JSON.parse(JSON.stringify(out)) as TgUpdate; // drop undefined fields (Convex values can't hold them)
}

function senderOf(u: TgUpdate) {
  return u.message?.from?.id ?? u.callback_query?.from.id ?? u.my_chat_member?.from.id ?? u.pre_checkout_query?.from.id;
}

export const handle = httpAction(async (ctx, req) => {
  const secret = process.env.TELEGRAM_WEBHOOK_SECRET;
  if (!secret || secret.length < 16) return new Response("Not configured", { status: 503 });
  if (!(await secretsEqual(req.headers.get("x-telegram-bot-api-secret-token") ?? "", secret))) {
    return new Response("Unauthorized", { status: 401 });
  }
  if (Number(req.headers.get("content-length") ?? "0") > MAX_BODY_BYTES) return new Response("Too large", { status: 413 });
  const body = await req.text();
  if (body.length > MAX_BODY_BYTES) return new Response("Too large", { status: 413 });

  let update: TgUpdate;
  try {
    update = JSON.parse(body) as TgUpdate;
  } catch {
    return new Response("Bad request", { status: 400 });
  }
  if (!update || !Number.isSafeInteger(update.update_id)) return new Response("Bad request", { status: 400 });

  const q = update.pre_checkout_query;
  if (q) {
    const fresh = await ctx.runMutation(internal.telegram.updates.accept, { updateId: update.update_id });
    if (!fresh) return new Response("ok");
    const verdict = await ctx.runQuery(internal.telegramPayments.checkPreCheckout, {
      reference: String(q.invoice_payload ?? "").slice(0, 128),
      telegramUserId: String(q.from?.id ?? ""),
      totalAmount: Number(q.total_amount),
      currency: String(q.currency ?? ""),
    });
    try {
      await callTelegram("answerPreCheckoutQuery", verdict.ok ? { pre_checkout_query_id: q.id, ok: true } : { pre_checkout_query_id: q.id, ok: false, error_message: verdict.message });
    } catch (e) {
      console.error("answerPreCheckoutQuery failed", e instanceof Error ? e.message : "unknown");
    }
    return new Response("ok");
  }

  const from = senderOf(update);
  await ctx.runMutation(internal.telegram.updates.enqueue, {
    updateId: update.update_id,
    telegramUserId: from ? String(from) : "",
    update: sanitizeUpdate(update),
  });
  return new Response("ok");
});
