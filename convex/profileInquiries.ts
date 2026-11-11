import { ConvexError, v } from "convex/values";
import { internal } from "./_generated/api";
import type { Doc, Id } from "./_generated/dataModel";
import { internalAction, internalMutation, internalQuery, mutation, query, type MutationCtx, type QueryCtx } from "./_generated/server";
import { canViewProfile, subscriptionTier } from "./lib/access";
import { logAudit } from "./lib/audit";
import { emailConfigured, sendEmail } from "./lib/email";
import { expiringTokenDeadline, inquiryAttachmentUrl } from "./lib/imageTokens";
import {
  assertInquiryEligible,
  cleanMessage,
  containsContactDetails,
  inquiryAccess,
  inquiryProfileSummary,
  inquiryTierRequired,
  INQUIRY_RATES,
  loadConversation,
  notFound,
  previewOf,
  profileRef,
  REPLY_EMAIL_DELAY_MS,
  REPLY_EMAIL_GAP_MS,
  requireInquiryMember,
  validateAttachment,
  type InquirySide,
} from "./lib/inquiries";
import { getViewer, hasPermission, requirePermission, requireUser } from "./lib/permissions";
import { isPubliclyVisible } from "./lib/profiles";
import { enforceRateLimit } from "./lib/rateLimit";
import { getSettings } from "./lib/settings";
import { findUnlock } from "./lib/unlock";
import { inquiryStatus } from "./lib/validators";

/**
 * Subscriber profile inquiries ("Ask Admin About This Profile").
 * Authorization rules live in lib/inquiries.ts; every function here derives
 * the caller, their side and their entitlement on the server.
 */

function notAvailable(): never {
  throw new ConvexError({ code: "NOT_AVAILABLE", message: "This profile is not available." });
}

type Sender = { user: Doc<"users">; side: InquirySide };

/** Inserts a message and updates the conversation's preview, status and unread counters. */
async function appendMessage(
  ctx: MutationCtx,
  conv: Doc<"profileInquiries">,
  { user, side }: Sender,
  input: { text: string; storageId?: Id<"_storage"> },
) {
  if (!input.text && !input.storageId) {
    throw new ConvexError({ code: "EMPTY_MESSAGE", message: "Write a message or attach a photo." });
  }
  if (input.storageId) await validateAttachment(ctx, input.storageId);
  const now = Date.now();
  const messageId = await ctx.db.insert("profileInquiryMessages", {
    conversationId: conv._id,
    senderId: user._id,
    senderRole: side,
    messageType: input.storageId ? "image" : "text",
    content: input.text || undefined,
    storageId: input.storageId,
    isRead: false,
    createdAt: now,
  });
  await ctx.db.patch(conv._id, {
    lastMessage: previewOf(input.text, !!input.storageId),
    lastMessageAt: now,
    lastSenderRole: side,
    // A member message awaits staff (open); a staff reply awaits the member (pending).
    status: side === "member" ? "open" : "pending",
    resolvedAt: undefined,
    resolvedBy: undefined,
    memberUnread: side === "admin" ? conv.memberUnread + 1 : conv.memberUnread,
    adminUnread: side === "member" ? conv.adminUnread + 1 : conv.adminUnread,
    updatedAt: now,
  });
  // Telegram ping, once per burst: only for the first unread message on the other side.
  if (side === "member" && conv.adminUnread === 0) {
    await ctx.scheduler.runAfter(0, internal.telegram.notify.inquiryToStaff, { conversationId: conv._id, profileRef: profileRef(conv.profileId) });
  } else if (side === "admin" && conv.memberUnread === 0) {
    await ctx.scheduler.runAfter(0, internal.telegram.notify.inquiryReplyToMember, {
      conversationId: conv._id,
      userId: conv.userId,
      profileRef: profileRef(conv.profileId),
    });
  }
  return messageId;
}

async function activeConversationFor(ctx: QueryCtx, userId: Id<"users">, profileId: Id<"profiles">) {
  const rows = await ctx.db
    .query("profileInquiries")
    .withIndex("by_user_profile", (q) => q.eq("userId", userId).eq("profileId", profileId))
    .collect();
  return rows.find((r) => r.status !== "resolved") ?? null;
}

// ---------- Member ----------

/**
 * Opens (or returns the existing open) inquiry about a profile. Requires an
 * active Super VVIP membership and a profile the member may view. Never uses
 * contact credits and never unlocks anything.
 */
