"use client";

import { ChevronLeft, ChevronRight } from "lucide-react";
import { useEffect, useMemo, useRef, useState, type KeyboardEvent } from "react";
import { addDays, parseDateString, toDateString, weekdayOf } from "@/convex/lib/meetings/time";
import { cn } from "@/lib/utils";

const WEEKDAYS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
const WEEKDAYS_LONG = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"];

const monthLabel = (y: number, m: number) => new Intl.DateTimeFormat("en-GB", { month: "long", year: "numeric", timeZone: "UTC" }).format(Date.UTC(y, m - 1, 1));
const dayLabel = (date: string) => {
  const { year, month, day } = parseDateString(date);
  return new Intl.DateTimeFormat("en-GB", { weekday: "long", day: "numeric", month: "long", year: "numeric", timeZone: "UTC" }).format(Date.UTC(year, month - 1, day));
};
const firstOfMonth = (date: string) => date.slice(0, 8) + "01";
const addMonths = (first: string, n: number) => {
  const { year, month } = parseDateString(first);
  const d = new Date(Date.UTC(year, month - 1 + n, 1));
  return toDateString(d.getUTCFullYear(), d.getUTCMonth() + 1, 1);
};
/** Same day n months later, clamped to the month's length (31 Jan + 1 month = 28/29 Feb). */
const shiftMonth = (date: string, n: number) => {
  const { day } = parseDateString(date);
  const { year, month } = parseDateString(addMonths(firstOfMonth(date), n));
  const last = new Date(Date.UTC(year, month, 0)).getUTCDate();
  return toDateString(year, month, Math.min(day, last));
};
/** Monday-first column index (0 = Monday). */
const col = (date: string) => (weekdayOf(date) + 6) % 7;

/**
 * Accessible month calendar (ARIA grid). Days are local dates in the profile's
 * time zone; only days with offered slots can be chosen. Keyboard: arrows move
 * by day/week, Home/End to the start/end of the week, PageUp/PageDown by month.
 */
