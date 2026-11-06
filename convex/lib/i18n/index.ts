import { am } from "./am";
import { en, type MessageKey } from "./en";

/**
 * Shared strings for the Telegram bot (Convex) and the Mini App (Next.js).
 * Pure module: no Convex server imports, so the frontend can import it too.
 */
export type Locale = "en" | "am";
export type { MessageKey };

const DICTS: Record<Locale, Record<MessageKey, string>> = { en, am };
export const LOCALES: readonly Locale[] = ["en", "am"];

export function isLocale(v: unknown): v is Locale {
  return v === "en" || v === "am";
}

/** Telegram's `language_code` (IETF tag) to one of our locales. */
export function localeFromLanguageCode(code: string | undefined | null): Locale {
  return code && code.toLowerCase().startsWith("am") ? "am" : "en";
}

export function t(locale: Locale, key: MessageKey, vars: Record<string, string | number> = {}): string {
  const template = DICTS[locale]?.[key] ?? en[key] ?? key;
  return template.replace(/\{(\w+)\}/g, (m, name: string) => (name in vars ? String(vars[name]) : m));
}

/** Placeholder names used by a template, for parity checks. */
export function placeholders(template: string): string[] {
  return [...template.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort();
}

export const dictionaries = DICTS;
