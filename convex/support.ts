import { ConvexError, v } from "convex/values";
import { internal } from "./_generated/api";
import type { Doc, Id } from "./_generated/dataModel";
import { internalAction, internalMutation, internalQuery, mutation, query, type MutationCtx, type QueryCtx } from "./_generated/server";
import { subscriptionTier } from "./lib/access";
import { logAudit } from "./lib/audit";
import { emailConfigured, sendEmail } from "./lib/email";
import { cleanMessage, previewOf, REPLY_EMAIL_DELAY_MS, REPLY_EMAIL_GAP_MS, type InquirySide } from "./lib/inquiries";
import { getViewer, hasPermission, requirePermission, requireUser } from "./lib/permissions";
import { enforceRateLimit } from "./lib/rateLimit";
import { getSettings } from "./lib/settings";
import { inquiryStatus, supportTopic, type SupportTopic } from "./lib/validators";

/**
 * Customer support: the floating "Help" chat on every site page.
 *
 * - Any signed-in, active account can write; no membership is needed.
 * - Each user has at most one active (open or pending) conversation. Writing
 *   after it is resolved starts a new one, so staff get a clean ticket.
 * - Staff need `support.manage`. A conversation is only visible to its owner
 *   and support staff; anyone else gets NOT_FOUND.
 * - Notifications (email, Telegram) never include message text.
 */

export const SUPPORT_RATES = {
  create: { max: 6, windowMs: 24 * 60 * 60 * 1000 },
  memberMessage: { max: 20, windowMs: 10 * 60 * 1000 },
  adminMessage: { max: 120, windowMs: 60 * 1000 },
};

export const TOPIC_LABELS: Record<SupportTopic, string> = {
  account: "Account & sign-in",
  payment: "Payments",
  membership: "Membership & credits",
  profiles: "Profiles & contacts",
  safety: "Safety or a report",
  other: "Something else",
};

function notFound(): never {
  throw new ConvexError({ code: "NOT_FOUND", message: "Conversation not found." });
}

async function requireActiveUser(ctx: QueryCtx) {
  const user = await requireUser(ctx);
  if ((user.status ?? "active") !== "active") {
    throw new ConvexError({ code: "ACCOUNT_INACTIVE", message: "Your account is not active. Email us instead." });
  }
  return user;
}

async function latestFor(ctx: QueryCtx, userId: Id<"users">) {
  return await ctx.db
    .query("supportConversations")
    .withIndex("by_user", (q) => q.eq("userId", userId))
    .order("desc")
    .first();
}

async function loadFor(ctx: QueryCtx, user: Doc<"users">, rawId: string): Promise<{ conv: Doc<"supportConversations">; side: InquirySide }> {
  const id = ctx.db.normalizeId("supportConversations", rawId);
  const conv = id ? await ctx.db.get(id) : null;
  if (!conv) notFound();
  if (conv.userId === user._id) return { conv, side: "member" };
  if (hasPermission(user, "support.manage")) return { conv, side: "admin" };
  notFound();
}

async function append(ctx: MutationCtx, conv: Doc<"supportConversations">, user: Doc<"users">, side: InquirySide, text: string) {
  if (!text) throw new ConvexError({ code: "EMPTY_MESSAGE", message: "Write a message first." });
  const now = Date.now();
  const messageId = await ctx.db.insert("supportMessages", {
    conversationId: conv._id,
    senderId: user._id,
    senderRole: side,
    content: text,
    isRead: false,
    createdAt: now,
  });
  await ctx.db.patch(conv._id, {
    lastMessage: previewOf(text, false),
    lastMessageAt: now,
    lastSenderRole: side,
    status: side === "member" ? "open" : "pending",
    resolvedAt: undefined,
    resolvedBy: undefined,
    memberUnread: side === "admin" ? conv.memberUnread + 1 : conv.memberUnread,
    adminUnread: side === "member" ? conv.adminUnread + 1 : conv.adminUnread,
    updatedAt: now,
  });
  // One ping per burst: only for the first unread message on the other side.
  if (side === "member" && conv.adminUnread === 0) {
    await ctx.scheduler.runAfter(0, internal.telegram.notify.supportToStaff, { conversationId: conv._id, topic: TOPIC_LABELS[conv.topic] });
  } else if (side === "admin" && conv.memberUnread === 0) {
    await ctx.scheduler.runAfter(0, internal.telegram.notify.supportReplyToMember, { userId: conv.userId });
    await ctx.scheduler.runAfter(REPLY_EMAIL_DELAY_MS, internal.support.maybeEmailMember, { conversationId: conv._id });
  }
  return messageId;
}