export function MeetingCalendar({
  available,
  counts,
  value,
  onChange,
  today,
  lastDate,
}: {
  available: Set<string>;
  counts?: Map<string, number>;
  value: string | null;
  onChange: (date: string) => void;
  /** Today's local date in the profile's zone. */
  today: string;
  /** Last bookable local date. */
  lastDate: string;
}) {
  const firstAvailable = useMemo(() => [...available].sort()[0] ?? today, [available, today]);
  const [focused, setFocused] = useState<string>(value ?? firstAvailable);
  const [month, setMonth] = useState<string>(firstOfMonth(value ?? firstAvailable));
  const gridRef = useRef<HTMLTableElement>(null);
  const moveFocus = useRef(false);

  useEffect(() => {
    if (!moveFocus.current) return;
    moveFocus.current = false;
    gridRef.current?.querySelector<HTMLButtonElement>(`button[data-date="${focused}"]`)?.focus();
  }, [focused, month]);

  const minMonth = firstOfMonth(today);
  const maxMonth = firstOfMonth(lastDate);
  const { year, month: m } = parseDateString(month);
  const start = addDays(month, -col(month));
  const weeks: string[][] = [];
  for (let w = 0; w < 6; w++) {
    const row = Array.from({ length: 7 }, (_, i) => addDays(start, w * 7 + i));
    if (w > 0 && row[0].slice(0, 7) !== month.slice(0, 7)) break;
    weeks.push(row);
  }

  // One tab stop in the visible month: the focused day, else its first open day, else the 1st.
  const inView = (d: string) => d.slice(0, 7) === month.slice(0, 7);
  const tabbable = inView(focused) ? focused : (weeks.flat().find((d) => inView(d) && available.has(d)) ?? month);

  const go = (date: string) => {
    const clamped = date < today ? today : date > lastDate ? lastDate : date;
    moveFocus.current = true;
    setFocused(clamped);
    const fm = firstOfMonth(clamped);
    if (fm !== month) setMonth(fm);
  };

  const onKey = (e: KeyboardEvent<HTMLButtonElement>, date: string) => {
    const map: Record<string, () => string> = {
      ArrowLeft: () => addDays(date, -1),
      ArrowRight: () => addDays(date, 1),
      ArrowUp: () => addDays(date, -7),
      ArrowDown: () => addDays(date, 7),
      Home: () => addDays(date, -col(date)),
      End: () => addDays(date, 6 - col(date)),
      PageUp: () => shiftMonth(date, -1),
      PageDown: () => shiftMonth(date, 1),
    };
    const next = map[e.key];
    if (!next) return;
    e.preventDefault();
    go(next());
  };

  return (
    <div className="select-none">
      <div className="mb-3 flex items-center justify-between">
        <button
          type="button"
          onClick={() => setMonth(addMonths(month, -1))}
          disabled={month <= minMonth}
          className="grid size-11 place-items-center rounded-full text-ivory/80 ring-1 ring-line transition hover:bg-ivory/8 disabled:opacity-30"
          aria-label="Previous month"
        >
          <ChevronLeft className="size-4" />
        </button>
        <h3 className="font-display text-lg" aria-live="polite" id="meeting-calendar-month">
          {monthLabel(year, m)}
        </h3>
        <button
          type="button"
          onClick={() => setMonth(addMonths(month, 1))}
          disabled={month >= maxMonth}
          className="grid size-11 place-items-center rounded-full text-ivory/80 ring-1 ring-line transition hover:bg-ivory/8 disabled:opacity-30"
          aria-label="Next month"
        >
          <ChevronRight className="size-4" />
        </button>
      </div>
      <table ref={gridRef} role="grid" aria-labelledby="meeting-calendar-month" className="w-full table-fixed border-separate border-spacing-1">
        <thead>
          <tr>
            {WEEKDAYS.map((d, i) => (
              <th key={d} scope="col" abbr={WEEKDAYS_LONG[i]} className="pb-1 text-center text-[11px] font-semibold uppercase tracking-[0.12em] text-muted">
                {d}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {weeks.map((row) => (
            <tr key={row[0]}>
              {row.map((date) => {
                const inMonth = date.slice(0, 7) === month.slice(0, 7);
                const open = available.has(date);
                const selected = value === date;
                const isToday = date === today;
                const count = counts?.get(date) ?? 0;
                return (
                  <td key={date} role="gridcell" aria-selected={selected} className="p-0">
                    {inMonth ? (
                      <button
                        type="button"
                        data-date={date}
                        tabIndex={date === tabbable ? 0 : -1}
                        aria-disabled={!open}
                        aria-label={`${dayLabel(date)}${open ? `, ${count} ${count === 1 ? "time" : "times"} available` : ", no times available"}`}
                        aria-current={isToday ? "date" : undefined}
                        onClick={() => {
                          setFocused(date);
                          if (open) onChange(date);
                        }}
                        onKeyDown={(e) => {
                          if ((e.key === "Enter" || e.key === " ") && !open) e.preventDefault();
                          onKey(e, date);
                        }}
                        className={cn(
                          "relative mx-auto grid aspect-square w-full max-w-12 place-items-center rounded-xl text-sm tabular-nums transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-gold/70",
                          selected
                            ? "bg-gradient-to-b from-rose-hover to-rose font-semibold text-ivory shadow-glow"
                            : open
                              ? "bg-ivory/[0.06] font-medium text-ivory ring-1 ring-inset ring-gold/25 hover:bg-gold/15"
                              : "cursor-default text-ivory/25",
                        )}
                      >
                        {Number(date.slice(8))}
                        {isToday && !selected && <span className="absolute bottom-1 size-1 rounded-full bg-gold" aria-hidden />}
                      </button>
                    ) : (
                      <span className="block aspect-square" aria-hidden />
                    )}
                  </td>
                );
              })}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/** Radio group of slot start times on the chosen day (arrow keys move between them). */
export function TimeSlotPicker({
  slots,
  value,
  onChange,
  format,
  label,
}: {
  slots: number[];
  value: number | null;
  onChange: (slot: number) => void;
  format: (slot: number) => string;
  label: string;
}) {
  const refs = useRef<(HTMLButtonElement | null)[]>([]);
  const current = Math.max(0, slots.indexOf(value ?? -1));
  const move = (i: number) => {
    const n = (i + slots.length) % slots.length;
    onChange(slots[n]);
    refs.current[n]?.focus();
  };
  return (
    <div role="radiogroup" aria-label={label} className="grid grid-cols-3 gap-2 sm:grid-cols-4">
      {slots.map((s, i) => {
        const checked = s === value;
        return (
          <button
            key={s}
            ref={(el) => {
              refs.current[i] = el;
            }}
            type="button"
            role="radio"
            aria-checked={checked}
            tabIndex={i === current ? 0 : -1}
            onClick={() => onChange(s)}
            onKeyDown={(e) => {
              if (e.key === "ArrowRight" || e.key === "ArrowDown") {
                e.preventDefault();
                move(i + 1);
              } else if (e.key === "ArrowLeft" || e.key === "ArrowUp") {
                e.preventDefault();
                move(i - 1);
              }
            }}
            className={cn(
              "min-h-11 rounded-xl px-2 text-sm font-medium tabular-nums ring-1 ring-inset transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-gold/70",
              checked ? "bg-gold/15 text-gold ring-gold/60" : "bg-ivory/[0.04] text-ivory/90 ring-line hover:ring-gold/40",
            )}
          >
            {format(s)}
          </button>
        );
      })}
    </div>
  );
}
