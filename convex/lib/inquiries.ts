import { ConvexError } from "convex/values";
import type { Doc, Id } from "../_generated/dataModel";
import type { MutationCtx, QueryCtx } from "../_generated/server";
import { getMemberAccess, type Access } from "./access";
import { hasPermission, requireUser } from "./permissions";
import { isPubliclyVisible, publicPhotoUrls } from "./profiles";
import type { MembershipTier } from "./tiers";

/**
 * Profile inquiries: a private concierge chat between an active subscriber and
 * staff about one profile covered by their tier. This module is the security
 * boundary:
 *
 * - Member operations require an ACTIVE subscription (VIP, VVIP, or Super VVIP),
 *   checked on every call from the live subscription (never from the client,
 *   and never from the staff role). Each conversation must also be about a
 *   profile covered by the member's tier. Expired or cancelled members can still
 *   read their history but cannot create inquiries or send messages.
 * - Staff operations require the `inquiries.manage` permission.
 * - A conversation is only visible to its owner and to inquiry staff; anyone
 *   else gets NOT_FOUND, so ids cannot be probed.
 * - Inquiries never touch contact credits or unlocks, and never reveal photos
 *   other than the face-blurred previews everyone gets.
 */

export const INQUIRY_TIER: MembershipTier = "VIP";
export const MAX_MESSAGE_LENGTH = 2000;
export const MAX_ATTACHMENT_BYTES = 5 * 1024 * 1024;
export const ATTACHMENT_TYPES = ["image/jpeg", "image/png", "image/webp"] as const;
/** Uploads must be attached soon after they are made (and only once). */
export const ATTACHMENT_MAX_AGE_MS = 60 * 60 * 1000;
const PREVIEW_LENGTH = 140;

export const INQUIRY_RATES = {
  create: { max: 10, windowMs: 24 * 60 * 60 * 1000 },
  memberMessage: { max: 20, windowMs: 10 * 60 * 1000 },
  adminMessage: { max: 120, windowMs: 60 * 1000 },
  upload: { max: 20, windowMs: 60 * 60 * 1000 },
};

/** Delay before emailing a member about an unread staff reply, and the minimum gap between emails. */
export const REPLY_EMAIL_DELAY_MS = 10 * 60 * 1000;
export const REPLY_EMAIL_GAP_MS = 6 * 60 * 60 * 1000;

export type InquirySide = "member" | "admin";

export async function inquiryAccess(ctx: QueryCtx, user: Doc<"users">): Promise<{ eligible: boolean; access: Access }> {
  const access = await getMemberAccess(ctx, user);
  return { eligible: access.tier !== null, access };
}

export function inquiryTierRequired(): never {
  throw new ConvexError({
    code: "INQUIRY_TIER_REQUIRED",
    message: "Profile inquiries require an active membership.",
  });
}

/** The signed-in user with an active membership, or throws. */
export async function requireInquiryMember(ctx: QueryCtx) {
  const user = await requireUser(ctx);
  const { eligible, access } = await inquiryAccess(ctx, user);
  if (!eligible) inquiryTierRequired();
  return { user, access };
}

export async function assertInquiryEligible(ctx: QueryCtx, user: Doc<"users">) {
  const { eligible, access } = await inquiryAccess(ctx, user);
  if (!eligible) inquiryTierRequired();
  return access;
}

export function notFound(): never {
  throw new ConvexError({ code: "NOT_FOUND", message: "Conversation not found." });
}

/**
 * Loads a conversation for the caller and decides which side they are on.
 * The owner is always the member side; otherwise inquiry staff are the admin
 * side. Everyone else (and malformed ids) gets NOT_FOUND.
 */
export async function loadConversation(
  ctx: QueryCtx,
  user: Doc<"users">,
  rawId: string,
): Promise<{ conv: Doc<"profileInquiries">; side: InquirySide }> {
  const id = ctx.db.normalizeId("profileInquiries", rawId);
  const conv = id ? await ctx.db.get(id) : null;
  if (!conv) notFound();
  if (conv.userId === user._id) return { conv, side: "member" };
  if (hasPermission(user, "inquiries.manage")) return { conv, side: "admin" };
  notFound();
}

