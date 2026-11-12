/**
 * Minimal client for Meta's official WhatsApp Business Cloud API (fetch only).
 * Credentials come from Convex environment variables and are never logged,
 * returned to clients or included in stored error messages.
 *
 * Docs (checked 2026-11-12):
 * - Send: POST https://graph.facebook.com/{version}/{phone-number-id}/messages, Bearer token,
 *   `type: "template"`. Business-initiated messages need an APPROVED template and the
 *   recipient's opt-in. A success response only means the API accepted the message;
 *   delivery is reported later by the `messages` webhook (`statuses[]`).
 * - URL buttons: one variable, appended to the end of the URL. We pass the response
 *   token as that suffix (base64url, so no percent-encoding is needed).
 * - Webhooks: GET verification (hub.mode / hub.verify_token / hub.challenge) and
 *   X-Hub-Signature-256 = "sha256=" + HMAC-SHA256(app secret, payload).
 */

export const DEFAULT_GRAPH_VERSION = "v27.0";

export type WhatsAppTemplateKind = "new_request" | "update";

export function whatsappConfig() {
  const accessToken = process.env.WHATSAPP_ACCESS_TOKEN || "";
  const phoneNumberId = process.env.WHATSAPP_PHONE_NUMBER_ID || "";
  const version = (process.env.WHATSAPP_GRAPH_API_VERSION || DEFAULT_GRAPH_VERSION).trim();
  return {
    accessToken,
    phoneNumberId,
    version: /^v\d+\.\d+$/.test(version) ? version : DEFAULT_GRAPH_VERSION,
    templates: {
      new_request: (process.env.WHATSAPP_TEMPLATE_MEETING_REQUEST || "").trim(),
      update: (process.env.WHATSAPP_TEMPLATE_MEETING_UPDATE || "").trim(),
    } as Record<WhatsAppTemplateKind, string>,
    language: (process.env.WHATSAPP_TEMPLATE_LANGUAGE || "en").trim(),
    // Optional: an approved Amharic translation of the same templates.
    languageAm: (process.env.WHATSAPP_TEMPLATE_LANGUAGE_AM || "").trim(),
    appSecret: process.env.WHATSAPP_APP_SECRET || "",
    verifyToken: process.env.WHATSAPP_VERIFY_TOKEN || "",
  };
}

/** Sending is possible for this kind of message. */
export function whatsappSendConfigured(kind: WhatsAppTemplateKind) {
  const c = whatsappConfig();
  return !!c.accessToken && /^\d{5,20}$/.test(c.phoneNumberId) && /^[a-z0-9_]{1,512}$/.test(c.templates[kind]);
}

export function whatsappWebhookConfigured() {
  const c = whatsappConfig();
  return c.appSecret.length >= 16 && c.verifyToken.length >= 16;
}

/** E.164: "+" and 8–15 digits, no leading zero. Input may contain spaces, dashes and brackets. */
export function normalizeWhatsAppNumber(raw: string): string | null {
  const trimmed = raw.trim();
  if (!/^\+?[\d\s().-]+$/.test(trimmed)) return null;
  const digits = trimmed.replace(/\D/g, "");
  if (!trimmed.startsWith("+")) return null; // require the country code explicitly
  if (!/^[1-9]\d{7,14}$/.test(digits)) return null;
  return `+${digits}`;
}

/** "+2519•••11" — enough for staff to recognise, not enough to contact. */
export function maskNumber(e164: string) {
  const d = e164.replace(/\D/g, "");
  return `+${d.slice(0, 4)}•••${d.slice(-2)}`;
}

export type SendResult =
  | { ok: true; providerMessageId: string }
  | { ok: false; retriable: boolean; error: string };

/** Error codes Meta documents as throttling or temporary ("try again"). Everything else is treated as permanent. */
const RETRIABLE_CODES = new Set([1, 2, 4, 80007, 130429, 131000, 131016, 131056, 131057, 133004, 2494100]);

export function classifyWhatsAppError(code: number | undefined, httpStatus: number) {
  if (code !== undefined && RETRIABLE_CODES.has(code)) return true;
  if (code === undefined) return httpStatus === 429 || httpStatus >= 500;
  return false;
}

