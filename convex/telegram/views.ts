import { LOCALES, t, type Locale } from "../lib/i18n";
import { REPORT_REASONS } from "../lib/reportReasons";
import { encodeCallback as cb, AGE_BANDS } from "../lib/telegram/callbacks";
import { isPublicHttps, miniAppUrl, siteUrl } from "../lib/telegram/api";
import type { InlineButton, InlineKeyboard, ReplyKeyboard } from "../lib/telegram/types";
import type { BotCard } from "./botData";

/**
 * Pure rendering for bot messages: plain text (no parse_mode, so profile text
 * can never inject formatting) and inline keyboards.
 */

export const site = () => process.env.SITE_NAME ?? "Meethabesha";

const btn = (text: string, data: Parameters<typeof cb>[0]): InlineButton => ({ text, callback_data: cb(data) });

export function webAppButton(locale: Locale, path = ""): InlineButton | null {
  const url = miniAppUrl(path);
  return isPublicHttps(url) ? { text: t(locale, "menu.openApp"), web_app: { url } } : null;
}

export function websiteButton(text: string, path: string): InlineButton | null {
  const url = `${siteUrl()}${path}`;
  return isPublicHttps(url) ? { text, url } : null;
}

const rows = (...r: (InlineButton | null)[][]): InlineKeyboard => ({
  inline_keyboard: r.map((row) => row.filter((b): b is InlineButton => !!b)).filter((row) => row.length > 0),
});

/** The bottom keyboard: big buttons that stay in place of the phone keyboard. */
export function replyMenu(locale: Locale): ReplyKeyboard {
  return {
    keyboard: [
      [{ text: t(locale, "kb.plans") }, { text: t(locale, "kb.samples") }],
      [{ text: t(locale, "kb.how") }, { text: t(locale, "kb.menu") }],
    ],
    resize_keyboard: true,
    is_persistent: true,
    input_field_placeholder: t(locale, "kb.placeholder"),
  };
}

export type ReplyAction = "plans" | "samples" | "how" | "menu";
const REPLY_KEYS = { plans: "kb.plans", samples: "kb.samples", how: "kb.how", menu: "kb.menu" } as const;
/** Drops the leading emoji and spacing ("💎 Plans" → "plans"). Keeps Latin and Ethiopic letters. */
const bare = (s: string) => s.trim().replace(/^[^A-Za-zሀ-፿]+/, "").toLowerCase();

/**
 * Which bottom-keyboard button a text message is. Matches the labels in every
 * language, so a keyboard sent before a language change keeps working.
 * `loose` also accepts the typed word without its emoji ("plans").
 */
export function replyAction(text: string, loose = false): ReplyAction | null {
  const exact = text.trim();
  for (const [action, key] of Object.entries(REPLY_KEYS) as [ReplyAction, (typeof REPLY_KEYS)[ReplyAction]][]) {
    for (const locale of LOCALES) {
      const label = t(locale, key);
      if (exact === label || (loose && bare(exact) === bare(label))) return action;
    }
  }
  if (loose && bare(exact) === "samples") return "samples";
  return null;
}

export function mainMenu(locale: Locale, opts: { linked: boolean; miniApp: boolean }): InlineKeyboard {
  return rows(
    [btn(t(locale, "kb.samples"), { k: "samples" }), btn(t(locale, "kb.how"), { k: "how" })],
    [btn(t(locale, "menu.discover"), { k: "discover", reset: true }), btn(t(locale, "menu.ai"), { k: "ai" })],
    [btn(t(locale, "menu.membership"), { k: "membership" }), btn(t(locale, "menu.unlocks"), { k: "unlocks" })],
    [opts.miniApp ? webAppButton(locale) : null],
    [opts.linked ? null : btn(t(locale, "menu.link"), { k: "link" })],
    [btn(t(locale, "menu.settings"), { k: "settings" }), btn(t(locale, "menu.help"), { k: "help" })],
  );
}

export function languageMenu(): InlineKeyboard {
  return rows([btn("English", { k: "setLocale", locale: "en" }), btn("አማርኛ", { k: "setLocale", locale: "am" })]);
}

