import { v } from "convex/values";
import { internal } from "./_generated/api";
import type { Doc, Id } from "./_generated/dataModel";
import { internalAction, internalMutation, internalQuery, type MutationCtx } from "./_generated/server";
import { emailConfigured, sendEmail } from "./lib/email";
import { t, type Locale, type MessageKey } from "./lib/i18n";
import { profileRef } from "./lib/inquiries";
import { logMeetingEvent, responseTtlMs } from "./lib/meetings/booking";
import { channelState, flagIfUnreachable, getOwnerChannels, type OwnerUpdateEvent, type SubscriberEvent } from "./lib/meetings/notify";
import { hashResponseToken, newToken, responseUrl } from "./lib/meetings/tokens";
import { formatMeetingTime, HOUR, MINUTE, zoneLabel } from "./lib/meetings/time";
import { accountByUser } from "./lib/telegram/accounts";
import { botConfigured, callTelegram, isPublicHttps, siteUrl, TelegramApiError } from "./lib/telegram/api";
import { sendWhatsAppTemplate, type SendResult } from "./lib/whatsapp";

/**
 * Delivery of meeting notifications.
 *
 * Owners: each `meetingNotifications` row is delivered by `deliver` on its own
 * schedule: `prepare` (mutation) checks the row, takes a short lease and mints a
 * fresh response token whose hash is stored; the action sends it; `record`
 * (mutation) stores the outcome and schedules a retry with backoff for
 * temporary failures. The raw token only exists in memory between `prepare`
 * and the provider call. `sent` means the provider accepted the message;
 * `delivered` is only ever set from a WhatsApp delivery receipt.
 *
 * Subscribers: best-effort notices on the channels they already use.
 */

export const MAX_ATTEMPTS = 5;
/** Wait before attempt n+1 after a temporary failure of attempt n. */
export const BACKOFF_MS = [1, 5, 30, 120].map((m) => m * MINUTE);
const LEASE_MS = 5 * MINUTE;
const siteName = () => process.env.SITE_NAME ?? "Meethabesha";

/** Error text safe to store and show to staff: no tokens, links or credentials. */
export function sanitizeError(message: string) {
  return message
    .replace(/https?:\/\/\S+/g, "[link]")
    .replace(/[A-Za-z0-9_-]{32,}/g, "[redacted]")
    .slice(0, 200);
}

async function revokeToken(ctx: MutationCtx, tokenId: Id<"meetingResponseTokens"> | undefined, now: number) {
  if (!tokenId) return;
  const tk = await ctx.db.get(tokenId);
  if (tk && !tk.revokedAt && !tk.usedAt) await ctx.db.patch(tokenId, { revokedAt: now });
}

type Prepared =
  | { action: "skip" }
  | {
      action: "send";
      channel: "whatsapp" | "telegram";
      kind: "new_request" | "update";
      event: OwnerUpdateEvent | null;
      to: string;
      token: string;
      url: string;
      locale: Locale;
      hours: number;
      time: string | null;
      zone: string | null;
    };

export const prepare = internalMutation({
  args: { notificationId: v.id("meetingNotifications") },
  handler: async (ctx, { notificationId }): Promise<Prepared> => {
    const now = Date.now();
    const n = await ctx.db.get(notificationId);
    if (!n || (n.status !== "pending" && n.status !== "retry_scheduled")) return { action: "skip" };
    // Another attempt holds the lease, or the retry isn't due yet.
    if (n.nextRetryAt !== undefined && n.nextRetryAt > now + 5_000) return { action: "skip" };

    const skip = async (reason: string): Promise<Prepared> => {
      await ctx.db.patch(notificationId, { status: "skipped", lastError: reason, nextRetryAt: undefined, updatedAt: now });
      await revokeToken(ctx, n.tokenId, now);
      if (n.kind === "new_request") await flagIfUnreachable(ctx, n.requestId);
      return { action: "skip" };
    };
    const req = await ctx.db.get(n.requestId);
    if (!req) return await skip("request_missing");
    if (n.kind === "new_request" && req.status !== "pending_owner_response") return await skip("request_closed");
    if (n.kind === "new_request" && (req.deadlineAt ?? 0) <= now) return await skip("deadline_passed");
    const channels = await getOwnerChannels(ctx, req.profileId);
    const st = channelState(channels, n.channel, n.kind);
    if (!st.deliverable || !channels) return await skip(st.reason ?? "not_set_up");

    // A fresh link per attempt; the previous one (never confirmed delivered) stops working.
    await revokeToken(ctx, n.tokenId, now);
    const purpose = n.kind === "new_request" ? "respond" : "view";
    const expiresAt = purpose === "respond" ? req.deadlineAt! : now + (await responseTtlMs(ctx));
    const token = newToken();
    const tokenId = await ctx.db.insert("meetingResponseTokens", {
      requestId: req._id,
      tokenHash: await hashResponseToken(token),
      channel: n.channel,
      purpose,
      notificationId,
      expiresAt,
      createdAt: now,
    });
    await ctx.db.patch(notificationId, { status: "pending", attempts: n.attempts + 1, tokenId, nextRetryAt: now + LEASE_MS, updatedAt: now });

    const locale = channels.locale;
    const at = req.confirmedStartAt ?? null;
    return {
      action: "send",
      channel: n.channel,
      kind: n.kind,
      event: (n.event as OwnerUpdateEvent | undefined) ?? null,
      to: n.channel === "whatsapp" ? channels.whatsappNumber! : channels.telegramChatId!,
      token,
      url: responseUrl(token),
      locale,
      hours: Math.max(1, Math.round((expiresAt - now) / HOUR)),
      time: at ? formatMeetingTime(at, req.timezone, locale === "am" ? "am-ET" : "en-GB") : null,
      zone: at ? zoneLabel(at, req.timezone) : null,
    };
  },
});