async function messagesOf(ctx: QueryCtx, conv: Doc<"supportConversations">, side: InquirySide) {
  const rows = await ctx.db
    .query("supportMessages")
    .withIndex("by_conversation", (q) => q.eq("conversationId", conv._id))
    .order("desc")
    .take(300);
  rows.reverse();
  const names = new Map<string, string>();
  return await Promise.all(
    rows.map(async (m) => {
      let senderName: string | null = null;
      // Staff names are shown only to staff; users see the support team identity.
      if (side === "admin" && m.senderRole === "admin") {
        if (!names.has(m.senderId)) names.set(m.senderId, (await ctx.db.get(m.senderId))?.name ?? "Staff");
        senderName = names.get(m.senderId)!;
      }
      return {
        _id: m._id,
        senderRole: m.senderRole,
        content: m.content,
        isRead: m.isRead,
        createdAt: m.createdAt,
        mine: m.senderRole === side,
        senderName,
      };
    }),
  );
}

// ---------- User ----------

/**
 * The signed-in user's latest support conversation with its messages, or
 * null if they never wrote. `canReply` is false once it is resolved; the next
 * message then starts a new conversation.
 */
export const myConversation = query({
  args: {},
  handler: async (ctx) => {
    const viewer = await getViewer(ctx);
    if (!viewer) return null;
    const conv = await latestFor(ctx, viewer._id);
    if (!conv) return null;
    return {
      _id: conv._id,
      topic: conv.topic,
      status: conv.status,
      createdAt: conv.createdAt,
      resolvedAt: conv.resolvedAt ?? null,
      messages: await messagesOf(ctx, conv, "member"),
    };
  },
});

/** Unread support replies for the floating button badge. */
export const myUnreadCount = query({
  args: {},
  handler: async (ctx) => {
    const viewer = await getViewer(ctx);
    if (!viewer) return 0;
    return (await latestFor(ctx, viewer._id))?.memberUnread ?? 0;
  },
});

/**
 * Sends a message to support. Continues the active conversation, or starts a
 * new one (with `topic`) when there is none or the last one was resolved.
 */
export const send = mutation({
  args: { content: v.string(), topic: v.optional(supportTopic), startedOn: v.optional(v.string()) },
  handler: async (ctx, args): Promise<{ conversationId: Id<"supportConversations">; created: boolean }> => {
    const user = await requireActiveUser(ctx);
    const text = cleanMessage(args.content);
    if (!text) throw new ConvexError({ code: "EMPTY_MESSAGE", message: "Write a message first." });

    const latest = await latestFor(ctx, user._id);
    if (latest && latest.status !== "resolved") {
      await enforceRateLimit(ctx, `supportMsg:${user._id}`, SUPPORT_RATES.memberMessage);
      await append(ctx, latest, user, "member", text);
      return { conversationId: latest._id, created: false };
    }

    await enforceRateLimit(ctx, `supportCreate:${user._id}`, SUPPORT_RATES.create);
    await enforceRateLimit(ctx, `supportMsg:${user._id}`, SUPPORT_RATES.memberMessage);
    const now = Date.now();
    const startedOn = args.startedOn?.startsWith("/") ? args.startedOn.slice(0, 200) : undefined;
    const conversationId = await ctx.db.insert("supportConversations", {
      userId: user._id,
      topic: args.topic ?? "other",
      status: "open",
      lastMessage: "",
      lastMessageAt: now,
      lastSenderRole: "member",
      memberUnread: 0,
      adminUnread: 0,
      startedOn,
      createdAt: now,
      updatedAt: now,
    });
    await append(ctx, (await ctx.db.get(conversationId))!, user, "member", text);
    const { supportEmail } = await getSettings(ctx);
    if (supportEmail) {
      await ctx.scheduler.runAfter(0, internal.support.notifyStaffNew, { to: supportEmail, conversationId, topic: TOPIC_LABELS[args.topic ?? "other"] });
    }
    return { conversationId, created: true };
  },
});

/** Marks the other side's messages read for the caller (owner or staff). */
export const markRead = mutation({
  args: { conversationId: v.string() },
  handler: async (ctx, args) => {
    const user = await requireUser(ctx);
    const { conv, side } = await loadFor(ctx, user, args.conversationId);
    const from = side === "member" ? "admin" : "member";
    const unread = await ctx.db
      .query("supportMessages")
      .withIndex("by_conversation_unread", (q) => q.eq("conversationId", conv._id).eq("senderRole", from).eq("isRead", false))
      .collect();
    for (const m of unread) await ctx.db.patch(m._id, { isRead: true });
    const counter = side === "member" ? "memberUnread" : "adminUnread";
    if (conv[counter] !== 0) await ctx.db.patch(conv._id, { [counter]: 0 });
    return unread.length;
  },
});