export function cardCaption(locale: Locale, c: BotCard) {
  const lines = [
    `${c.name}, ${c.age}${c.verified ? " ✅" : ""}`,
    t(locale, "profile.city", { city: c.area ? `${c.city} · ${c.area}` : c.city }),
    `💎 ${t(locale, "profile.category", { tier: c.category })}`,
  ];
  if (c.intentions.length) lines.push(t(locale, "profile.lookingFor", { value: c.intentions.slice(0, 3).join(", ") }));
  if (c.interests.length) lines.push(t(locale, "profile.interests", { value: c.interests.slice(0, 6).join(", ") }));
  if (c.languages.length) lines.push(t(locale, "profile.languages", { value: c.languages.slice(0, 4).join(", ") }));
  if (c.bio) lines.push("", c.bio.length > 400 ? `${c.bio.slice(0, 397)}…` : c.bio);
  if (c.unlocked) lines.push("", "🔓 " + t(locale, "unlock.already").split(".")[0] + ".");
  return lines.join("\n").slice(0, 1024);
}

export function cardKeyboard(locale: Locale, c: BotCard, opts: { browsing: boolean; canPrev: boolean; linked: boolean }): InlineKeyboard {
  const id = c.profileId;
  return rows(
    opts.browsing ? [opts.canPrev ? btn(t(locale, "discover.prev"), { k: "prev" }) : null, btn(t(locale, "discover.next"), { k: "next" })] : [],
    [
      opts.linked ? btn(c.isFavorite ? "💔" : t(locale, "discover.save"), { k: "fav", profileId: id }) : null,
      btn(c.unlocked ? t(locale, "unlock.showButton") : t(locale, "discover.unlock"), { k: "unlock", profileId: id }),
    ],
    opts.linked ? [btn(t(locale, "report.button"), { k: "report", profileId: id }), btn(t(locale, "block.button"), { k: "block", profileId: id })] : [],
    opts.browsing ? [btn(t(locale, "discover.filters"), { k: "filters" }), btn("☰", { k: "menu" })] : [],
  );
}

export function filtersKeyboard(
  locale: Locale,
  f: { cities: string[]; intentions: string[]; advanced: boolean; current: { city: string | null; ageBand: string | null; intention: string | null } },
): InlineKeyboard {
  const mark = (on: boolean, label: string) => (on ? `• ${label}` : label);
  const cityButtons = f.cities.map((c, i) => btn(mark(f.current.city === c, c), { k: "filterCity", index: i }));
  const cityRows: InlineButton[][] = [];
  for (let i = 0; i < cityButtons.length; i += 3) cityRows.push(cityButtons.slice(i, i + 3));
  const ageRow = AGE_BANDS.map((b) => btn(mark(f.current.ageBand === b, b.replace("-99", "+")), { k: "filterAge", band: b }));
  const intentionRows: InlineButton[][] = f.advanced
    ? f.intentions.map((x, i) => [btn(mark(f.current.intention === x, x), { k: "filterIntention", index: i })])
    : [];
  return {
    inline_keyboard: [
      ...cityRows,
      ageRow,
      ...intentionRows,
      [btn(t(locale, "discover.resetFilters"), { k: "filterReset" }), btn(t(locale, "discover.next"), { k: "discover", reset: true })],
    ],
  };
}

export function reasonKeyboard(locale: Locale, profileId: string): InlineKeyboard {
  return {
    inline_keyboard: REPORT_REASONS.map((r) => [btn(t(locale, `report.reason.${r}` as const), { k: "reportReason", profileId, reason: r })]),
  };
}

export function contactText(locale: Locale, name: string, c: { phone: string | null; whatsapp: string | null; alternativeContact: string | null }) {
  const lines = [t(locale, "contact.title", { name })];
  if (c.phone) lines.push(t(locale, "contact.phone", { value: c.phone }));
  if (c.whatsapp) lines.push(t(locale, "contact.whatsapp", { value: c.whatsapp }));
  if (c.alternativeContact) lines.push(t(locale, "contact.other", { value: c.alternativeContact }));
  lines.push("", t(locale, "unlock.respect"));
  return lines.join("\n");
}

export function formatDate(locale: Locale, ts: number) {
  return new Date(ts).toLocaleDateString(locale === "am" ? "am-ET" : "en-GB", { day: "numeric", month: "short", year: "numeric" });
}

export { btn, rows };
