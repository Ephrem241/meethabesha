import type { MeetingType } from "../validators";
import {
  addDays,
  DAY,
  HOUR,
  isValidDateString,
  isValidTimeZone,
  localDateString,
  MINUTE,
  parseDateString,
  weekdayOf,
  zonedTimeToUtc,
} from "./time";

/**
 * Booking rules for one profile and the slots they produce. Pure; shared by
 * the backend (which is the only authority on what may be booked) and the UI.
 */

export type WeeklyWindow = { weekday: number; startMin: number; endMin: number };

export type AvailabilityRules = {
  timezone: string;
  weeklyAvailability: WeeklyWindow[];
  blockedDates: string[];
  slotDuration: number;
  bufferDuration: number;
  minNoticeHours: number;
  maxAdvanceDays: number;
  allowedTypes: MeetingType[];
};

export type Interval = { start: number; end: number };

export const MEETING_TYPES = ["public_place", "video", "other"] as const satisfies readonly MeetingType[];
export const SLOT_DURATIONS = [30, 45, 60, 90, 120] as const;
/** Longest slot; bounds the range read when looking for overlapping bookings. */
export const MAX_SLOT_MINUTES = 120;
export const MAX_BUFFER_MINUTES = 120;
export const MIN_NOTICE_HOURS = { min: 2, max: 168 };
export const MAX_ADVANCE_DAYS = { min: 1, max: 90 };
export const MAX_WINDOWS = 28;
export const MAX_BLOCKED_DATES = 366;
/** Owner-proposed times must be on a quarter hour and at least this far ahead. */
export const PROPOSAL_STEP_MINUTES = 15;
export const PROPOSAL_MIN_LEAD_MS = 2 * HOUR;

export const DEFAULT_RULES: Omit<AvailabilityRules, "timezone"> = {
  weeklyAvailability: [],
  blockedDates: [],
  slotDuration: 60,
  bufferDuration: 30,
  minNoticeHours: 24,
  maxAdvanceDays: 30,
  allowedTypes: ["public_place", "video"],
};

const isInt = (n: unknown): n is number => typeof n === "number" && Number.isInteger(n);

/** Sorted, de-duplicated copy of the rules (does not validate). */
export function normalizeRules(r: AvailabilityRules): AvailabilityRules {
  const windows = [...r.weeklyAvailability].sort((a, b) => a.weekday - b.weekday || a.startMin - b.startMin);
  return {
    ...r,
    timezone: r.timezone.trim(),
    weeklyAvailability: windows,
    blockedDates: [...new Set(r.blockedDates)].sort(),
    allowedTypes: MEETING_TYPES.filter((t) => r.allowedTypes.includes(t)),
  };
}

/** An error message for invalid rules, or null. */
export function validateRules(r: AvailabilityRules): string | null {
  if (!isValidTimeZone(r.timezone)) return "Choose a valid time zone (for example Africa/Addis_Ababa).";
  if (!(SLOT_DURATIONS as readonly number[]).includes(r.slotDuration)) return `Meeting length must be one of ${SLOT_DURATIONS.join(", ")} minutes.`;
  if (!isInt(r.bufferDuration) || r.bufferDuration < 0 || r.bufferDuration > MAX_BUFFER_MINUTES || r.bufferDuration % 5 !== 0)
    return `Buffer must be 0–${MAX_BUFFER_MINUTES} minutes, in steps of 5.`;
  if (!isInt(r.minNoticeHours) || r.minNoticeHours < MIN_NOTICE_HOURS.min || r.minNoticeHours > MIN_NOTICE_HOURS.max)
    return `Minimum notice must be ${MIN_NOTICE_HOURS.min}–${MIN_NOTICE_HOURS.max} hours.`;
  if (!isInt(r.maxAdvanceDays) || r.maxAdvanceDays < MAX_ADVANCE_DAYS.min || r.maxAdvanceDays > MAX_ADVANCE_DAYS.max)
    return `Booking window must be ${MAX_ADVANCE_DAYS.min}–${MAX_ADVANCE_DAYS.max} days.`;
  if (r.allowedTypes.length === 0) return "Allow at least one meeting type.";
  if (r.weeklyAvailability.length > MAX_WINDOWS) return `At most ${MAX_WINDOWS} weekly time windows.`;
  for (const w of r.weeklyAvailability) {
    if (!isInt(w.weekday) || w.weekday < 0 || w.weekday > 6) return "Each time window needs a valid day of the week.";
    if (!isInt(w.startMin) || !isInt(w.endMin) || w.startMin < 0 || w.endMin > 24 * 60 || w.startMin % 15 || w.endMin % 15)
      return "Time windows must start and end on a quarter hour.";
    if (w.endMin - w.startMin < r.slotDuration) return "Each time window must be at least one meeting long.";
  }
  const sorted = [...r.weeklyAvailability].sort((a, b) => a.weekday - b.weekday || a.startMin - b.startMin);
  for (let i = 1; i < sorted.length; i++) {
    if (sorted[i].weekday === sorted[i - 1].weekday && sorted[i].startMin < sorted[i - 1].endMin) return "Time windows on the same day must not overlap.";
  }
  if (r.blockedDates.length > MAX_BLOCKED_DATES) return `At most ${MAX_BLOCKED_DATES} blocked dates.`;
  if (!r.blockedDates.every(isValidDateString)) return "Blocked dates must be valid dates.";
  return null;
}

