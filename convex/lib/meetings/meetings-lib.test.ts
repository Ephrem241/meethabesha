import { describe, expect, test } from "vitest";
import {
  DEFAULT_RULES,
  generateSlots,
  isOfferedSlot,
  overlapsWithBuffer,
  proposalProblem,
  validateRules,
  type AvailabilityRules,
} from "./availability";
import { assertTransition, canTransition, MEETING_STATUSES, TERMINAL_STATUSES } from "./status";
import {
  addDays,
  clockToMinutes,
  DAY,
  HOUR,
  isValidDateString,
  isValidTimeZone,
  localDateString,
  MINUTE,
  utcOffsetLabel,
  weekdayOf,
  zonedParts,
  zonedTimeToUtc,
  zoneLabel,
} from "./time";
import type { MeetingActorType, MeetingStatus } from "../validators";

const ACTORS: MeetingActorType[] = ["subscriber", "owner", "admin", "system"];

describe("meeting status machine", () => {
  const allowed: [MeetingStatus, MeetingStatus, MeetingActorType][] = [
    ["pending_owner_response", "accepted", "owner"],
    ["accepted", "confirmed", "system"],
    ["pending_owner_response", "declined", "owner"],
    ["pending_owner_response", "alternative_proposed", "owner"],
    ["alternative_proposed", "pending_subscriber_confirmation", "system"],
    ["pending_subscriber_confirmation", "confirmed", "subscriber"],
    ["pending_owner_response", "cancelled_by_subscriber", "subscriber"],
    ["pending_subscriber_confirmation", "cancelled_by_subscriber", "subscriber"],
    ["confirmed", "cancelled_by_subscriber", "subscriber"],
    ["pending_owner_response", "cancelled_by_admin", "admin"],
    ["pending_subscriber_confirmation", "cancelled_by_admin", "admin"],
    ["confirmed", "cancelled_by_admin", "admin"],
    ["pending_owner_response", "expired", "system"],
    ["pending_subscriber_confirmation", "expired", "system"],
    ["confirmed", "completed", "system"],
    ["confirmed", "completed", "admin"],
    ["confirmed", "no_show", "admin"],
    ["completed", "no_show", "admin"],
  ];

  test("exactly the documented transitions are allowed (full matrix)", () => {
    const key = (f: string, t: string, a: string) => `${f}>${t}@${a}`;
    const expected = new Set(allowed.map(([f, t, a]) => key(f, t, a)));
    for (const from of MEETING_STATUSES)
      for (const to of MEETING_STATUSES)
        for (const actor of ACTORS) expect(canTransition(from, to, actor), key(from, to, actor)).toBe(expected.has(key(from, to, actor)));
  });

  test("terminal statuses only allow the admin no-show correction", () => {
    for (const from of TERMINAL_STATUSES)
      for (const to of MEETING_STATUSES)
        for (const actor of ACTORS) {
          if (from === "completed" && to === "no_show" && actor === "admin") continue;
          expect(canTransition(from, to, actor)).toBe(false);
        }
  });

  test("owners cannot confirm their own proposal; a notification actor cannot confirm anything", () => {
    expect(canTransition("pending_subscriber_confirmation", "confirmed", "owner")).toBe(false);
    expect(canTransition("pending_owner_response", "confirmed", "owner")).toBe(false);
    expect(canTransition("pending_owner_response", "confirmed", "system")).toBe(false);
    expect(() => assertTransition("declined", "confirmed", "owner")).toThrow();
  });
});