export const createProfileInquiry = mutation({
  args: { profileId: v.string(), message: v.optional(v.string()), storageId: v.optional(v.id("_storage")) },
  handler: async (ctx, args): Promise<{ conversationId: Id<"profileInquiries">; created: boolean }> => {
    const { user, access } = await requireInquiryMember(ctx);
    const profileId = ctx.db.normalizeId("profiles", args.profileId);
    const profile = profileId ? await ctx.db.get(profileId) : null;
    if (!isPubliclyVisible(profile) || !(await canViewProfile(ctx, access, profile))) notAvailable();
    const text = cleanMessage(args.message);

    const existing = await activeConversationFor(ctx, user._id, profile._id);
    if (existing) {
      if (text || args.storageId) {
        await enforceRateLimit(ctx, `inquiryMsg:${user._id}`, INQUIRY_RATES.memberMessage);
        await appendMessage(ctx, existing, { user, side: "member" }, { text, storageId: args.storageId });
      }
      return { conversationId: existing._id, created: false };
    }

    await enforceRateLimit(ctx, `inquiryCreate:${user._id}`, INQUIRY_RATES.create);
    const now = Date.now();
    const conversationId = await ctx.db.insert("profileInquiries", {
      userId: user._id,
      profileId: profile._id,
      status: "open",
      lastMessage: "",
      lastMessageAt: now,
      lastSenderRole: "member",
      memberUnread: 0,
      adminUnread: 0,
      createdAt: now,
      updatedAt: now,
    });
    if (text || args.storageId) {
      await enforceRateLimit(ctx, `inquiryMsg:${user._id}`, INQUIRY_RATES.memberMessage);
      await appendMessage(ctx, (await ctx.db.get(conversationId))!, { user, side: "member" }, { text, storageId: args.storageId });
    }
    const { supportEmail } = await getSettings(ctx);
    if (supportEmail) {
      await ctx.scheduler.runAfter(0, internal.profileInquiries.notifyStaffNewInquiry, {
        to: supportEmail,
        conversationId,
        profileRef: profileRef(profile._id),
      });
    }
    return { conversationId, created: true };
  },
});

/**
 * Sends a message. The sender and their role come from the session: the
 * conversation owner posts as the member (and must still be an active Super
 * VVIP); inquiry staff post as admin.
 */
export const sendProfileInquiryMessage = mutation({
  args: {
    conversationId: v.string(),
    content: v.optional(v.string()),
    storageId: v.optional(v.id("_storage")),
    /** Staff only: explicitly approve sharing contact-like details the member has not unlocked. */
    disclosureOverride: v.optional(v.object({ reason: v.string() })),
  },
  handler: async (ctx, args) => {
    const user = await requireUser(ctx);
    const { conv, side } = await loadConversation(ctx, user, args.conversationId);
    const text = cleanMessage(args.content);

    if (side === "member") {
      const access = await assertInquiryEligible(ctx, user);
      const profile = await ctx.db.get(conv.profileId);
      if (profile && !(await canViewProfile(ctx, access, profile))) inquiryTierRequired();
      if (conv.status === "resolved") {
        throw new ConvexError({ code: "INQUIRY_RESOLVED", message: "This inquiry is resolved. Start a new one from the profile page." });
      }
      await enforceRateLimit(ctx, `inquiryMsg:${user._id}`, INQUIRY_RATES.memberMessage);
      return await appendMessage(ctx, conv, { user, side }, { text, storageId: args.storageId });
    }

    await enforceRateLimit(ctx, `inquiryAdminMsg:${user._id}`, INQUIRY_RATES.adminMessage);
    if (text && containsContactDetails(text)) {
      // Contact details follow the unlock rules: only for members who unlocked this profile,
      // or as an explicit, audited staff override.
      const unlocked = await findUnlock(ctx, conv.userId, conv.profileId);
      const reason = args.disclosureOverride?.reason.trim() ?? "";
      if (!unlocked && reason.length < 5) {
        throw new ConvexError({
          code: "CONTACT_DISCLOSURE",
          message: "This reply looks like it contains contact details, and the member has not unlocked this profile. Remove them, or confirm an override with a reason.",
        });
      }
      await logAudit(ctx, {
        adminId: user._id,
        action: unlocked ? "inquiry.contact_shared_unlocked" : "inquiry.contact_disclosure_override",
        targetType: "profileInquiry",
        targetId: conv._id,
        metadata: { profileId: conv.profileId, memberId: conv.userId, ...(unlocked ? {} : { reason: reason.slice(0, 500) }) },
      });
    }
    const messageId = await appendMessage(ctx, conv, { user, side }, { text, storageId: args.storageId });
    if (args.storageId) {
      await logAudit(ctx, { adminId: user._id, action: "inquiry.attachment_sent", targetType: "profileInquiry", targetId: conv._id, metadata: { messageId } });
    }
    await ctx.scheduler.runAfter(REPLY_EMAIL_DELAY_MS, internal.profileInquiries.maybeEmailMember, { conversationId: conv._id });
    // One push per burst: only when this is the first unread reply.
    if (conv.memberUnread === 0) {
      await ctx.scheduler.runAfter(0, internal.pushSend.notifyInquiryReply, { conversationId: conv._id });
    }
    return messageId;
  },
});

