/**
 * Time zone helpers for meetings, using only `Intl` (no date library). Pure;
 * shared by the backend and the UI.
 *
 * Every instant is stored as UTC milliseconds. Availability, blocked dates and
 * owner proposals are expressed in the profile's IANA time zone and converted
 * here. DST is handled: a local time that does not exist (spring-forward gap)
 * converts to null, and an ambiguous one (fall-back overlap) to one fixed instant.
 */

export const DEFAULT_TIMEZONE = "Africa/Addis_Ababa";
export const MINUTE = 60_000;
export const HOUR = 60 * MINUTE;
export const DAY = 24 * HOUR;

export type LocalParts = { year: number; month: number; day: number; hour: number; minute: number };

const TZ_SHAPE = /^[A-Za-z][A-Za-z0-9_+\-]*(\/[A-Za-z0-9_+\-]+){0,2}$/;
const formatters = new Map<string, Intl.DateTimeFormat>();

function partsFormatter(timeZone: string) {
  let f = formatters.get(timeZone);
  if (!f) {
    f = new Intl.DateTimeFormat("en-US", {
      timeZone,
      hourCycle: "h23",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
    });
    formatters.set(timeZone, f);
  }
  return f;
}

/** A real IANA zone name the runtime knows (e.g. "Africa/Addis_Ababa"). */
export function isValidTimeZone(tz: unknown): tz is string {
  if (typeof tz !== "string" || tz.length > 64 || !TZ_SHAPE.test(tz)) return false;
  try {
    partsFormatter(tz);
    return true;
  } catch {
    return false;
  }
}

/** Wall-clock parts of an instant in a zone. */
export function zonedParts(ts: number, timeZone: string): LocalParts & { second: number } {
  const out: Record<string, number> = {};
  for (const p of partsFormatter(timeZone).formatToParts(new Date(ts))) {
    if (p.type !== "literal") out[p.type] = Number(p.value);
  }
  return { year: out.year, month: out.month, day: out.day, hour: out.hour === 24 ? 0 : out.hour, minute: out.minute, second: out.second };
}

/** The zone's UTC offset at an instant, in ms (positive east of UTC). */
export function tzOffsetMs(ts: number, timeZone: string) {
  const p = zonedParts(ts, timeZone);
  const asUtc = Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second);
  return asUtc - (ts - (((ts % 1000) + 1000) % 1000));
}

/** The UTC instant of a local wall-clock time, or null if it doesn't exist (DST gap). */
export function zonedTimeToUtc(local: LocalParts, timeZone: string): number | null {
  const naive = Date.UTC(local.year, local.month - 1, local.day, local.hour, local.minute);
  let guess = naive - tzOffsetMs(naive, timeZone);
  const second = naive - tzOffsetMs(guess, timeZone);
  if (second !== guess) guess = second;
  const p = zonedParts(guess, timeZone);
  if (p.year !== local.year || p.month !== local.month || p.day !== local.day || p.hour !== local.hour || p.minute !== local.minute) {
    return null;
  }
  return guess;
}

// ---------- Local calendar dates (YYYY-MM-DD) ----------

const DATE_RE = /^(\d{4})-(\d{2})-(\d{2})$/;

export function isValidDateString(s: unknown): s is string {
  if (typeof s !== "string") return false;
  const m = DATE_RE.exec(s);
  if (!m) return false;
  const d = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])));
  return d.getUTCFullYear() === Number(m[1]) && d.getUTCMonth() === Number(m[2]) - 1 && d.getUTCDate() === Number(m[3]);
}

export function parseDateString(s: string) {
  const m = DATE_RE.exec(s)!;
  return { year: Number(m[1]), month: Number(m[2]), day: Number(m[3]) };
}

const pad = (n: number, w = 2) => String(n).padStart(w, "0");

export function toDateString(y: number, m: number, d: number) {
  return `${pad(y, 4)}-${pad(m)}-${pad(d)}`;
}

/** The local calendar date of an instant in a zone. */
export function localDateString(ts: number, timeZone: string) {
  const p = zonedParts(ts, timeZone);
  return toDateString(p.year, p.month, p.day);
}

export function addDays(date: string, days: number) {
  const { year, month, day } = parseDateString(date);
  const d = new Date(Date.UTC(year, month - 1, day + days));
  return toDateString(d.getUTCFullYear(), d.getUTCMonth() + 1, d.getUTCDate());
}

/** 0 = Sunday … 6 = Saturday. */
export function weekdayOf(date: string) {
  const { year, month, day } = parseDateString(date);
  return new Date(Date.UTC(year, month - 1, day)).getUTCDay();
}

/** "HH:MM" for minutes from midnight. */
export function minutesToClock(min: number) {
  return `${pad(Math.floor(min / 60))}:${pad(min % 60)}`;
}

/** Minutes from midnight for "HH:MM" (00:00–24:00), or null. */
export function clockToMinutes(s: string): number | null {
  const m = /^(\d{2}):(\d{2})$/.exec(s);
  if (!m) return null;
  const h = Number(m[1]);
  const min = Number(m[2]);
  if (min > 59 || h > 24 || (h === 24 && min !== 0)) return null;
  return h * 60 + min;
}

// ---------- Display ----------

/** "Addis Ababa" for "Africa/Addis_Ababa". */
export function zoneCity(timeZone: string) {
  const last = timeZone.split("/").pop() ?? timeZone;
  return last.replace(/_/g, " ");
}

/** "UTC+3", "UTC−4", "UTC+5:30". */
export function utcOffsetLabel(ts: number, timeZone: string) {
  const off = Math.round(tzOffsetMs(ts, timeZone) / MINUTE);
  const sign = off < 0 ? "−" : "+";
  const abs = Math.abs(off);
  const h = Math.floor(abs / 60);
  const m = abs % 60;
  return `UTC${sign}${h}${m ? `:${pad(m)}` : ""}`;
}

/** "Addis Ababa time (UTC+3)". */
export function zoneLabel(ts: number, timeZone: string) {
  return `${zoneCity(timeZone)} time (${utcOffsetLabel(ts, timeZone)})`;
}

const displayFormatters = new Map<string, Intl.DateTimeFormat>();

function displayFormatter(timeZone: string, locale: string, kind: "full" | "date" | "time") {
  const key = `${timeZone}|${locale}|${kind}`;
  let f = displayFormatters.get(key);
  if (!f) {
    const opts: Intl.DateTimeFormatOptions =
      kind === "date"
        ? { weekday: "long", day: "numeric", month: "long", year: "numeric" }
        : kind === "time"
          ? { hour: "2-digit", minute: "2-digit", hourCycle: "h23" }
          : { weekday: "short", day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit", hourCycle: "h23" };
    try {
      f = new Intl.DateTimeFormat(locale, { ...opts, timeZone });
    } catch {
      f = new Intl.DateTimeFormat("en-GB", { ...opts, timeZone });
    }
    displayFormatters.set(key, f);
  }
  return f;
}

/** "Sat, 14 Nov 2026, 15:00" in the given zone. */
export function formatMeetingTime(ts: number, timeZone: string, locale = "en-GB") {
  return displayFormatter(timeZone, locale, "full").format(new Date(ts));
}

export function formatMeetingDate(ts: number, timeZone: string, locale = "en-GB") {
  return displayFormatter(timeZone, locale, "date").format(new Date(ts));
}

export function formatClock(ts: number, timeZone: string, locale = "en-GB") {
  return displayFormatter(timeZone, locale, "time").format(new Date(ts));
}
