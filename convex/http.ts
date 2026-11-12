import { httpRouter } from "convex/server";
import { auth } from "./auth";
import { serve as serveImage } from "./images";
import { serve as serveInquiryAttachment } from "./inquiryAttachments";
import { handle as telegramWebhook } from "./telegram/webhook";
import { receive as whatsappReceive, verify as whatsappVerify } from "./whatsapp/webhook";

const http = httpRouter();
auth.addHttpRoutes(http);

// Signed, re-authorized profile images (see convex/images.ts).
http.route({ path: "/img", method: "GET", handler: serveImage });

// Private profile inquiry attachments, signed per viewer and re-authorized (see convex/inquiryAttachments.ts).
http.route({ path: "/inquiry-attachment", method: "GET", handler: serveInquiryAttachment });

// Telegram bot webhook, authenticated by the secret-token header (see convex/telegram/webhook.ts).
http.route({ path: "/telegram/webhook", method: "POST", handler: telegramWebhook });

// WhatsApp Cloud API webhook: verification handshake and signed delivery receipts (see convex/whatsapp/webhook.ts).
http.route({ path: "/whatsapp/webhook", method: "GET", handler: whatsappVerify });
http.route({ path: "/whatsapp/webhook", method: "POST", handler: whatsappReceive });

export default http;
