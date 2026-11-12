import type { Id } from "../_generated/dataModel";
import type { MutationCtx } from "../_generated/server";

/**
 * Web Push. Payloads are deliberately generic: a fixed title and body plus a
 * same-origin path. They never contain message text, names or contact details,
 * because push services and lock screens are outside our control.
 */
export type PushPayload = { title: string; body: string; url: string; tag: string };

export function inquiryReplyPayload(conversationId: string): PushPayload {
  return {
    title: "New concierge reply",
    body: "Our admin team replied to your profile inquiry.",
    url: `/dashboard/inquiries/${conversationId}`,
    tag: `inquiry-${conversationId}`,
  };
}

export function meetingUpdatePayload(requestId: string): PushPayload {
  return {
    title: "Meeting request update",
    body: "There's an update on your meeting request.",
    url: `/dashboard/meetings/${requestId}`,
    tag: `meeting-${requestId}`,
  };
}

export const MAX_ENDPOINT_LENGTH = 1024;
export const PUSH_SUBSCRIBE_RATE = { max: 20, windowMs: 60 * 60 * 1000 };

/** Push service endpoints are https URLs; anything else is rejected. */
export function isValidEndpoint(endpoint: string) {
  if (endpoint.length > MAX_ENDPOINT_LENGTH) return false;
  try {
    const u = new URL(endpoint);
    return u.protocol === "https:" && !!u.hostname && u.hostname !== "localhost";
  } catch {
    return false;
  }
}

/** Base64url keys from PushSubscription.toJSON(). */
export function isValidKey(key: string, maxLength: number) {
  return key.length > 0 && key.length <= maxLength && /^[A-Za-z0-9_-]+=*$/.test(key);
}

export function pushConfigured() {
  return !!process.env.VAPID_PUBLIC_KEY && !!process.env.VAPID_PRIVATE_KEY;
}

/** Account closure: forget every device. */
export async function purgePushSubscriptions(ctx: MutationCtx, userId: Id<"users">) {
  const rows = await ctx.db.query("pushSubscriptions").withIndex("by_user", (q) => q.eq("userId", userId)).collect();
  for (const r of rows) await ctx.db.delete(r._id);
  return rows.length;
}