// ---------- Staff ----------

/** The support inbox. Search matches the user's name or email and the last message. */
export const adminList = query({
  args: { status: v.optional(inquiryStatus), search: v.optional(v.string()), unreadOnly: v.optional(v.boolean()), assignedToMe: v.optional(v.boolean()) },
  handler: async (ctx, args) => {
    const staff = await requirePermission(ctx, "support.manage");
    const rows = args.status
      ? await ctx.db.query("supportConversations").withIndex("by_status", (q) => q.eq("status", args.status!)).order("desc").take(300)
      : await ctx.db.query("supportConversations").withIndex("by_last_message").order("desc").take(300);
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
          return {
            _id: c._id,
            topic: c.topic,
            status: c.status,
            lastMessage: c.lastMessage,
            lastMessageAt: c.lastMessageAt,
            lastSenderRole: c.lastSenderRole,
            unread: c.adminUnread,
            createdAt: c.createdAt,
            member: { name: member?.name ?? null, email: member?.email ?? null },
            assignee: assignee ? { _id: assignee._id, name: assignee.name ?? assignee.email ?? "Staff" } : null,
          };
        }),
    );
    const term = args.search?.trim().toLowerCase();
    const filtered = term ? items.filter((i) => [i.member.name, i.member.email, i.lastMessage].some((s) => s?.toLowerCase().includes(term))) : items;
    return filtered.slice(0, 200);
  },
});

/** Conversations with unread user messages, for the admin nav badge. */
export const adminUnreadCount = query({
  args: {},
  handler: async (ctx) => {
    await requirePermission(ctx, "support.manage");
    const rows = await ctx.db.query("supportConversations").withIndex("by_last_message").order("desc").take(500);
    return rows.filter((c) => c.adminUnread > 0).length;
  },
});

/** One conversation for staff, with what they need to help: account and membership summary. */
export const adminGet = query({
  args: { conversationId: v.string() },
  handler: async (ctx, args) => {
    const staff = await requirePermission(ctx, "support.manage");
    const id = ctx.db.normalizeId("supportConversations", args.conversationId);
    const conv = id ? await ctx.db.get(id) : null;
    if (!conv) return null;
    const member = await ctx.db.get(conv.userId);
    const assignee = conv.assignedAdminId ? await ctx.db.get(conv.assignedAdminId) : null;
    const latestSub = member
      ? await ctx.db.query("subscriptions").withIndex("by_user", (q) => q.eq("userId", member._id)).order("desc").first()
      : null;
    return {
      _id: conv._id,
      topic: conv.topic,
      status: conv.status,
      startedOn: conv.startedOn ?? null,
      createdAt: conv.createdAt,
      lastMessageAt: conv.lastMessageAt,
      resolvedAt: conv.resolvedAt ?? null,
      messages: await messagesOf(ctx, conv, "admin"),
      viewerId: staff._id,
      assignee: assignee ? { _id: assignee._id, name: assignee.name ?? assignee.email ?? "Staff" } : null,
      member: member
        ? {
            _id: member._id,
            name: member.name ?? null,
            email: member.email ?? null,
            accountStatus: member.status ?? "active",
            joinedAt: member._creationTime,
            subscription: latestSub
              ? {
                  planName: latestSub.planName,
                  tier: await subscriptionTier(ctx, latestSub),
                  status: latestSub.status === "active" && latestSub.currentPeriodEnd <= Date.now() ? "expired" : latestSub.status,
                  currentPeriodEnd: latestSub.currentPeriodEnd,
                }
              : null,
          }
        : null,
    };
  },
});

async function staffConversation(ctx: MutationCtx, rawId: string) {
  const staff = await requirePermission(ctx, "support.manage");
  const id = ctx.db.normalizeId("supportConversations", rawId);
  const conv = id ? await ctx.db.get(id) : null;
  if (!conv) notFound();
  return { staff, conv };
}

export const adminReply = mutation({
  args: { conversationId: v.string(), content: v.string() },
  handler: async (ctx, args) => {
    const { staff, conv } = await staffConversation(ctx, args.conversationId);
    await enforceRateLimit(ctx, `supportAdminMsg:${staff._id}`, SUPPORT_RATES.adminMessage);
    return await append(ctx, conv, staff, "admin", cleanMessage(args.content));
  },
});