/** Sends an approved template whose first URL button ends with the response token. */
export async function sendWhatsAppTemplate(opts: { to: string; kind: WhatsAppTemplateKind; locale: "en" | "am"; urlSuffix: string }): Promise<SendResult> {
  const c = whatsappConfig();
  if (!whatsappSendConfigured(opts.kind)) return { ok: false, retriable: false, error: "WhatsApp is not configured" };
  const language = opts.locale === "am" && c.languageAm ? c.languageAm : c.language;
  const body = {
    messaging_product: "whatsapp",
    recipient_type: "individual",
    to: opts.to,
    type: "template",
    template: {
      name: c.templates[opts.kind],
      language: { code: language },
      components: [{ type: "button", sub_type: "url", index: "0", parameters: [{ type: "text", text: opts.urlSuffix }] }],
    },
  };
  let res: Response;
  try {
    res = await fetch(`https://graph.facebook.com/${c.version}/${c.phoneNumberId}/messages`, {
      method: "POST",
      headers: { Authorization: `Bearer ${c.accessToken}`, "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
  } catch {
    return { ok: false, retriable: true, error: "WhatsApp request failed (network)" };
  }
  let json: { messages?: { id?: string }[]; error?: { code?: number; message?: string } } = {};
  try {
    json = (await res.json()) as typeof json;
  } catch {
    // fall through with an empty body
  }
  const id = json.messages?.[0]?.id;
  if (res.ok && typeof id === "string" && id) return { ok: true, providerMessageId: id.slice(0, 200) };
  const code = json.error?.code;
  return {
    ok: false,
    retriable: classifyWhatsAppError(code, res.status),
    error: `WhatsApp ${code ?? res.status}: ${(json.error?.message ?? "request failed").slice(0, 140)}`,
  };
}

// ---------- Webhook ----------

function hexToBytes(hex: string) {
  if (!/^[0-9a-f]{64}$/i.test(hex)) return null;
  const out = new Uint8Array(32);
  for (let i = 0; i < 32; i++) out[i] = parseInt(hex.slice(i * 2, i * 2 + 2), 16);
  return out;
}

/** Constant-time check of X-Hub-Signature-256 over the raw request body. */
export async function verifyWhatsAppSignature(rawBody: Uint8Array<ArrayBuffer>, header: string | null, appSecret: string) {
  if (!header?.startsWith("sha256=") || !appSecret) return false;
  const sig = hexToBytes(header.slice("sha256=".length));
  if (!sig) return false;
  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(appSecret), { name: "HMAC", hash: "SHA-256" }, false, ["verify"]);
  return await crypto.subtle.verify("HMAC", key, sig, rawBody);
}

export async function signWhatsAppPayload(rawBody: Uint8Array<ArrayBuffer>, appSecret: string) {
  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(appSecret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const sig = new Uint8Array(await crypto.subtle.sign("HMAC", key, rawBody));
  return `sha256=${[...sig].map((b) => b.toString(16).padStart(2, "0")).join("")}`;
}

export type WhatsAppStatusUpdate = { providerMessageId: string; status: "sent" | "delivered" | "read" | "failed"; error?: string };
export type WhatsAppInbound = { from: string; text: string };

/** Pulls message statuses and inbound text messages out of a webhook payload; ignores everything else. */
export function parseWhatsAppWebhook(payload: unknown): { statuses: WhatsAppStatusUpdate[]; inbound: WhatsAppInbound[] } {
  const statuses: WhatsAppStatusUpdate[] = [];
  const inbound: WhatsAppInbound[] = [];
  const p = payload as { entry?: { changes?: { field?: string; value?: Record<string, unknown> }[] }[] };
  for (const entry of Array.isArray(p?.entry) ? p.entry : []) {
    for (const change of Array.isArray(entry?.changes) ? entry.changes : []) {
      const value = change?.value as { statuses?: unknown[]; messages?: unknown[] } | undefined;
      for (const s of Array.isArray(value?.statuses) ? value!.statuses! : []) {
        const st = s as { id?: unknown; status?: unknown; errors?: { code?: unknown; title?: unknown }[] };
        if (typeof st.id !== "string" || !["sent", "delivered", "read", "failed"].includes(String(st.status))) continue;
        const err = Array.isArray(st.errors) ? st.errors[0] : undefined;
        statuses.push({
          providerMessageId: st.id.slice(0, 200),
          status: st.status as WhatsAppStatusUpdate["status"],
          error: err ? `WhatsApp ${String(err.code ?? "")}: ${String(err.title ?? "failed").slice(0, 140)}` : undefined,
        });
      }
      for (const m of Array.isArray(value?.messages) ? value!.messages! : []) {
        const msg = m as { from?: unknown; type?: unknown; text?: { body?: unknown } };
        if (typeof msg.from === "string" && msg.type === "text" && typeof msg.text?.body === "string") {
          inbound.push({ from: msg.from.replace(/\D/g, "").slice(0, 20), text: msg.text.body.slice(0, 100) });
        }
      }
    }
  }
  return { statuses: statuses.slice(0, 200), inbound: inbound.slice(0, 50) };
}

/** Owner replies that withdraw consent to WhatsApp meeting notifications. */
export function isOptOutText(text: string) {
  return /^\s*(stop|unsubscribe|stop meetings|አቁም|አቁሙ)\s*[.!]?\s*$/i.test(text);
}