/** Upload URL for an image attachment (Super VVIP members and inquiry staff). */
export const generateProfileInquiryUploadUrl = mutation({
  args: {},
  handler: async (ctx) => {
    const user = await requireUser(ctx);
    if (!hasPermission(user, "inquiries.manage")) await assertInquiryEligible(ctx, user);
    await enforceRateLimit(ctx, `inquiryUpload:${user._id}`, INQUIRY_RATES.upload);
    return await ctx.storage.generateUploadUrl();
  },
});

/** Marks the other side's messages as read for the caller (works for expired members too). */
export const markProfileInquiryAsRead = mutation({
  args: { conversationId: v.string() },
  handler: async (ctx, args) => {
    const user = await requireUser(ctx);
    const { conv, side } = await loadConversation(ctx, user, args.conversationId);
    const from = side === "member" ? "admin" : "member";
    const unread = await ctx.db
      .query("profileInquiryMessages")
      .withIndex("by_conversation_unread", (q) => q.eq("conversationId", conv._id).eq("senderRole", from).eq("isRead", false))
      .collect();
    for (const m of unread) await ctx.db.patch(m._id, { isRead: true });
    const counter = side === "member" ? "memberUnread" : "adminUnread";
    if (conv[counter] !== 0) await ctx.db.patch(conv._id, { [counter]: 0 });
    return unread.length;
  },
});

/** The member's own inquiries, newest activity first. History stays readable after a membership ends. */
export const getMyProfileInquiries = query({
  args: {},
  handler: async (ctx) => {
    const viewer = await getViewer(ctx);
    if (!viewer) return { eligible: false, items: [] };
    const { eligible } = await inquiryAccess(ctx, viewer);
    const rows = await ctx.db
      .query("profileInquiries")
      .withIndex("by_user", (q) => q.eq("userId", viewer._id))
      .order("desc")
      .take(100);
    const items = await Promise.all(
      rows.map(async (c) => ({
        _id: c._id,
        status: c.status,
        lastMessage: c.lastMessage,
        lastMessageAt: c.lastMessageAt,
        lastSenderRole: c.lastSenderRole,
        unread: c.memberUnread,
        createdAt: c.createdAt,
        profile: await inquiryProfileSummary(ctx, c.profileId),
      })),
    );
    return { eligible, items };
  },
});

/** Total unread staff replies, for the dashboard badge. */
export const getMyProfileInquiryUnreadCount = query({
  args: {},
  handler: async (ctx) => {
    const viewer = await getViewer(ctx);
    if (!viewer) return 0;
    const rows = await ctx.db
      .query("profileInquiries")
      .withIndex("by_user", (q) => q.eq("userId", viewer._id))
      .order("desc")
      .take(200);
    return rows.reduce((n, c) => n + c.memberUnread, 0);
  },
});

/** Whether to show the Inquiries section: current Super VVIPs, and anyone with history. */
export const showMyProfileInquiries = query({
  args: {},
  handler: async (ctx) => {
    const viewer = await getViewer(ctx);
    if (!viewer) return false;
    if ((await inquiryAccess(ctx, viewer)).eligible) return true;
    return !!(await ctx.db.query("profileInquiries").withIndex("by_user", (q) => q.eq("userId", viewer._id)).first());
  },
});