describe("meeting time zones", () => {
  test("validates IANA zones", () => {
    for (const tz of ["Africa/Addis_Ababa", "America/New_York", "Europe/London", "UTC", "America/Argentina/Buenos_Aires"]) expect(isValidTimeZone(tz)).toBe(true);
    for (const tz of ["", "Mars/Olympus", "../etc/passwd", "Africa/Addis Ababa", 42, null]) expect(isValidTimeZone(tz)).toBe(false);
  });

  test("Addis Ababa is UTC+3 all year", () => {
    const ts = zonedTimeToUtc({ year: 2026, month: 11, day: 14, hour: 15, minute: 0 }, "Africa/Addis_Ababa");
    expect(ts).toBe(Date.UTC(2026, 10, 14, 12, 0));
    expect(utcOffsetLabel(ts!, "Africa/Addis_Ababa")).toBe("UTC+3");
    expect(zoneLabel(ts!, "Africa/Addis_Ababa")).toBe("Addis Ababa time (UTC+3)");
    expect(localDateString(Date.UTC(2026, 10, 14, 22, 30), "Africa/Addis_Ababa")).toBe("2026-11-15");
  });

  test("DST: spring-forward gap does not exist, fall-back overlap resolves to one instant", () => {
    const tz = "America/New_York";
    expect(zonedTimeToUtc({ year: 2026, month: 3, day: 8, hour: 2, minute: 30 }, tz)).toBeNull();
    expect(zonedTimeToUtc({ year: 2026, month: 3, day: 8, hour: 3, minute: 0 }, tz)).toBe(Date.UTC(2026, 2, 8, 7, 0));
    const ambiguous = zonedTimeToUtc({ year: 2026, month: 11, day: 1, hour: 1, minute: 30 }, tz)!;
    expect(zonedParts(ambiguous, tz)).toMatchObject({ hour: 1, minute: 30, day: 1 });
    expect(zonedTimeToUtc({ year: 2026, month: 7, day: 1, hour: 9, minute: 0 }, tz)).toBe(Date.UTC(2026, 6, 1, 13, 0));
    expect(zonedTimeToUtc({ year: 2026, month: 12, day: 1, hour: 9, minute: 0 }, tz)).toBe(Date.UTC(2026, 11, 1, 14, 0));
  });

  test("calendar helpers", () => {
    expect(isValidDateString("2026-02-29")).toBe(false);
    expect(isValidDateString("2028-02-29")).toBe(true);
    expect(addDays("2026-12-31", 1)).toBe("2027-01-01");
    expect(weekdayOf("2026-11-14")).toBe(6);
    expect(clockToMinutes("09:30")).toBe(570);
    expect(clockToMinutes("24:00")).toBe(1440);
    expect(clockToMinutes("24:30")).toBeNull();
  });
});

