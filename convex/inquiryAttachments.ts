import { v } from "convex/values";
import { internal } from "./_generated/api";
import type { Id } from "./_generated/dataModel";
import { httpAction, internalQuery } from "./_generated/server";
import { verifyImageToken } from "./lib/imageTokens";
import { hasPermission } from "./lib/permissions";

/**
 * Private profile inquiry attachments (HTTP GET /inquiry-attachment?t=...).
 *
 * Tokens ("a" kind, lib/imageTokens.ts) are signed for one viewer, one
 * message and one file, and expire after 10–15 minutes. Every request is
 * re-authorized against the live database: the viewer must still be active
 * and either own the conversation or hold `inquiries.manage`. Raw storage URLs
 * are never handed out.
 */
export const authorize = internalQuery({
  args: { messageId: v.string(), storageId: v.string(), userId: v.string() },
  handler: async (ctx, a): Promise<Id<"_storage"> | null> => {
    const messageId = ctx.db.normalizeId("profileInquiryMessages", a.messageId);
    const userId = ctx.db.normalizeId("users", a.userId);
    if (!messageId || !userId) return null;
    const message = await ctx.db.get(messageId);
    if (!message?.storageId || message.storageId !== a.storageId) return null;
    const user = await ctx.db.get(userId);
    if (!user || (user.status ?? "active") !== "active") return null;
    const conv = await ctx.db.get(message.conversationId);
    if (!conv) return null;
    return conv.userId === user._id || hasPermission(user, "inquiries.manage") ? message.storageId : null;
  },
});

const HEADERS: Record<string, string> = {
  "X-Content-Type-Options": "nosniff",
  "Content-Security-Policy": "default-src 'none'",
  "Referrer-Policy": "no-referrer",
  "Cross-Origin-Resource-Policy": "cross-origin",
  "Access-Control-Allow-Origin": "*",
  "X-Robots-Tag": "noindex, noimageindex",
};

function deny(status: 403 | 404 | 503) {
  return new Response(status === 503 ? "Unavailable" : "Not found", {
    status,
    headers: { ...HEADERS, "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "no-store" },
  });
}

export const serve = httpAction(async (ctx, req) => {
  const token = new URL(req.url).searchParams.get("t");
  let grant;
  try {
    grant = token ? await verifyImageToken(token) : null;
  } catch (err) {
    console.error("Attachment token verification unavailable", err instanceof Error ? err.message : "unknown");
    return deny(503);
  }
  if (!grant || grant.kind !== "a") return deny(403);
  const storageId = await ctx.runQuery(internal.inquiryAttachments.authorize, {
    messageId: grant.profileId,
    storageId: grant.storageId,
    userId: grant.userId,
  });
  if (!storageId) return deny(404);
  const blob = await ctx.storage.get(storageId);
  if (!blob) return deny(404);
  return new Response(blob, {
    status: 200,
    headers: {
      ...HEADERS,
      "Content-Type": blob.type || "application/octet-stream",
      "Content-Disposition": "inline",
      "Cache-Control": "private, no-store",
    },
  });
});