/** Drives the "Ask Admin About This Profile" button. */
export const inquiryStatusForProfile = query({
  args: { profileId: v.string() },
  handler: async (ctx, args) => {
    const viewer = await getViewer(ctx);
    if (!viewer) return { signedIn: false, eligible: false, conversationId: null };
    const { eligible } = await inquiryAccess(ctx, viewer);
    const profileId = ctx.db.normalizeId("profiles", args.profileId);
    const active = eligible && profileId ? await activeConversationFor(ctx, viewer._id, profileId) : null;
    return { signedIn: true, eligible, conversationId: active?._id ?? null };
  },
});

// ---------- Shared: conversation view ----------

/**
 * One conversation with its messages, for its owner or inquiry staff. Returns
 * null for anyone else. `bucket` is the client's 5-minute time bucket, so
 * signed attachment URLs refresh before they expire.
 */
export const getProfileInquiryMessages = query({
  args: { conversationId: v.string(), bucket: v.optional(v.number()) },
  handler: async (ctx, args) => {
    const viewer = await getViewer(ctx);
    if (!viewer) return null;
    let loaded;
    try {
      loaded = await loadConversation(ctx, viewer, args.conversationId);
    } catch {
      return null;
    }
    const { conv, side } = loaded;
    const deadline = expiringTokenDeadline();
    const rows = await ctx.db
      .query("profileInquiryMessages")
      .withIndex("by_conversation", (q) => q.eq("conversationId", conv._id))
      .order("desc")
      .take(500);
    rows.reverse();

    const staffNames = new Map<string, string>();
    const messages = await Promise.all(
      rows.map(async (m) => {
        let senderName: string | null = null;
        if (side === "admin" && m.senderRole === "admin") {
          if (!staffNames.has(m.senderId)) staffNames.set(m.senderId, (await ctx.db.get(m.senderId))?.name ?? "Staff");
          senderName = staffNames.get(m.senderId)!;
        }
        return {
          _id: m._id,
          senderRole: m.senderRole,
          messageType: m.messageType,
          content: m.content ?? null,
          imageUrl: m.storageId ? await inquiryAttachmentUrl(viewer._id, m._id, m.storageId, deadline) : null,
          isRead: m.isRead,
          createdAt: m.createdAt,
          mine: m.senderRole === side,
          // Staff names are only shown to staff; members see the concierge identity.
          senderName,
        };
      }),
    );

    const base = {
      _id: conv._id,
      side,
      status: conv.status,
      createdAt: conv.createdAt,
      lastMessageAt: conv.lastMessageAt,
      resolvedAt: conv.resolvedAt ?? null,
      profile: await inquiryProfileSummary(ctx, conv.profileId),
      messages,
    };
    if (side === "member") {
      const { eligible, access } = await inquiryAccess(ctx, viewer);
      const profileDoc = await ctx.db.get(conv.profileId);
      const covered = !profileDoc || (await canViewProfile(ctx, access, profileDoc));
      return { ...base, canSend: eligible && covered && conv.status !== "resolved", member: null, assignee: null };
    }
    const member = await ctx.db.get(conv.userId);
    const assignee = conv.assignedAdminId ? await ctx.db.get(conv.assignedAdminId) : null;
    return {
      ...base,
      canSend: true,
      member: member ? await memberPanel(ctx, member) : null,
      assignee: assignee ? { _id: assignee._id, name: assignee.name ?? assignee.email ?? "Staff" } : null,
    };
  },
});

/** Only what staff need to answer an inquiry: no phone numbers, payments or other activity. */
async function memberPanel(ctx: QueryCtx, member: Doc<"users">) {
  const latest = await ctx.db
    .query("subscriptions")
    .withIndex("by_user", (q) => q.eq("userId", member._id))
    .order("desc")
    .first();
  const { eligible } = await inquiryAccess(ctx, member);
  return {
    _id: member._id,
    name: member.name ?? null,
    email: member.email ?? null,
    accountStatus: member.status ?? "active",
    eligible,
    subscription: latest
      ? {
          planName: latest.planName,
          tier: await subscriptionTier(ctx, latest),
          status: latest.status === "active" && latest.currentPeriodEnd <= Date.now() ? "expired" : latest.status,
          currentPeriodEnd: latest.currentPeriodEnd,
        }
      : null,
  };
}

// ---------- Staff ----------