describe("availability and slots", () => {
  const now = Date.UTC(2026, 10, 12, 9, 0); // Thu 12 Nov 2026, 12:00 in Addis Ababa
  const rules: AvailabilityRules = {
    ...DEFAULT_RULES,
    timezone: "Africa/Addis_Ababa",
    // Saturdays 14:00–18:00 local, 60-minute slots with a 30-minute buffer: 14:00, 15:30, 17:00.
    weeklyAvailability: [{ weekday: 6, startMin: 14 * 60, endMin: 18 * 60 }],
  };
  const sat = (h: number, m = 0) => Date.UTC(2026, 10, 14, h - 3, m);

  test("generates slots in the profile's zone, within notice and advance limits", () => {
    const slots = generateSlots(rules, { from: now, to: now + 3 * DAY, now });
    expect(slots).toEqual([sat(14), sat(15, 30), sat(17)]);
    // Next Saturday is 9 days ahead: excluded when the booking window is a week.
    expect(generateSlots({ ...rules, maxAdvanceDays: 7 }, { from: now, to: now + 30 * DAY, now })).toEqual([sat(14), sat(15, 30), sat(17)]);
    // 51 hours of notice: the earliest start is Saturday 15:00 local.
    expect(generateSlots({ ...rules, minNoticeHours: 51 }, { from: now, to: now + 3 * DAY, now })).toEqual([sat(15, 30), sat(17)]);
  });

  test("blocked dates and held meetings (with buffer) remove slots", () => {
    expect(generateSlots({ ...rules, blockedDates: ["2026-11-14"] }, { from: now, to: now + 3 * DAY, now })).toEqual([]);
    const held = [{ start: sat(15, 0), end: sat(16, 0) }];
    // 14:00–15:00 ends within 30 minutes of 15:00 and 15:30 overlaps; 17:00 is clear.
    expect(generateSlots(rules, { from: now, to: now + 3 * DAY, now, held })).toEqual([sat(17)]);
    const later = [{ start: sat(17, 30), end: sat(18, 30) }];
    expect(generateSlots(rules, { from: now, to: now + 3 * DAY, now, held: later })).toEqual([sat(14), sat(15, 30)]);
  });

  test("only exact offered slots are bookable", () => {
    expect(isOfferedSlot(rules, sat(14), now)).toBe(true);
    expect(isOfferedSlot(rules, sat(14, 15), now)).toBe(false);
    expect(isOfferedSlot(rules, sat(14) - 7 * DAY, now)).toBe(false); // in the past
  });

  test("DST zone: slots skip a nonexistent local time and keep local wall-clock times", () => {
    const ny: AvailabilityRules = { ...rules, timezone: "America/New_York", minNoticeHours: 2, maxAdvanceDays: 30, weeklyAvailability: [{ weekday: 0, startMin: 120, endMin: 240 }], bufferDuration: 0 };
    const before = Date.UTC(2026, 2, 6, 12, 0);
    const slots = generateSlots(ny, { from: before, to: before + 3 * DAY, now: before });
    // Sunday 8 March 2026: 02:00 local doesn't exist; 03:00 EDT = 07:00Z.
    expect(slots).toEqual([Date.UTC(2026, 2, 8, 7, 0)]);
  });

  test("rule validation", () => {
    expect(validateRules(rules)).toBeNull();
    expect(validateRules({ ...rules, timezone: "Nowhere/Land" })).toMatch(/time zone/);
    expect(validateRules({ ...rules, slotDuration: 50 })).toMatch(/Meeting length/);
    expect(validateRules({ ...rules, weeklyAvailability: [{ weekday: 6, startMin: 600, endMin: 630 }] })).toMatch(/at least one meeting/);
    expect(validateRules({ ...rules, weeklyAvailability: [{ weekday: 1, startMin: 600, endMin: 720 }, { weekday: 1, startMin: 690, endMin: 810 }] })).toMatch(/overlap/);
    expect(validateRules({ ...rules, weeklyAvailability: [{ weekday: 7, startMin: 600, endMin: 720 }] })).toMatch(/day of the week/);
    expect(validateRules({ ...rules, weeklyAvailability: [{ weekday: 1, startMin: 610, endMin: 720 }] })).toMatch(/quarter hour/);
    expect(validateRules({ ...rules, blockedDates: ["2026-13-01"] })).toMatch(/valid dates/);
    expect(validateRules({ ...rules, allowedTypes: [] })).toMatch(/meeting type/);
    expect(validateRules({ ...rules, minNoticeHours: 1 })).toMatch(/notice/);
  });

  test("owner proposals: future, on the quarter hour, inside the booking window", () => {
    expect(proposalProblem(rules, now + 3 * HOUR, now)).toBeNull();
    expect(proposalProblem(rules, now + HOUR, now)).toMatch(/2 hours/);
    expect(proposalProblem(rules, now - DAY, now)).toMatch(/2 hours/);
    expect(proposalProblem(rules, now + 3 * HOUR + 7 * MINUTE, now)).toMatch(/quarter hour/);
    expect(proposalProblem(rules, now + 31 * DAY, now)).toMatch(/30 days/);
  });

  test("buffer overlap", () => {
    const a = { start: 0, end: 60 * MINUTE };
    expect(overlapsWithBuffer(a, { start: 60 * MINUTE, end: 120 * MINUTE }, 0)).toBe(false);
    expect(overlapsWithBuffer(a, { start: 60 * MINUTE, end: 120 * MINUTE }, MINUTE)).toBe(true);
  });
});
