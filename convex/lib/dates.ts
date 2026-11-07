import type { BillingInterval } from "./validators";

/** Minimum age for members and for every profile subject (21+). */
export const MIN_AGE = 21;

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;

export function isValidIsoDate(value: string) {
  if (!ISO_DATE.test(value)) return false;
  const d = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === value;
}

/** Age in whole years at `now` (UTC). */
export function ageFromDob(dob: string, now = Date.now()): number {
  const [y, m, d] = dob.split("-").map(Number);
  const today = new Date(now);
  let age = today.getUTCFullYear() - y;
  const md = today.getUTCMonth() + 1 - m || today.getUTCDate() - d;
  if (md < 0) age--;
  return age;
}

/** Latest date of birth (ISO) for someone who is at least `age` years old at `now`. */
export function dobCutoffForAge(age: number, now = Date.now()): string {
  const t = new Date(now);
  const d = new Date(Date.UTC(t.getUTCFullYear() - age, t.getUTCMonth(), t.getUTCDate()));
  return d.toISOString().slice(0, 10);
}

export function addInterval(start: number, interval: BillingInterval): number {
  const d = new Date(start);
  switch (interval) {
    case "week":
      return start + 7 * 24 * 60 * 60 * 1000;
    case "month":
      d.setUTCMonth(d.getUTCMonth() + 1);
      return d.getTime();
    case "quarter":
      d.setUTCMonth(d.getUTCMonth() + 3);
      return d.getTime();
    case "year":
      d.setUTCFullYear(d.getUTCFullYear() + 1);
      return d.getTime();
  }
}