/** The inquiry inbox. Search matches member name/email and profile name/reference. */
export const listAdminProfileInquiries = query({
  args: {
    status: v.optional(inquiryStatus),
    search: v.optional(v.string()),
    unreadOnly: v.optional(v.boolean()),
    assignedToMe: v.optional(v.boolean()),
  },
  handler: async (ctx, args) => {
    const staff = await requirePermission(ctx, "inquiries.manage");
    const rows = args.status
      ? await ctx.db.query("profileInquiries").withIndex("by_status", (q) => q.eq("status", args.status!)).order("desc").take(300)
      : await ctx.db.query("profileInquiries").withIndex("by_last_message").order("desc").take(300);
    const users = new Map<string, Doc<"users"> | null>();
    const userOf = async (id: Id<"users">) => {
      if (!users.has(id)) users.set(id, await ctx.db.get(id));
      return users.get(id)!;
    };
    const items = await Promise.all(
      rows
        .filter((c) => !args.unreadOnly || c.adminUnread > 0)
        .filter((c) => !args.assignedToMe || c.assignedAdminId === staff._id)
        .map(async (c) => {
          const member = await userOf(c.userId);
          const assignee = c.assignedAdminId ? await userOf(c.assignedAdminId) : null;
          const profile = await ctx.db.get(c.profileId);
          return {
            _id: c._id,
            status: c.status,
            lastMessage: c.lastMessage,
            lastMessageAt: c.lastMessageAt,
            lastSenderRole: c.lastSenderRole,
            unread: c.adminUnread,
            createdAt: c.createdAt,
            member: { name: member?.name ?? null, email: member?.email ?? null },
            assignee: assignee ? { _id: assignee._id, name: assignee.name ?? assignee.email ?? "Staff" } : null,
            profile: { _id: c.profileId, ref: profileRef(c.profileId), displayName: profile?.displayName ?? "Deleted profile" },
          };
        }),
    );
    const term = args.search?.trim().toLowerCase();
    const filtered = term
      ? items.filter((i) =>
          [i.member.name, i.member.email, i.profile.displayName, i.profile.ref, i.profile._id].some((s) => s?.toLowerCase().includes(term)),
        )
      : items;
    return filtered.slice(0, 200);
  },
});

/** Conversations with unread member messages, for the admin nav badge. */
export const adminProfileInquiryUnreadCount = query({
  args: {},
  handler: async (ctx) => {
    await requirePermission(ctx, "inquiries.manage");
    const rows = await ctx.db.query("profileInquiries").withIndex("by_last_message").order("desc").take(500);
    return rows.filter((c) => c.adminUnread > 0).length;
  },
});

/** Staff who can be assigned inquiries. */
export const listProfileInquiryAssignees = query({
  args: {},
  handler: async (ctx) => {
    await requirePermission(ctx, "inquiries.manage");
    const out = [];
    for (const role of ["admin", "super_admin"] as const) {
      const rows = await ctx.db.query("users").withIndex("by_role", (q) => q.eq("role", role)).collect();
      for (const u of rows) {
        if ((u.status ?? "active") === "active" && hasPermission(u, "inquiries.manage")) {
          out.push({ _id: u._id, name: u.name ?? u.email ?? "Staff" });
        }
      }
    }
    return out;
  },
});

async function staffConversation(ctx: MutationCtx, rawId: string) {
  const staff = await requirePermission(ctx, "inquiries.manage");
  const id = ctx.db.normalizeId("profileInquiries", rawId);
  const conv = id ? await ctx.db.get(id) : null;
  if (!conv) notFound();
  return { staff, conv };
}

/** Resolve (close), reopen or mark pending. */
export const updateProfileInquiryStatus = mutation({
  args: { conversationId: v.string(), status: inquiryStatus },
  handler: async (ctx, args) => {
    const { staff, conv } = await staffConversation(ctx, args.conversationId);
    if (conv.status === args.status) return;
    const now = Date.now();
    await ctx.db.patch(conv._id, {
      status: args.status,
      resolvedAt: args.status === "resolved" ? now : undefined,
      resolvedBy: args.status === "resolved" ? staff._id : undefined,
      updatedAt: now,
    });
    await logAudit(ctx, {
      adminId: staff._id,
      action: "inquiry.status_changed",
      targetType: "profileInquiry",
      targetId: conv._id,
      metadata: { from: conv.status, to: args.status },
    });
  },
});

