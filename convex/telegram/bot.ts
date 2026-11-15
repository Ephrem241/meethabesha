import { ConvexError, v } from "convex/values";
import { internal } from "../_generated/api";
import type { Id } from "../_generated/dataModel";
import { internalAction, type ActionCtx } from "../_generated/server";
import type { BotSettings } from "../lib/botConfig";
import type { ChatMode } from "../lib/validators";
import { localeFromLanguageCode, t, type Locale, type MessageKey } from "../lib/i18n";
import { botToken, callTelegram, isPublicHttps, TelegramApiError } from "../lib/telegram/api";
import { decodeCallback, type Callback } from "../lib/telegram/callbacks";
import type { InlineButton, ReplyMarkup, TgCallbackQuery, TgFile, TgMessage, TgUpdate, TgUser } from "../lib/telegram/types";
import type { BotCard } from "./botData";
import {
  btn,
  cardCaption,
  cardKeyboard,
  contactText,
  filtersKeyboard,
  formatDate,
  languageMenu,
  mainMenu,
  reasonKeyboard,
  replyAction,
  replyMenu,
  rows,
  site,
  webAppButton,
  websiteButton,
  type ReplyAction,
} from "./views";

/**
 * The Telegram bot. Runs once per accepted webhook update (see webhook.ts).
 * The Telegram user id always comes from the authenticated update, and every
 * read or write goes through internal functions that apply the website's
 * rules (botData.ts, telegramPayments.ts, ai/assistant.ts).
 */

type Info = {
  locale: Locale;
  mode: ChatMode;
  settings: BotSettings;
  supportEmail: string;
  linked: { userId: Id<"users">; email: string; adult: boolean; notifications: boolean; role: string } | null;
};

type Chat = { ctx: ActionCtx; tg: TgUser; chatId: string; info: Info };

// ---------- Sending ----------

async function api(c: Chat, method: string, params: Record<string, unknown>) {
  try {
    return await callTelegram(method, params);
  } catch (e) {
    if (e instanceof TelegramApiError && e.isBlocked) {
      await c.ctx.runMutation(internal.telegram.notify.markBlocked, { telegramUserId: c.chatId, blocked: true });
      return null;
    }
    throw e;
  }
}

async function say(c: Chat, text: string, keyboard?: ReplyMarkup, protect = false) {
  return await api(c, "sendMessage", {
    chat_id: c.chatId,
    text: text.slice(0, 4096),
    reply_markup: keyboard,
    protect_content: protect,
    link_preview_options: { is_disabled: true },
  });
}

async function sendCard(c: Chat, card: BotCard, opts: { browsing: boolean; canPrev: boolean }) {
  const caption = cardCaption(c.info.locale, card);
  const keyboard = cardKeyboard(c.info.locale, card, { ...opts, linked: !!c.info.linked });
  // Only the server-made face-blurred derivative is ever sent (signed /img preview URL).
  if (c.info.settings.sendPhotos && card.photoUrl && isPublicHttps(card.photoUrl)) {
    try {
      await callTelegram("sendPhoto", { chat_id: c.chatId, photo: card.photoUrl, caption, reply_markup: keyboard, protect_content: true });
      return;
    } catch (e) {
      if (e instanceof TelegramApiError && e.isBlocked) throw e;
      // Fall back to text if Telegram couldn't fetch the photo.
    }
  }
  await say(c, caption, keyboard, true);
}

const menuKeyboard = (c: Chat) => mainMenu(c.info.locale, { linked: !!c.info.linked, miniApp: c.info.settings.miniAppEnabled });
const tt = (c: Chat, key: Parameters<typeof t>[1], vars: Record<string, string | number> = {}) => t(c.info.locale, key, { site: site(), ...vars });

async function showMenu(c: Chat, text?: string) {
  await say(c, text ?? tt(c, "menu.prompt"), menuKeyboard(c));
}

function linkKeyboard(c: Chat) {
  return rows(
    [c.info.settings.miniAppEnabled ? webAppButton(c.info.locale, "/auth") : null],
    [websiteButton(tt(c, "menu.link"), "/dashboard/settings")],
  );
}

/** Turns coded errors from the shared cores into friendly messages. */
async function handleError(c: Chat, e: unknown) {
  const code = e instanceof ConvexError ? ((e.data as { code?: string })?.code ?? null) : null;
  const membershipKb = rows([btn(tt(c, "menu.membership"), { k: "membership" })]);
  switch (code) {
    case "LINK_REQUIRED":
      return await say(c, `${tt(c, "link.required")}\n\n${tt(c, "link.instructions")}`, linkKeyboard(c));
    case "ADULT_REQUIRED":
      return await say(c, tt(c, "adult.required"), rows([btn(tt(c, "adult.confirmButton"), { k: "adult" })]));
    case "NO_SUBSCRIPTION":
      return await say(c, tt(c, "unlock.noSubscription"), membershipKb);
    case "TIER_REQUIRED":
      return await say(c, e instanceof ConvexError ? String((e.data as { message?: string }).message) : tt(c, "unlock.noSubscription"), membershipKb);
    case "NO_CREDITS":
      return await say(c, tt(c, "unlock.noCredits"), membershipKb);
    case "CONTACT_UNAVAILABLE":
      return await say(c, tt(c, "unlock.contactUnavailable"));
    case "NOT_AVAILABLE":
      return await say(c, tt(c, "profile.notAvailable"));
    case "PAYMENTS_DISABLED":
      return await say(c, tt(c, "pay.unavailable"));
    case "RATE_LIMITED":
      return await say(c, tt(c, "error.rateLimited"));
    case "STARS_UNAVAILABLE":
      return await say(c, tt(c, "membership.starsUnavailable"));
    case "TELEGRAM_REQUIRED":
      return await say(c, tt(c, "link.required"), linkKeyboard(c));
    default:
      if (e instanceof ConvexError && typeof e.data === "string") return await say(c, e.data);
      console.error("Bot handler failed", e instanceof Error ? e.message : "unknown");
      return await say(c, tt(c, "error.generic"));
  }
}