export const record = internalMutation({
  args: {
    notificationId: v.id("meetingNotifications"),
    ok: v.boolean(),
    providerMessageId: v.optional(v.string()),
    retriable: v.boolean(),
    error: v.optional(v.string()),
    blocked: v.optional(v.boolean()),
  },
  handler: async (ctx, a) => {
    const n = await ctx.db.get(a.notificationId);
    if (!n) return;
    const now = Date.now();
    if (a.ok) {
      await ctx.db.patch(n._id, { status: "sent", providerMessageId: a.providerMessageId, lastError: undefined, nextRetryAt: undefined, updatedAt: now });
      await logMeetingEvent(ctx, { requestId: n.requestId, actorType: "system", action: "owner_notified", metadata: { channel: n.channel, kind: n.kind, attempts: n.attempts } });
      return;
    }
    if (a.blocked && n.channel === "telegram") {
      const req = await ctx.db.get(n.requestId);
      const channels = req ? await getOwnerChannels(ctx, req.profileId) : null;
      if (channels && !channels.telegramBlockedAt) await ctx.db.patch(channels._id, { telegramBlockedAt: now, updatedAt: now });
    }
    const error = sanitizeError(a.error ?? "send failed");
    if (a.retriable && n.attempts < MAX_ATTEMPTS) {
      const delay = BACKOFF_MS[Math.min(n.attempts, BACKOFF_MS.length) - 1] ?? BACKOFF_MS[0];
      await ctx.db.patch(n._id, { status: "retry_scheduled", lastError: error, nextRetryAt: now + delay, updatedAt: now });
      await ctx.scheduler.runAfter(delay, internal.meetingNotify.deliver, { notificationId: n._id });
      return;
    }
    await ctx.db.patch(n._id, { status: "failed", lastError: error, nextRetryAt: undefined, updatedAt: now });
    await revokeToken(ctx, n.tokenId, now);
    await logMeetingEvent(ctx, { requestId: n.requestId, actorType: "system", action: "owner_notification_failed", metadata: { channel: n.channel, kind: n.kind, attempts: n.attempts } });
    if (n.kind === "new_request") await flagIfUnreachable(ctx, n.requestId);
  },
});

const OWNER_UPDATE_KEYS: Record<OwnerUpdateEvent, MessageKey> = {
  confirmed: "owner.update.confirmed",
  cancelled: "owner.update.cancelled",
  proposal_rejected: "owner.update.proposal_rejected",
  expired: "owner.update.expired",
  cancelled_by_admin: "owner.update.cancelled_by_admin",
};

async function sendOwnerTelegram(p: Extract<Prepared, { action: "send" }>): Promise<SendResult & { blocked?: boolean }> {
  const site = siteName();
  const text =
    p.kind === "new_request"
      ? t(p.locale, "owner.newRequest", { site, hours: p.hours })
      : t(p.locale, OWNER_UPDATE_KEYS[p.event ?? "cancelled"], { site, time: p.time ?? "", zone: p.zone ?? "" });
  // Telegram only accepts public https URLs in buttons; in development the link goes in the text.
  const button = isPublicHttps(p.url) ? { inline_keyboard: [[{ text: t(p.locale, p.kind === "new_request" ? "owner.review" : "owner.viewUpdate"), url: p.url }]] } : undefined;
  try {
    const msg = await callTelegram<{ message_id?: number }>("sendMessage", {
      chat_id: p.to,
      text: (button ? text : `${text}\n\n${t(p.locale, "owner.linkText", { url: p.url })}`).slice(0, 4096),
      reply_markup: button,
      protect_content: true,
      link_preview_options: { is_disabled: true },
    });
    return { ok: true, providerMessageId: `tg:${msg?.message_id ?? "sent"}` };
  } catch (e) {
    if (e instanceof TelegramApiError) {
      if (e.isBlocked) return { ok: false, retriable: false, blocked: true, error: "Telegram 403: the owner blocked the bot" };
      const retriable = e.status === 429 || e.status >= 500;
      return { ok: false, retriable, error: `Telegram ${e.status}: ${e.description}` };
    }
    return { ok: false, retriable: true, error: "Telegram request failed (network)" };
  }
}