/** Assigns an inquiry to a staff member who can handle inquiries (or unassigns it). */
export const assignProfileInquiry = mutation({
  args: { conversationId: v.string(), adminId: v.union(v.id("users"), v.null()) },
  handler: async (ctx, args) => {
    const { staff, conv } = await staffConversation(ctx, args.conversationId);
    if (args.adminId) {
      const target = await ctx.db.get(args.adminId);
      if (!target || (target.status ?? "active") !== "active" || !hasPermission(target, "inquiries.manage")) {
        throw new ConvexError({ code: "INVALID_ASSIGNEE", message: "Inquiries can only be assigned to active admins." });
      }
    }
    await ctx.db.patch(conv._id, { assignedAdminId: args.adminId ?? undefined, updatedAt: Date.now() });
    await logAudit(ctx, {
      adminId: staff._id,
      action: "inquiry.assigned",
      targetType: "profileInquiry",
      targetId: conv._id,
      metadata: { from: conv.assignedAdminId ?? null, to: args.adminId },
    });
  },
});

// ---------- Notifications ----------

function escapeHtml(s: string) {
  return s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);
}

const siteUrl = () => (process.env.SITE_URL ?? "http://localhost:3000").replace(/\/$/, "");

export const notifyStaffNewInquiry = internalAction({
  args: { to: v.string(), conversationId: v.id("profileInquiries"), profileRef: v.string() },
  handler: async (_ctx, a) => {
    if (!emailConfigured()) return;
    const link = `${siteUrl()}/admin/inquiries/${a.conversationId}`;
    try {
      await sendEmail({
        to: a.to,
        subject: `New profile inquiry (${a.profileRef})`,
        text: `A member asked about profile ${a.profileRef}. Reply at ${link}`,
        html: `<p>A member asked about profile <strong>${escapeHtml(a.profileRef)}</strong>.</p><p><a href="${link}">Open the inquiry</a></p>`,
      });
    } catch (err) {
      console.error("Inquiry staff email failed", err instanceof Error ? err.message : "unknown");
    }
  },
});

/** Whether a member should be emailed about unread replies now (still unread, not emailed recently). */
export const replyEmailCandidate = internalQuery({
  args: { conversationId: v.id("profileInquiries") },
  handler: async (ctx, a) => {
    const conv = await ctx.db.get(a.conversationId);
    if (!conv || conv.memberUnread === 0) return null;
    if (conv.memberEmailedAt && Date.now() - conv.memberEmailedAt < REPLY_EMAIL_GAP_MS) return null;
    const member = await ctx.db.get(conv.userId);
    if (!member?.email || (member.status ?? "active") !== "active") return null;
    return { to: member.email, profileRef: profileRef(conv.profileId) };
  },
});

export const markReplyEmailed = internalMutation({
  args: { conversationId: v.id("profileInquiries") },
  handler: async (ctx, a) => {
    const conv = await ctx.db.get(a.conversationId);
    if (!conv) return false;
    if (conv.memberEmailedAt && Date.now() - conv.memberEmailedAt < REPLY_EMAIL_GAP_MS) return false;
    await ctx.db.patch(conv._id, { memberEmailedAt: Date.now() });
    return true;
  },
});

/**
 * Emails the member about unread concierge replies, at most once per
 * REPLY_EMAIL_GAP_MS per conversation. The email links to the chat and never
 * contains message text.
 */
export const maybeEmailMember = internalAction({
  args: { conversationId: v.id("profileInquiries") },
  handler: async (ctx, a) => {
    if (!emailConfigured()) return;
    const candidate = await ctx.runQuery(internal.profileInquiries.replyEmailCandidate, a);
    if (!candidate) return;
    if (!(await ctx.runMutation(internal.profileInquiries.markReplyEmailed, a))) return;
    const link = `${siteUrl()}/dashboard/inquiries/${a.conversationId}`;
    try {
      await sendEmail({
        to: candidate.to,
        subject: "New reply to your profile inquiry",
        text: `Our concierge team replied to your inquiry about profile ${candidate.profileRef}. Read it at ${link}`,
        html: `<p>Our concierge team replied to your inquiry about profile <strong>${escapeHtml(candidate.profileRef)}</strong>.</p><p><a href="${link}">Read the reply</a></p>`,
      });
    } catch (err) {
      console.error("Inquiry reply email failed", err instanceof Error ? err.message : "unknown");
    }
  },
});