// ---------- Features ----------

/** A profile owner opening their meeting-notification setup link. Never shows member menus or plans. */
async function ownerSetup(c: Chat, token: string) {
  const res = await c.ctx.runMutation(internal.telegram.meetingOwners.claim, { token, chatId: c.chatId, languageCode: c.tg.language_code });
  if (res.status === "linked") return await say(c, t(res.locale, "owner.linked", { site: site() }));
  return await say(c, tt(c, "owner.linkInvalid"));
}

async function stopMeetings(c: Chat) {
  const res = await c.ctx.runMutation(internal.telegram.meetingOwners.optOut, { chatId: c.chatId });
  if (!res.count) return await say(c, tt(c, "owner.notLinked"));
  return await say(c, t(res.locale ?? c.info.locale, "owner.stopped", { site: site() }));
}

async function start(c: Chat, payload: string | undefined) {
  if (payload?.startsWith("mo_")) return await ownerSetup(c, payload.slice(3));
  if (payload?.startsWith("link_")) {
    const res = await c.ctx.runMutation(internal.telegram.linking.claimLinkToken, {
      token: payload.slice(5),
      telegramUser: { id: c.tg.id, username: c.tg.username, first_name: c.tg.first_name, language_code: c.tg.language_code },
    });
    switch (res.status) {
      case "claimed":
        return await say(c, tt(c, "link.claimed", { name: res.name }));
      case "alreadyLinked":
        return await showMenu(c, tt(c, "link.success", { email: res.email }));
      case "conflict":
        return await say(c, tt(c, "link.conflict"));
      case "telegramTaken":
        return await say(c, tt(c, "link.telegramTaken"));
      case "userTaken":
        return await say(c, tt(c, "link.userTaken"));
      default:
        return await say(c, tt(c, "link.invalid"));
    }
  }
  const extra = c.info.locale === "am" ? c.info.settings.welcomeAm : c.info.settings.welcomeEn;
  const status = c.info.linked ? tt(c, "welcome.linked", { email: c.info.linked.email }) : tt(c, "welcome.notLinked");
  // The welcome carries the bottom keyboard (Plans, Sample Profiles, How it works, Menu); the plans follow.
  await say(c, [tt(c, "welcome.title"), "", tt(c, "welcome.body"), extra ? `\n${extra}` : "", "", status].join("\n").replace(/\n{3,}/g, "\n\n"), replyMenu(c.info.locale));
  await plansMessage(c);
}

/** A tap on the bottom keyboard. Leaves AI, receipt and report modes first. */
async function onReply(c: Chat, action: ReplyAction) {
  if (c.info.mode !== "menu") await c.ctx.runMutation(internal.telegram.botData.setMode, { telegramUserId: c.chatId, mode: "menu" });
  switch (action) {
    case "plans":
      return await plansMessage(c);
    case "samples":
      return await samplesView(c);
    case "how":
      return await howItWorks(c);
    case "menu":
      return await showMenu(c);
  }
}

// ---------- Sample profiles and how it works ----------

/** Photos for the samples album. A failed fetch on Telegram's side only drops the album; the list still goes out. */
async function sendAlbum(c: Chat, urls: string[], caption: string) {
  try {
    if (urls.length === 1) {
      await api(c, "sendPhoto", { chat_id: c.chatId, photo: urls[0], caption, protect_content: true });
      return;
    }
    await api(c, "sendMediaGroup", {
      chat_id: c.chatId,
      media: urls.slice(0, 10).map((media, i) => ({ type: "photo", media, ...(i === 0 ? { caption } : {}) })),
      protect_content: true,
    });
  } catch {
    // Telegram couldn't fetch a photo.
  }
}

/** The homepage's free sample profiles: a blurred photo album, then a list with a button per profile. */
async function samplesView(c: Chat) {
  const cards = await c.ctx.runQuery(internal.telegram.botData.samples, { telegramUserId: c.chatId });
  const plansButton = btn(tt(c, "samples.seePlans"), { k: "plans" });
  if (cards.length === 0) return await say(c, tt(c, "samples.empty"), rows([plansButton], [btn("☰", { k: "menu" })]));
  // Only the server-made face-blurred derivatives are ever sent (signed /img preview URLs).
  const photos = c.info.settings.sendPhotos ? cards.map((x) => x.photoUrl).filter((u): u is string => !!u && isPublicHttps(u)) : [];
  if (photos.length > 0) await sendAlbum(c, photos, tt(c, "samples.albumCaption"));
  const lines = cards.map((x, i) => {
    const place = [x.city, x.area].filter(Boolean).join(" · ");
    const head = `${i + 1}. <b>${esc(x.name)}</b>, ${x.age}${x.verified ? " ✅" : ""}${place ? ` — ${esc(place)}` : ""} · 💎 ${esc(x.category)}`;
    return x.intentions.length ? `${head}\n    ${esc(tt(c, "profile.lookingFor", { value: x.intentions.slice(0, 2).join(", ") }))}` : head;
  });
  const viewButtons = cards.map((x) => btn(`ℹ️ ${x.name}, ${x.age}`, { k: "view", profileId: x.profileId }));
  const viewRows: InlineButton[][] = [];
  for (let i = 0; i < viewButtons.length; i += 2) viewRows.push(viewButtons.slice(i, i + 2));
  await sayHtml(
    c,
    [`🔥 <b>${esc(tt(c, "samples.title"))}</b>`, "", lines.join("\n\n"), "", `<i>${esc(tt(c, "samples.note"))}</i>`].join("\n"),
    rows(...viewRows, [plansButton], [btn("☰", { k: "menu" })]),
    true,
  );
}