export const deliver = internalAction({
  args: { notificationId: v.id("meetingNotifications") },
  handler: async (ctx, { notificationId }): Promise<void> => {
    const p = await ctx.runMutation(internal.meetingNotify.prepare, { notificationId });
    if (p.action !== "send") return;
    let result: SendResult & { blocked?: boolean };
    try {
      result =
        p.channel === "whatsapp"
          ? await sendWhatsAppTemplate({ to: p.to, kind: p.kind, locale: p.locale, urlSuffix: p.token })
          : await sendOwnerTelegram(p);
    } catch {
      result = { ok: false, retriable: true, error: "send failed unexpectedly" };
    }
    await ctx.runMutation(internal.meetingNotify.record, {
      notificationId,
      ok: result.ok,
      providerMessageId: result.ok ? result.providerMessageId : undefined,
      retriable: !result.ok && result.retriable,
      error: result.ok ? undefined : result.error,
      blocked: result.blocked,
    });
  },
});

// ---------- Subscribers ----------

const MEMBER_KEYS: Record<SubscriberEvent, MessageKey> = {
  confirmed: "meeting.member.confirmed",
  declined: "meeting.member.declined",
  proposed: "meeting.member.proposed",
  cancelled_by_admin: "meeting.member.cancelled_by_admin",
  expired: "meeting.member.expired",
  proposal_rejected: "meeting.member.proposal_rejected",
};

const EMAIL_SUBJECT: Record<SubscriberEvent, string> = {
  confirmed: "Your meeting is confirmed",
  declined: "Update on your meeting request",
  proposed: "A new time was suggested for your meeting",
  cancelled_by_admin: "Your meeting request was cancelled",
  expired: "Your meeting request has expired",
  proposal_rejected: "Your meeting request is closed",
};

export const subscriberInfo = internalQuery({
  args: { requestId: v.id("meetingRequests") },
  handler: async (ctx, { requestId }) => {
    const req = await ctx.db.get(requestId);
    if (!req) return null;
    const user = await ctx.db.get(req.subscriberId);
    if (!user || (user.status ?? "active") !== "active") return null;
    const account = await accountByUser(ctx, user._id);
    return {
      email: user.email ?? null,
      ref: profileRef(req.profileId),
      telegram: account ? { telegramUserId: account.telegramUserId, locale: account.locale, notifications: account.notifications, botBlocked: !!account.botBlocked } : null,
    };
  },
});

function escapeHtml(s: string) {
  return s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);
}

/** Generic notices: no owner names, contact details or message text. */
export const notifySubscriber = internalAction({
  args: { requestId: v.id("meetingRequests"), event: v.string() },
  handler: async (ctx, a): Promise<void> => {
    const event = a.event as SubscriberEvent;
    if (!(event in MEMBER_KEYS)) return;
    const info = await ctx.runQuery(internal.meetingNotify.subscriberInfo, { requestId: a.requestId });
    if (!info) return;
    const path = `/dashboard/meetings/${a.requestId}`;
    const url = `${siteUrl()}${path}`;
    if (botConfigured() && info.telegram && info.telegram.notifications && !info.telegram.botBlocked) {
      const locale = info.telegram.locale;
      await ctx.runAction(internal.telegram.notify.send, {
        telegramUserId: info.telegram.telegramUserId,
        text: t(locale, MEMBER_KEYS[event], { ref: info.ref }),
        keyboard: isPublicHttps(url) ? { inline_keyboard: [[{ text: t(locale, "meeting.open"), url }]] } : undefined,
      });
    }
    if (info.email && emailConfigured()) {
      const site = siteName();
      const line = t("en", MEMBER_KEYS[event], { ref: info.ref }).replace(/^[✅📅]\s*/u, "");
      try {
        await sendEmail({
          to: info.email,
          subject: `${EMAIL_SUBJECT[event]} · ${site}`,
          text: `${line}\n\nSee the details: ${url}`,
          html: `<p>${escapeHtml(line)}</p><p><a href="${url}">See the details</a></p>`,
        });
      } catch (e) {
        console.error("Meeting email failed", e instanceof Error ? e.message.slice(0, 120) : "unknown");
      }
    }
  },
});

export type MeetingNotification = Doc<"meetingNotifications">;