/** Resolve (close), reopen or mark pending. */
export const adminSetStatus = mutation({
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
      action: "support.status_changed",
      targetType: "supportConversation",
      targetId: conv._id,
      metadata: { from: conv.status, to: args.status },
    });
  },
});

/** Staff who can be assigned support conversations. */
export const adminAssignees = query({
  args: {},
  handler: async (ctx) => {
    await requirePermission(ctx, "support.manage");
    const out = [];
    for (const role of ["admin", "super_admin"] as const) {
      const rows = await ctx.db.query("users").withIndex("by_role", (q) => q.eq("role", role)).collect();
      for (const u of rows) {
        if ((u.status ?? "active") === "active" && hasPermission(u, "support.manage")) out.push({ _id: u._id, name: u.name ?? u.email ?? "Staff" });
      }
    }
    return out;
  },
});

export const adminAssign = mutation({
  args: { conversationId: v.string(), adminId: v.union(v.id("users"), v.null()) },
  handler: async (ctx, args) => {
    const { staff, conv } = await staffConversation(ctx, args.conversationId);
    if (args.adminId) {
      const target = await ctx.db.get(args.adminId);
      if (!target || (target.status ?? "active") !== "active" || !hasPermission(target, "support.manage")) {
        throw new ConvexError({ code: "INVALID_ASSIGNEE", message: "Conversations can only be assigned to active admins." });
      }
    }
    await ctx.db.patch(conv._id, { assignedAdminId: args.adminId ?? undefined, updatedAt: Date.now() });
    await logAudit(ctx, {
      adminId: staff._id,
      action: "support.assigned",
      targetType: "supportConversation",
      targetId: conv._id,
      metadata: { from: conv.assignedAdminId ?? null, to: args.adminId },
    });
  },
});

// ---------- Email notifications ----------

function escapeHtml(s: string) {
  return s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);
}

const siteUrl = () => (process.env.SITE_URL ?? "http://localhost:3000").replace(/\/$/, "");

export const notifyStaffNew = internalAction({
  args: { to: v.string(), conversationId: v.id("supportConversations"), topic: v.string() },
  handler: async (_ctx, a) => {
    if (!emailConfigured()) return;
    const link = `${siteUrl()}/admin/support/${a.conversationId}`;
    try {
      await sendEmail({
        to: a.to,
        subject: `New support message: ${a.topic}`,
        text: `Someone wrote to customer support (${a.topic}). Reply at ${link}`,
        html: `<p>Someone wrote to customer support (<strong>${escapeHtml(a.topic)}</strong>).</p><p><a href="${link}">Open the conversation</a></p>`,
      });
    } catch (err) {
      console.error("Support staff email failed", err instanceof Error ? err.message : "unknown");
    }
  },
});

export const replyEmailCandidate = internalQuery({
  args: { conversationId: v.id("supportConversations") },
  handler: async (ctx, a) => {
    const conv = await ctx.db.get(a.conversationId);
    if (!conv || conv.memberUnread === 0) return null;
    if (conv.memberEmailedAt && Date.now() - conv.memberEmailedAt < REPLY_EMAIL_GAP_MS) return null;
    const member = await ctx.db.get(conv.userId);
    if (!member?.email || (member.status ?? "active") !== "active") return null;
    return { to: member.email };
  },
});

export const markReplyEmailed = internalMutation({
  args: { conversationId: v.id("supportConversations") },
  handler: async (ctx, a) => {
    const conv = await ctx.db.get(a.conversationId);
    if (!conv) return false;
    if (conv.memberEmailedAt && Date.now() - conv.memberEmailedAt < REPLY_EMAIL_GAP_MS) return false;
    await ctx.db.patch(conv._id, { memberEmailedAt: Date.now() });
    return true;
  },
});

/** Emails the user about an unread support reply, at most once per REPLY_EMAIL_GAP_MS. Never includes message text. */
export const maybeEmailMember = internalAction({
  args: { conversationId: v.id("supportConversations") },
  handler: async (ctx, a) => {
    if (!emailConfigured()) return;
    const candidate = await ctx.runQuery(internal.support.replyEmailCandidate, a);
    if (!candidate) return;
    if (!(await ctx.runMutation(internal.support.markReplyEmailed, a))) return;
    const link = `${siteUrl()}/dashboard/support`;
    try {
      await sendEmail({
        to: candidate.to,
        subject: "Our support team replied",
        text: `Our support team replied to your message. Read it at ${link}`,
        html: `<p>Our support team replied to your message.</p><p><a href="${link}">Read the reply</a></p>`,
      });
    } catch (err) {
      console.error("Support reply email failed", err instanceof Error ? err.message : "unknown");
    }
  },
});
