import { v } from "convex/values";
import { internal } from "../_generated/api";
import { httpAction, internalMutation } from "../_generated/server";
import { logAudit } from "../lib/audit";
import { logMeetingEvent } from "../lib/meetings/booking";
import { flagIfUnreachable } from "../lib/meetings/notify";
import { secretsEqual } from "../telegram/webhook";
import { isOptOutText, parseWhatsAppWebhook, verifyWhatsAppSignature, whatsappConfig, whatsappWebhookConfigured } from "../lib/whatsapp";

/**
 * WhatsApp Cloud API webhook (subscribe the app to the `messages` field).
 *
 * - GET: Meta's verification handshake. Only answers when hub.verify_token
 *   matches WHATSAPP_VERIFY_TOKEN.
 * - POST: rejected unless X-Hub-Signature-256 is a valid HMAC-SHA256 of the raw
 *   body with WHATSAPP_APP_SECRET. Applies delivery receipts to owner
 *   notifications and honours "STOP" replies as an opt-out. Everything else
 *   (including message content) is ignored and never stored.
 *
 * Fails closed: without both secrets every request gets 503.
 */

const MAX_BODY_BYTES = 1_000_000;

export const verify = httpAction(async (_ctx, request) => {
  if (!whatsappWebhookConfigured()) return new Response("Not configured", { status: 503 });
  const url = new URL(request.url);
  const mode = url.searchParams.get("hub.mode");
  const token = url.searchParams.get("hub.verify_token") ?? "";
  const challenge = url.searchParams.get("hub.challenge") ?? "";
  if (mode === "subscribe" && token && (await secretsEqual(token, whatsappConfig().verifyToken)) && /^[A-Za-z0-9_-]{1,128}$/.test(challenge)) {
    return new Response(challenge, { status: 200, headers: { "Content-Type": "text/plain" } });
  }
  return new Response("Forbidden", { status: 403 });
});

export const receive = httpAction(async (ctx, request) => {
  if (!whatsappWebhookConfigured()) return new Response("Not configured", { status: 503 });
  if (Number(request.headers.get("content-length") ?? 0) > MAX_BODY_BYTES) return new Response("Too large", { status: 413 });
  const raw = new Uint8Array(await request.arrayBuffer());
  if (raw.byteLength > MAX_BODY_BYTES) return new Response("Too large", { status: 413 });
  if (!(await verifyWhatsAppSignature(raw, request.headers.get("x-hub-signature-256"), whatsappConfig().appSecret))) {
    return new Response("Unauthorized", { status: 401 });
  }
  let payload: unknown;
  try {
    payload = JSON.parse(new TextDecoder().decode(raw));
  } catch {
    return new Response("Bad request", { status: 400 });
  }
  const { statuses, inbound } = parseWhatsAppWebhook(payload);
  const optOuts = inbound.filter((m) => isOptOutText(m.text)).map((m) => m.from);
  if (statuses.length || optOuts.length) await ctx.runMutation(internal.whatsapp.webhook.apply, { statuses, optOuts });
  return new Response("OK", { status: 200 });
});

const RANK = { pending: 0, retry_scheduled: 0, skipped: 0, sent: 1, delivered: 2, failed: 3 } as const;

/** Idempotent: Meta retries webhooks, and a status never moves backwards. */
export const apply = internalMutation({
  args: {
    statuses: v.array(
      v.object({
        providerMessageId: v.string(),
        status: v.union(v.literal("sent"), v.literal("delivered"), v.literal("read"), v.literal("failed")),
        error: v.optional(v.string()),
      }),
    ),
    optOuts: v.array(v.string()),
  },
  handler: async (ctx, a) => {
    const now = Date.now();
    for (const s of a.statuses) {
      const n = await ctx.db.query("meetingNotifications").withIndex("by_provider_message", (q) => q.eq("providerMessageId", s.providerMessageId)).first();
      if (!n || n.channel !== "whatsapp") continue;
      if (s.status === "delivered" || s.status === "read") {
        if (RANK[n.status] >= RANK.delivered) continue;
        await ctx.db.patch(n._id, { status: "delivered", deliveredAt: now, updatedAt: now });
        await logMeetingEvent(ctx, { requestId: n.requestId, actorType: "system", action: "owner_notification_delivered", metadata: { channel: "whatsapp", kind: n.kind } });
      } else if (s.status === "failed") {
        // A message the device already received can't fail afterwards.
        if (n.status === "delivered" || n.status === "failed") continue;
        await ctx.db.patch(n._id, { status: "failed", lastError: (s.error ?? "WhatsApp delivery failed").slice(0, 200), nextRetryAt: undefined, updatedAt: now });
        if (n.tokenId) {
          const tk = await ctx.db.get(n.tokenId);
          if (tk && !tk.usedAt && !tk.revokedAt) await ctx.db.patch(tk._id, { revokedAt: now });
        }
        await logMeetingEvent(ctx, { requestId: n.requestId, actorType: "system", action: "owner_notification_failed", metadata: { channel: "whatsapp", kind: n.kind } });
        if (n.kind === "new_request") await flagIfUnreachable(ctx, n.requestId);
      }
    }
    for (const digits of a.optOuts) {
      if (!/^\d{8,15}$/.test(digits)) continue;
      const rows = await ctx.db.query("meetingOwnerChannels").withIndex("by_whatsapp", (q) => q.eq("whatsappNumber", `+${digits}`)).collect();
      for (const r of rows) {
        if (r.whatsappOptOutAt) continue;
        await ctx.db.patch(r._id, { whatsappOptOutAt: now, updatedAt: now });
        await logAudit(ctx, { action: "meeting.owner_whatsapp_opted_out", targetType: "profile", targetId: r.profileId, metadata: { via: "whatsapp_reply" } });
      }
    }
  },
});
