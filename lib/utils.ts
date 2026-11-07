import { clsx, type ClassValue } from "clsx";
import { twMerge } from "tailwind-merge";

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}

export function formatMoney(amount: number, currency: string) {
  const n = new Intl.NumberFormat("en-US", { minimumFractionDigits: amount % 1 ? 2 : 0, maximumFractionDigits: 2 }).format(amount);
  // Telegram Stars (XTR) are shown as a star count.
  return currency === "XTR" ? `${n} ⭐` : `${currency} ${n}`;
}

export function formatDate(ts: number | null | undefined, opts: Intl.DateTimeFormatOptions = { dateStyle: "medium" }) {
  if (!ts) return "—";
  return new Intl.DateTimeFormat("en-GB", opts).format(new Date(ts));
}

export function formatDateTime(ts: number | null | undefined) {
  return formatDate(ts, { dateStyle: "medium", timeStyle: "short" });
}

export function intervalLabel(i: string) {
  return { week: "week", month: "month", quarter: "3 months", year: "year" }[i] ?? i;
}

export function initials(name: string) {
  return name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((s) => s[0]!.toUpperCase())
    .join("");
}

export function humanize(s: string) {
  return s.replace(/[_.]/g, " ").replace(/^\w/, (c) => c.toUpperCase());
}