/** Human-friendly profile reference shown to members and staff. */
export function profileRef(id: Id<"profiles">) {
  return `HH-${id.slice(-6).toUpperCase()}`;
}

export function previewOf(text: string | undefined, hasImage: boolean) {
  const t = (text ?? "").replace(/\s+/g, " ").trim();
  if (!t) return hasImage ? "Photo" : "";
  return t.length > PREVIEW_LENGTH ? `${t.slice(0, PREVIEW_LENGTH - 1)}…` : t;
}

export function cleanMessage(raw: string | undefined) {
  const text = (raw ?? "").replace(/\r\n/g, "\n").trim();
  if (text.length > MAX_MESSAGE_LENGTH) {
    throw new ConvexError({ code: "MESSAGE_TOO_LONG", message: `Messages can be at most ${MAX_MESSAGE_LENGTH} characters.` });
  }
  return text;
}

const PHONE = /\+?\d[\d\s().\-]{6,}\d/g;
const EMAIL = /[^\s@<>()]+@[^\s@<>()]+\.[a-z]{2,}/i;
const HANDLE = /(^|[\s(])@[a-z0-9_]{4,}\b|\b(t\.me|wa\.me|telegram\.me|instagram\.com)\//i;

/** Whether text looks like it contains contact details (phone numbers, emails, messenger handles or links). */
export function containsContactDetails(text: string) {
  const normalized = text.normalize("NFKC");
  if (EMAIL.test(normalized) || HANDLE.test(normalized)) return true;
  return (normalized.match(PHONE) ?? []).some((m) => m.replace(/\D/g, "").length >= 7);
}

function bad(message: string): never {
  throw new ConvexError({ code: "INVALID_ATTACHMENT", message });
}

/**
 * Checks an uploaded attachment before it is referenced by a message: an
 * image of an allowed type and size, recently uploaded, and not already used
 * by another message.
 */
export async function validateAttachment(ctx: MutationCtx, storageId: Id<"_storage">) {
  const meta = await ctx.db.system.get(storageId);
  if (!meta) bad("The attachment could not be found. Please upload it again.");
  if (!meta.contentType || !(ATTACHMENT_TYPES as readonly string[]).includes(meta.contentType)) {
    bad("Attachments must be JPEG, PNG or WebP images.");
  }
  if (meta.size > MAX_ATTACHMENT_BYTES) bad("Images can be at most 5 MB.");
  if (meta._creationTime < Date.now() - ATTACHMENT_MAX_AGE_MS) bad("This upload has expired. Please attach it again.");
  const used = await ctx.db
    .query("profileInquiryMessages")
    .withIndex("by_storage", (q) => q.eq("storageId", storageId))
    .first();
  if (used) bad("This attachment was already sent.");
}

/** Public-safe summary of the profile an inquiry is about (face-blurred thumbnail only). */
export async function inquiryProfileSummary(ctx: QueryCtx, profileId: Id<"profiles">) {
  const p = await ctx.db.get(profileId);
  const available = isPubliclyVisible(p);
  return {
    _id: profileId,
    ref: profileRef(profileId),
    available,
    displayName: available ? p.displayName : "Profile no longer available",
    city: available ? p.city : null,
    thumbnailUrl: available ? ((await publicPhotoUrls(ctx, p, 1))[0] ?? null) : null,
  };
}

// ---------- Privacy ----------

/** Deletes a member's inquiries, messages and attachment files (account closure). */
export async function purgeMemberInquiries(ctx: MutationCtx, userId: Id<"users">) {
  const convs = await ctx.db.query("profileInquiries").withIndex("by_user", (q) => q.eq("userId", userId)).collect();
  let messages = 0;
  for (const c of convs) {
    const rows = await ctx.db.query("profileInquiryMessages").withIndex("by_conversation", (q) => q.eq("conversationId", c._id)).collect();
    for (const m of rows) {
      if (m.storageId) {
        try {
          await ctx.storage.delete(m.storageId);
        } catch {
          // already gone
        }
      }
      await ctx.db.delete(m._id);
      messages++;
    }
    await ctx.db.delete(c._id);
  }
  return { conversations: convs.length, messages };
}