/** Whether two intervals overlap once `bufferMs` of free time is required between them. */
export function overlapsWithBuffer(a: Interval, b: Interval, bufferMs: number) {
  return a.start < b.end + bufferMs && b.start < a.end + bufferMs;
}

/** Earliest and latest bookable start for these rules at `now`. */
export function bookingWindow(r: Pick<AvailabilityRules, "minNoticeHours" | "maxAdvanceDays">, now: number) {
  return { earliest: now + r.minNoticeHours * HOUR, latest: now + r.maxAdvanceDays * DAY };
}

/**
 * Slot start instants offered between `from` (inclusive) and `to` (exclusive):
 * inside a weekly window, not on a blocked local date, within the notice and
 * advance limits, and clear (with the buffer) of every held interval.
 */
export function generateSlots(r: AvailabilityRules, opts: { from: number; to: number; now: number; held?: Interval[] }): number[] {
  const { earliest, latest } = bookingWindow(r, opts.now);
  const start = Math.max(opts.from, earliest);
  const end = Math.min(opts.to, latest + 1);
  if (start >= end || r.weeklyAvailability.length === 0) return [];
  const blocked = new Set(r.blockedDates);
  const held = opts.held ?? [];
  const slotMs = r.slotDuration * MINUTE;
  const bufferMs = r.bufferDuration * MINUTE;
  const out = new Set<number>();
  // One day of margin each side: local dates can straddle the UTC range.
  const stop = addDays(localDateString(end, r.timezone), 1);
  for (let date = addDays(localDateString(start, r.timezone), -1); date <= stop; date = addDays(date, 1)) {
    if (blocked.has(date)) continue;
    const weekday = weekdayOf(date);
    const { year, month, day } = parseDateString(date);
    for (const w of r.weeklyAvailability) {
      if (w.weekday !== weekday) continue;
      for (let m = w.startMin; m + r.slotDuration <= w.endMin; m += r.slotDuration + r.bufferDuration) {
        const ts = zonedTimeToUtc({ year, month, day, hour: Math.floor(m / 60), minute: m % 60 }, r.timezone);
        if (ts === null || ts < start || ts >= end) continue;
        const slot = { start: ts, end: ts + slotMs };
        if (held.some((h) => overlapsWithBuffer(slot, h, bufferMs))) continue;
        out.add(ts);
      }
    }
  }
  return [...out].sort((a, b) => a - b);
}

/** Whether `start` is a slot the rules offer at `now` (ignoring other bookings). */
export function isOfferedSlot(r: AvailabilityRules, start: number, now: number) {
  return generateSlots(r, { from: start, to: start + 1, now }).includes(start);
}

/** Problems with an owner-proposed start, or null. Proposals need not fall inside the weekly windows. */
export function proposalProblem(r: Pick<AvailabilityRules, "maxAdvanceDays">, start: number, now: number): string | null {
  if (!Number.isFinite(start) || start % (PROPOSAL_STEP_MINUTES * MINUTE) !== 0) return "Choose a time on the quarter hour.";
  if (start < now + PROPOSAL_MIN_LEAD_MS) return "Choose a time at least 2 hours from now.";
  if (start > now + r.maxAdvanceDays * DAY) return `Choose a time within the next ${r.maxAdvanceDays} days.`;
  return null;
}