/** Steps from sample to unlocked contact, and the common questions. */
async function howItWorks(c: Chat) {
  const faq = esc(tt(c, "how.faq")).replace(/^(❓[^\n]*)$/gm, "<b>$1</b>");
  const support = c.info.supportEmail ? `\n\n${esc(tt(c, "help.support", { email: c.info.supportEmail }))}` : "";
  await sayHtml(
    c,
    `ℹ️ <b>${esc(tt(c, "how.title"))}</b>\n\n${esc(tt(c, "how.steps"))}\n\n<b>${esc(tt(c, "how.faqTitle"))}</b>\n\n${faq}${support}`,
    rows(
      [btn(tt(c, "kb.plans"), { k: "plans" }), btn(tt(c, "kb.samples"), { k: "samples" })],
      [websiteButton(tt(c, "how.allQuestions"), "/#faq")],
      [btn("☰", { k: "menu" })],
    ),
  );
}

// ---------- Plans and manual payment ----------

const esc = (s: string) => s.replace(/[&<>]/g, (ch) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;" })[ch]!);
const money = (amount: number, currency: string) => `${amount.toLocaleString("en-US")} ${currency === "ETB" ? "Birr" : currency}`;

/** HTML-formatted message. Every dynamic value must go through `esc`. */
async function sayHtml(c: Chat, html: string, keyboard?: ReplyMarkup, protect = false) {
  return await api(c, "sendMessage", {
    chat_id: c.chatId,
    text: html.slice(0, 4096),
    parse_mode: "HTML",
    reply_markup: keyboard,
    protect_content: protect,
    link_preview_options: { is_disabled: true },
  });
}

function supportButton(c: Chat) {
  const url = process.env.TELEGRAM_SUPPORT_URL;
  return url && isPublicHttps(url) ? { text: tt(c, "pay.support"), url } : null;
}

/** Every plan with its price and features, and one button per plan. */
async function plansMessage(c: Chat) {
  const m = await c.ctx.runQuery(internal.telegram.botData.membership, { telegramUserId: c.chatId });
  if (m.plans.length === 0) return await say(c, tt(c, "pay.noPlans"), menuKeyboard(c));
  const blocks = m.plans.map((p) =>
    [
      `👇 <b>${esc(p.name)}</b>${p.isPopular ? ` · ${esc(tt(c, "pay.popular"))}` : ""}`,
      `<b>${esc(money(p.price, p.currency))}</b>/${esc(tt(c, `pay.per.${p.interval}` as MessageKey))} · ${esc(tt(c, "pay.unlocks", { credits: p.credits }))}`,
      ...p.features.map((f) => `  ✓ ${esc(f)}`),
    ].join("\n"),
  );
  const planButtons = m.plans.map((p) => btn(p.name, { k: "plan", planId: p._id }));
  const planRows: (typeof planButtons)[] = [];
  for (let i = 0; i < planButtons.length; i += 3) planRows.push(planButtons.slice(i, i + 3));
  await sayHtml(
    c,
    [`💎 <b>${esc(tt(c, "membership.choose"))}</b>`, "", blocks.join("\n\n"), "", `👇 ${esc(tt(c, "pay.pickPlan"))}`].join("\n"),
    // Paying needs a linked account, so unlinked users get the link button right here.
    rows(...planRows, [c.info.linked ? null : btn(tt(c, "menu.link"), { k: "link" })], [btn("☰", { k: "menu" })]),
  );
}

/** A plan was tapped: ask for the payment method (or ask to link first). */
async function choosePlan(c: Chat, planId: Id<"plans">) {
  if (!c.info.linked) return await say(c, tt(c, "pay.linkFirst"), linkKeyboard(c));
  if (!c.info.linked.adult) throw new ConvexError({ code: "ADULT_REQUIRED" });
  const m = await c.ctx.runQuery(internal.telegram.botData.membership, { telegramUserId: c.chatId });
  const plan = m.plans.find((p) => p._id === planId);
  if (!plan) return await say(c, tt(c, "pay.planUnavailable"), rows([btn(tt(c, "menu.membership"), { k: "membership" })]));
  const accounts = await c.ctx.runQuery(internal.telegram.botData.paymentAccounts, {});
  if (accounts.length === 0) return await say(c, tt(c, "pay.unavailable"), rows([supportButton(c)], [btn("☰", { k: "menu" })]));
  const methodButtons = accounts.map((a, i) => btn(a.label, { k: "payAcct", planId, accountIndex: i }));
  const methodRows: (typeof methodButtons)[] = [];
  for (let i = 0; i < methodButtons.length; i += 2) methodRows.push(methodButtons.slice(i, i + 2));
  await sayHtml(
    c,
    `✅ <b>${esc(plan.name)}</b> ${esc(tt(c, "pay.selected"))}\n<b>${esc(money(plan.price, plan.currency))}</b>/${esc(tt(c, `pay.per.${plan.interval}` as MessageKey))}\n\n${esc(tt(c, "pay.chooseMethod"))} 👇`,
    rows(...methodRows, [plan.starsPrice ? btn(tt(c, "membership.payStars", { stars: plan.starsPrice }), { k: "payStars", planId }) : null], [btn("☰", { k: "menu" })]),
  );
}

/** A payment method was tapped: start the payment and show where to send the money. */
async function payWithAccount(c: Chat, planId: Id<"plans">, accountIndex: number) {
  if (!c.info.linked) return await say(c, tt(c, "pay.linkFirst"), linkKeyboard(c));
  const accounts = await c.ctx.runQuery(internal.telegram.botData.paymentAccounts, {});
  const account = accounts[accountIndex];
  if (!account) return await choosePlan(c, planId);
  const p = await c.ctx.runMutation(internal.telegram.botData.startManualPayment, { telegramUserId: c.chatId, planId });
  const lines = [
    `💎 <b>${esc(p.planName)}</b> — ${esc(money(p.amount, p.currency))}/${esc(tt(c, `pay.per.${p.interval}` as MessageKey))}`,
    "",
    `${esc(tt(c, "pay.payVia"))} <b>${esc(account.label)}</b>`,
    "",
    `👤 ${esc(tt(c, "pay.accountName"))}: ${esc(account.accountName)}`,
    `🔢 ${esc(tt(c, "pay.accountNumber"))}: <code>${esc(account.accountNumber)}</code>`,
    `🧾 ${esc(tt(c, "pay.code"))}: <code>${esc(p.reference)}</code>`,
    account.instructions ? `\n${esc(account.instructions)}` : "",
    "",
    `<i>${esc(tt(c, "pay.tapToCopy"))}</i>`,
    "",
    esc(tt(c, "pay.afterPay")),
  ];
  await sayHtml(
    c,
    lines.join("\n").replace(/\n{3,}/g, "\n\n"),
    rows([btn(tt(c, "pay.sendReceipt"), { k: "receipt", reference: p.reference, accountIndex }), supportButton(c)]),
  );
}

const MAX_RECEIPT_BYTES = 8 * 1024 * 1024;
const IMAGE_EXT: Record<string, string> = { jpg: "image/jpeg", jpeg: "image/jpeg", png: "image/png", webp: "image/webp" };

/** A photo (or image file) sent while the bot waits for a receipt. */
async function receiptPhoto(c: Chat, m: TgMessage) {
  const photo = m.photo?.length ? m.photo[m.photo.length - 1] : null;
  const doc = m.document && /^image\/(jpeg|png|webp)$/.test(m.document.mime_type ?? "") ? m.document : null;
  const file = photo ?? doc;
  if (!file || (file.file_size ?? 0) > MAX_RECEIPT_BYTES) return await say(c, tt(c, "pay.badPhoto"), rows([btn(tt(c, "common.cancel"), { k: "menu" })]));
  const info = await callTelegram<TgFile>("getFile", { file_id: file.file_id });
  const token = botToken();
  if (!info.file_path || !token || (info.file_size ?? 0) > MAX_RECEIPT_BYTES) return await say(c, tt(c, "pay.badPhoto"));
  const res = await fetch(`https://api.telegram.org/file/bot${token}/${info.file_path}`);
  if (!res.ok) return await say(c, tt(c, "pay.badPhoto"));
  const bytes = await res.arrayBuffer();
  if (bytes.byteLength > MAX_RECEIPT_BYTES) return await say(c, tt(c, "pay.badPhoto"));
  // Telegram's file server doesn't send a reliable content type; derive it.
  const type = doc?.mime_type ?? IMAGE_EXT[info.file_path.split(".").pop()?.toLowerCase() ?? ""] ?? "image/jpeg";
  const storageId = await c.ctx.storage.store(new Blob([bytes], { type }));
  const saved = await c.ctx.runMutation(internal.telegram.botData.setReceiptPhoto, { telegramUserId: c.chatId, storageId });
  if (!saved.ok) return await say(c, saved.message ?? tt(c, "pay.badPhoto"));
  // A caption that looks like a transaction ID saves a step.
  const caption = m.caption?.trim();
  if (caption && /^[A-Za-z0-9\-_/.#]{4,64}$/.test(caption)) return await receiptRef(c, caption);
  await say(c, tt(c, "pay.sendRef"), rows([btn(tt(c, "common.cancel"), { k: "menu" })]));
}

/** The transaction ID typed after the receipt photo. */
async function receiptRef(c: Chat, text: string) {
  const payerName = [c.tg.first_name, c.tg.last_name].filter(Boolean).join(" ") || undefined;
  const res = await c.ctx.runMutation(internal.telegram.botData.submitReceipt, { telegramUserId: c.chatId, transactionRef: text.trim(), payerName });
  if (res.ok) return await say(c, tt(c, "pay.received", { reference: res.reference }), rows([supportButton(c)], [btn("☰", { k: "menu" })]));
  if (res.retry) return await say(c, `${res.message}\n\n${tt(c, "pay.sendRef")}`, rows([btn(tt(c, "common.cancel"), { k: "menu" })]));
  await say(c, res.message ?? tt(c, "pay.receiptClosed"), rows([supportButton(c)], [btn("☰", { k: "menu" })]));
}

async function discoverStep(c: Chat, direction: "next" | "prev" | "reset") {
  const res = await c.ctx.runMutation(internal.telegram.botData.step, { telegramUserId: c.chatId, direction });
  if (res.kind === "card") {
    if (direction === "reset" && res.samplesOnly) await say(c, tt(c, "discover.samplesOnly"), rows([btn(tt(c, "menu.membership"), { k: "membership" })]));
    await sendCard(c, res.card, { browsing: true, canPrev: res.index > 0 });
    await c.ctx.runMutation(internal.telegram.botData.noteViewed, { telegramUserId: c.chatId, profileId: res.card.profileId });
    return;
  }
  if (res.kind === "start") return await discoverStep(c, "next");
  const kb = rows([btn(tt(c, "discover.filters"), { k: "filters" }), btn(tt(c, "discover.resetFilters"), { k: "filterReset" })], [btn("☰", { k: "menu" })]);
  if (res.kind === "empty") return await say(c, res.samplesOnly ? tt(c, "discover.samplesOnly") : tt(c, "discover.empty"), kb);
  await say(c, res.samplesOnly ? tt(c, "discover.samplesOnly") : tt(c, "discover.end"), kb);
}

async function viewProfile(c: Chat, profileId: string) {
  const card = await c.ctx.runQuery(internal.telegram.botData.card, { telegramUserId: c.chatId, profileId });
  if (!card) return await say(c, tt(c, "profile.notAvailable"));
  await sendCard(c, card, { browsing: false, canPrev: false });
  await c.ctx.runMutation(internal.telegram.botData.noteViewed, { telegramUserId: c.chatId, profileId: card.profileId });
}

async function showFilters(c: Chat, editMessageId?: number) {
  const f = await c.ctx.runQuery(internal.telegram.botData.filterChoices, { telegramUserId: c.chatId });
  if (f.samplesOnly) return await say(c, tt(c, "discover.samplesOnly"), rows([btn(tt(c, "menu.membership"), { k: "membership" })]));
  const kb = filtersKeyboard(c.info.locale, f);
  if (editMessageId) {
    try {
      await callTelegram("editMessageReplyMarkup", { chat_id: c.chatId, message_id: editMessageId, reply_markup: kb });
      return;
    } catch {
      // message too old or unchanged; send a fresh one
    }
  }
  await say(c, `${tt(c, "discover.filters")}${f.advanced ? "" : `\n\n${tt(c, "discover.advancedLocked")}`}`, kb);
}

async function unlockFlow(c: Chat, profileId: Id<"profiles">, confirmed: boolean) {
  if (!confirmed) {
    const p = await c.ctx.runQuery(internal.telegram.botData.unlockPreview, { telegramUserId: c.chatId, profileId });
    const membershipKb = rows([btn(tt(c, "menu.membership"), { k: "membership" })]);
    switch (p.kind) {
      case "unavailable":
        return await say(c, tt(c, "profile.notAvailable"));
      case "contactUnavailable":
        return await say(c, tt(c, "unlock.contactUnavailable"));
      case "noSubscription":
        return await say(c, tt(c, "unlock.noSubscription"), membershipKb);
      case "tierRequired":
        return await say(c, tt(c, "unlock.tierRequired", { tier: p.tier }), membershipKb);
      case "noCredits":
        return await say(c, tt(c, "unlock.noCredits"), membershipKb);
      case "confirm":
        return await say(
          c,
          tt(c, "unlock.confirm", { name: p.name, remaining: p.remaining }),
          rows([btn(tt(c, "unlock.confirmButton"), { k: "unlockConfirm", profileId }), btn(tt(c, "common.cancel"), { k: "menu" })]),
        );
      case "free":
        break; // reopening is free: show it straight away
    }
  }
  const res = await c.ctx.runMutation(internal.telegram.botData.unlock, { telegramUserId: c.chatId, profileId });
  const footer = res.alreadyUnlocked ? tt(c, "unlock.already") : tt(c, "unlock.success", { remaining: res.remainingCredits });
  await say(c, `${contactText(c.info.locale, res.name, res.contact)}\n\n${footer}`, undefined, true);
}

async function membership(c: Chat) {
  const m = await c.ctx.runQuery(internal.telegram.botData.membership, { telegramUserId: c.chatId });
  const lines = [tt(c, "membership.title")];
  if (m.subscription) {
    lines.push(
      tt(c, "membership.active", { plan: m.subscription.planName, remaining: m.subscription.remaining, total: m.subscription.total, date: formatDate(c.info.locale, m.subscription.periodEnd) }),
      tt(c, "membership.opens", { access: m.subscription.access }),
    );
  } else lines.push(tt(c, "membership.none"));
  lines.push("", tt(c, "membership.choose"));
  for (const p of m.plans) {
    lines.push(tt(c, "membership.planLine", { plan: p.name, price: `${p.currency} ${p.price}${p.starsPrice ? ` / ${p.starsPrice} ⭐` : ""}`, credits: p.credits }));
  }
  lines.push("", tt(c, "membership.perUnlock"), tt(c, "membership.renewNote"));
  const keyboard = rows(...m.plans.map((p) => [btn(`💎 ${p.name}`, { k: "plan", planId: p._id })]), [btn("☰", { k: "menu" })]);
  await say(c, lines.join("\n"), keyboard);
}

async function unlocksList(c: Chat) {
  const list = await c.ctx.runQuery(internal.telegram.botData.unlocks, { telegramUserId: c.chatId });
  if (list.length === 0) return await say(c, tt(c, "unlocks.empty"), rows([btn(tt(c, "menu.discover"), { k: "discover", reset: true })]));
  const lines = [tt(c, "unlocks.title"), ""];
  const buttons = [];
  for (const u of list) {
    const status =
      u.locked === "unavailable" ? tt(c, "unlocks.unavailable") : u.locked === "tier" ? tt(c, "unlocks.lockedTier") : u.locked === "expired" ? tt(c, "unlocks.lockedExpired") : "";
    lines.push(`• ${u.name}${u.city ? ` — ${u.city}` : ""} · ${tt(c, "unlocks.unlockedOn", { date: formatDate(c.info.locale, u.unlockedAt) })}${status ? `\n  ${status}` : ""}`);
    if (!u.locked && u.hasContact) buttons.push([btn(`📞 ${u.name}`, { k: "showContact", profileId: u.profileId })]);
  }
  await say(c, lines.join("\n"), { inline_keyboard: [...buttons.slice(0, 10).map((r) => r.filter((b) => !!b)), ...rows([btn("☰", { k: "menu" })]).inline_keyboard] });
}

async function settingsView(c: Chat) {
  const lines = [tt(c, "settings.title")];
  if (c.info.linked) lines.push(tt(c, "settings.linkedAs", { email: c.info.linked.email }));
  const kb = rows(
    [btn(tt(c, "menu.language"), { k: "language" })],
    [c.info.linked ? btn(c.info.linked.notifications ? tt(c, "settings.notificationsOn") : tt(c, "settings.notificationsOff"), { k: "notifications" }) : null],
    [c.info.linked ? btn(tt(c, "link.unlinkButton"), { k: "unlink" }) : btn(tt(c, "menu.link"), { k: "link" })],
    [c.info.linked && c.info.settings.miniAppEnabled ? (() => { const b = webAppButton(c.info.locale, "/settings"); return b ? { ...b, text: tt(c, "settings.deleteAccount") } : null; })() : null],
    [btn("☰", { k: "menu" })],
  );
  await say(c, lines.join("\n"), kb);
}

async function aiStart(c: Chat) {
  if (!c.info.linked) return await handleError(c, new ConvexError({ code: "LINK_REQUIRED" }));
  if (!c.info.linked.adult) return await handleError(c, new ConvexError({ code: "ADULT_REQUIRED" }));
  await c.ctx.runMutation(internal.telegram.botData.setMode, { telegramUserId: c.chatId, mode: "ai" });
  await say(c, tt(c, "ai.intro"), rows([btn(tt(c, "ai.resetButton"), { k: "aiReset" }), btn("☰", { k: "menu" })]));
}

async function aiMessage(c: Chat, text: string) {
  if (!c.info.linked) return await handleError(c, new ConvexError({ code: "LINK_REQUIRED" }));
  await api(c, "sendChatAction", { chat_id: c.chatId, action: "typing" }).catch(() => null);
  const res = await c.ctx.runAction(internal.ai.assistant.respondInternal, { userId: c.info.linked.userId, channel: "telegram_bot", text });
  const cardButtons = res.cards.map((card) => [btn(`ℹ️ ${card.profile.displayName}, ${card.profile.age}`, { k: "view", profileId: card.profile._id })]);
  const reasons = res.cards.map((card) => `• ${card.profile.displayName}, ${card.profile.age} — ${card.reason}`).join("\n");
  const body = reasons ? `${res.reply}\n\n${t(res.locale, "ai.cardsTitle")}:\n${reasons}` : res.reply;
  await say(c, body, { inline_keyboard: [...cardButtons, ...rows([btn(t(res.locale, "ai.resetButton"), { k: "aiReset" }), btn("☰", { k: "menu" })]).inline_keyboard] });
}

async function reportPicker(c: Chat) {
  if (!c.info.linked) return await handleError(c, new ConvexError({ code: "LINK_REQUIRED" }));
  const targets = await c.ctx.runQuery(internal.telegram.botData.reportTargets, { telegramUserId: c.chatId });
  if (targets.length === 0) return await say(c, tt(c, "report.none"), rows([btn(tt(c, "menu.discover"), { k: "discover", reset: true })]));
  await say(c, tt(c, "report.choose"), { inline_keyboard: targets.map((x) => [btn(x.name, { k: "report", profileId: x.profileId })]) });
}

async function finishReport(c: Chat, note?: string) {
  const res = await c.ctx.runMutation(internal.telegram.botData.finishReport, { telegramUserId: c.chatId, note: note?.slice(0, 1000) });
  if (res.ok) return await showMenu(c, tt(c, "report.submitted"));
  if (res.code === "DUPLICATE_REPORT") return await showMenu(c, tt(c, "report.duplicate"));
  if (res.code === "RATE_LIMITED") return await showMenu(c, tt(c, "error.rateLimited"));
  await showMenu(c);
}

async function successfulPayment(c: Chat, m: TgMessage) {
  const sp = m.successful_payment!;
  const res = await c.ctx.runMutation(internal.telegramPayments.processSuccessfulPayment, {
    reference: sp.invoice_payload,
    telegramUserId: c.chatId,
    chargeId: sp.telegram_payment_charge_id,
    totalAmount: sp.total_amount,
    currency: sp.currency,
  });
  if (res.status === "activated") return await showMenu(c, tt(c, "membership.paymentSuccess", { plan: res.planName, credits: res.credits }));
  if (res.status === "refund") return await say(c, tt(c, "membership.paymentProblem", { reference: res.reference }));
}

// ---------- Routing ----------

async function onCommand(c: Chat, text: string) {
  const [head, ...rest] = text.trim().split(/\s+/);
  const cmd = head.slice(1).split("@")[0].toLowerCase();
  const payload = rest[0];
  if (cmd !== "ai" && c.info.mode !== "menu") await c.ctx.runMutation(internal.telegram.botData.setMode, { telegramUserId: c.chatId, mode: "menu" });
  switch (cmd) {
    case "start":
      return await start(c, payload);
    case "plans":
      return await plansMessage(c);
    case "samples":
      return await samplesView(c);
    case "how":
      return await howItWorks(c);
    case "discover":
      return await discoverStep(c, "reset");
    case "ai":
      return await aiStart(c);
    case "membership":
      return await membership(c);
    case "unlocks":
      return c.info.linked ? await unlocksList(c) : await handleError(c, new ConvexError({ code: "LINK_REQUIRED" }));
    case "report":
      return await reportPicker(c);
    case "settings":
      return await settingsView(c);
    case "language":
      return await say(c, tt(c, "language.prompt"), languageMenu());
    case "stop":
      return await showMenu(c, tt(c, "ai.stopped"));
    case "stopmeetings":
      return await stopMeetings(c);
    case "help":
      return await say(c, `${tt(c, "help.body")}${c.info.supportEmail ? `\n\n${tt(c, "help.support", { email: c.info.supportEmail })}` : ""}`, menuKeyboard(c));
    default:
      return await showMenu(c);
  }
}

async function onCallback(c: Chat, cq: TgCallbackQuery, data: Callback) {
  let toast: string | undefined;
  const pid = (x: string) => x as Id<"profiles">;
  switch (data.k) {
    case "menu":
      await c.ctx.runMutation(internal.telegram.botData.setMode, { telegramUserId: c.chatId, mode: "menu" });
      await showMenu(c);
      break;
    case "discover":
      await discoverStep(c, data.reset ? "reset" : "next");
      break;
    case "next":
      await discoverStep(c, "next");
      break;
    case "prev":
      await discoverStep(c, "prev");
      break;
    case "view":
      await viewProfile(c, data.profileId);
      break;
    case "fav": {
      const saved = await c.ctx.runMutation(internal.telegram.botData.toggleFav, { telegramUserId: c.chatId, profileId: pid(data.profileId) });
      toast = saved ? tt(c, "discover.saved") : tt(c, "discover.unsaved");
      break;
    }
    case "unlock":
      await unlockFlow(c, pid(data.profileId), false);
      break;
    case "unlockConfirm":
    case "showContact":
      await unlockFlow(c, pid(data.profileId), true);
      break;
    case "report": {
      if (!c.info.linked) throw new ConvexError({ code: "LINK_REQUIRED" });
      const name = await c.ctx.runQuery(internal.telegram.botData.profileName, { profileId: pid(data.profileId) });
      await say(c, tt(c, "report.reason", { name }), reasonKeyboard(c.info.locale, data.profileId));
      break;
    }
    case "reportReason":
      await c.ctx.runMutation(internal.telegram.botData.startReport, { telegramUserId: c.chatId, profileId: pid(data.profileId), reason: data.reason });
      await say(c, tt(c, "report.notePrompt"), rows([btn(tt(c, "common.skip"), { k: "reportSkip" })]));
      break;
    case "reportSkip":
      await finishReport(c);
      break;
    case "block": {
      const res = await c.ctx.runMutation(internal.telegram.botData.block, { telegramUserId: c.chatId, profileId: pid(data.profileId) });
      await say(c, res.blocked ? tt(c, "block.blocked", { name: res.name }) : tt(c, "block.unblocked", { name: res.name }));
      break;
    }
    case "filters":
      await showFilters(c);
      break;
    case "filterCity":
    case "filterAge":
    case "filterIntention":
    case "filterReset": {
      const f = await c.ctx.runQuery(internal.telegram.botData.filterChoices, { telegramUserId: c.chatId });
      const patch: { city?: string | null; ageBand?: string | null; intention?: string | null; reset?: boolean } = {};
      if (data.k === "filterCity") {
        const city = f.cities[data.index];
        patch.city = !city || f.current.city === city ? null : city;
      } else if (data.k === "filterAge") patch.ageBand = f.current.ageBand === data.band ? null : data.band;
      else if (data.k === "filterIntention") {
        const x = f.advanced ? f.intentions[data.index] : undefined;
        patch.intention = !x || f.current.intention === x ? null : x;
      } else patch.reset = true;
      await c.ctx.runMutation(internal.telegram.botData.setFilter, { telegramUserId: c.chatId, ...patch });
      toast = tt(c, "discover.filtersApplied");
      await showFilters(c, cq.message?.message_id);
      break;
    }
    case "ai":
      await aiStart(c);
      break;
    case "aiReset":
      if (c.info.linked) await c.ctx.runMutation(internal.ai.data.resetForUser, { userId: c.info.linked.userId, channel: "telegram_bot" });
      toast = tt(c, "ai.reset");
      await aiStart(c);
      break;
    case "membership":
      await membership(c);
      break;
    case "payStars":
      if (!c.info.linked) throw new ConvexError({ code: "LINK_REQUIRED" });
      await c.ctx.runAction(internal.telegramPayments.sendBotInvoice, { telegramUserId: c.chatId, planId: data.planId as Id<"plans"> });
      break;
    case "plan":
      await choosePlan(c, data.planId as Id<"plans">);
      break;
    case "payAcct":
      await payWithAccount(c, data.planId as Id<"plans">, data.accountIndex);
      break;
    case "receipt": {
      if (!c.info.linked) throw new ConvexError({ code: "LINK_REQUIRED" });
      const res = await c.ctx.runMutation(internal.telegram.botData.beginReceipt, { telegramUserId: c.chatId, reference: data.reference, accountIndex: data.accountIndex });
      if (!res.ok) await say(c, tt(c, "pay.receiptClosed"), rows([btn(tt(c, "menu.membership"), { k: "membership" })]));
      else await say(c, tt(c, "pay.sendPhoto"), rows([btn(tt(c, "common.cancel"), { k: "menu" })]));
      break;
    }
    case "unlocks":
      if (!c.info.linked) throw new ConvexError({ code: "LINK_REQUIRED" });
      await unlocksList(c);
      break;
    case "settings":
      await settingsView(c);
      break;
    case "language":
      await say(c, tt(c, "language.prompt"), languageMenu());
      break;
    case "setLocale":
      await c.ctx.runMutation(internal.telegram.botData.setLocale, { telegramUserId: c.chatId, locale: data.locale });
      c.info.locale = data.locale;
      // Re-send the bottom keyboard so its labels switch language too.
      await say(c, tt(c, "language.set"), replyMenu(c.info.locale));
      await showMenu(c);
      break;
    case "notifications": {
      const on = await c.ctx.runMutation(internal.telegram.botData.toggleNotifications, { telegramUserId: c.chatId });
      if (c.info.linked) c.info.linked.notifications = on;
      toast = on ? tt(c, "settings.notificationsOn") : tt(c, "settings.notificationsOff");
      await settingsView(c);
      break;
    }
    case "unlink":
      if (!c.info.linked) throw new ConvexError({ code: "LINK_REQUIRED" });
      await say(c, tt(c, "link.unlinkConfirm", { email: c.info.linked.email }), rows([btn(tt(c, "link.unlinkButton"), { k: "unlinkConfirm" }), btn(tt(c, "common.cancel"), { k: "menu" })]));
      break;
    case "unlinkConfirm":
      await c.ctx.runMutation(internal.telegram.botData.unlinkFromBot, { telegramUserId: c.chatId });
      c.info.linked = null;
      await showMenu(c, tt(c, "link.unlinked"));
      break;
    case "adult":
      await c.ctx.runMutation(internal.telegram.botData.confirmAdult, { telegramUserId: c.chatId });
      if (c.info.linked) c.info.linked.adult = true;
      await showMenu(c, tt(c, "adult.confirmed"));
      break;
    case "help":
      await say(c, `${tt(c, "help.body")}${c.info.supportEmail ? `\n\n${tt(c, "help.support", { email: c.info.supportEmail })}` : ""}`, menuKeyboard(c));
      break;
    case "link":
      await say(c, tt(c, "link.instructions"), linkKeyboard(c));
      break;
    case "plans":
    case "samples":
    case "how":
      await onReply(c, data.k);
      break;
  }
  return toast;
}

/** Loads the chat. If that fails, tells the user something went wrong (instead of staying silent) and returns null. */
async function begin(ctx: ActionCtx, tg: TgUser, kind: "command" | "callback" | "text" | "other"): Promise<Chat | null> {
  const chatId = String(tg.id);
  try {
    const info = await ctx.runMutation(internal.telegram.botData.begin, { telegramUserId: chatId, languageCode: tg.language_code, kind });
    return { ctx, tg, chatId, info };
  } catch (e) {
    console.error("Telegram begin failed", e instanceof Error ? e.message : "unknown");
    await callTelegram("sendMessage", { chat_id: chatId, text: t(localeFromLanguageCode(tg.language_code), "error.generic", { site: site() }) }).catch(() => null);
    return null;
  }
}

export async function route(ctx: ActionCtx, u: TgUpdate) {
  if (u.my_chat_member) {
    const m = u.my_chat_member;
    if (m.chat.type === "private") {
      const status = m.new_chat_member.status;
      if (status === "kicked" || status === "member") {
        await ctx.runMutation(internal.telegram.notify.markBlocked, { telegramUserId: String(m.from.id), blocked: status === "kicked" });
        // Profile owners' meeting-notification chats too.
        await ctx.runMutation(internal.telegram.meetingOwners.setBlocked, { chatId: String(m.chat.id), blocked: status === "kicked" });
      }
    }
    return;
  }

  if (u.message) {
    const m = u.message;
    if (m.chat.type !== "private" || !m.from || m.from.is_bot) return;
    const text = m.text ?? "";
    const c = await begin(ctx, m.from, m.successful_payment ? "other" : text.startsWith("/") ? "command" : "text");
    if (!c) return;
    try {
      if (m.successful_payment) return await successfulPayment(c, m); // never blocked by maintenance
      if (c.info.settings.maintenance) return await say(c, tt(c, "error.maintenance"));
      if (text.startsWith("/")) return await onCommand(c, text);
      // Bottom-keyboard taps come before every mode, so "💎 Plans" is never sent to the AI or read as a
      // transaction ID. Typed words ("plans") only count in the menu.
      const action = text ? replyAction(text, c.info.mode === "menu") : null;
      if (action) return await onReply(c, action);
      if (c.info.mode === "receipt_photo") {
        if (m.photo || m.document) return await receiptPhoto(c, m);
        return await say(c, tt(c, "pay.sendPhoto"), rows([btn(tt(c, "common.cancel"), { k: "menu" })]));
      }
      if (c.info.mode === "receipt_ref" && text) return await receiptRef(c, text);
      if (!text) return await showMenu(c);
      if (c.info.mode === "ai") return await aiMessage(c, text);
      if (c.info.mode === "report_note") return await finishReport(c, text);
      return await showMenu(c);
    } catch (e) {
      await handleError(c, e);
    }
    return;
  }

  if (u.callback_query) {
    const cq = u.callback_query;
    if (cq.from.is_bot || (cq.message && cq.message.chat.type !== "private")) return;
    const c = await begin(ctx, cq.from, "callback");
    if (!c) {
      await callTelegram("answerCallbackQuery", { callback_query_id: cq.id }).catch(() => null);
      return;
    }
    let toast: string | undefined;
    try {
      const data = decodeCallback(cq.data);
      if (c.info.settings.maintenance) toast = tt(c, "error.maintenance");
      else if (data) toast = await onCallback(c, cq, data);
    } catch (e) {
      await handleError(c, e);
    }
    await callTelegram("answerCallbackQuery", { callback_query_id: cq.id, ...(toast ? { text: toast.slice(0, 200) } : {}) }).catch(() => null);
  }
}

export const processUpdate = internalAction({
  args: { update: v.any() },
  handler: async (ctx, { update }) => {
    try {
      await route(ctx, update as TgUpdate);
    } catch (e) {
      // Never retry: a retried update could double-send messages. State changes are transactional.
      console.error("Telegram update failed", e instanceof Error ? e.message : "unknown");
    }
  },
});
