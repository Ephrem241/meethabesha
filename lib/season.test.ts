import { describe, expect, it } from "vitest";
import { isChristmasSeason } from "./season";

const at = (iso: string) => isChristmasSeason(Date.parse(iso));

describe("isChristmasSeason", () => {
  it("runs from 1 December through Genna, in Ethiopian time", () => {
    expect(at("2026-11-30T23:59:59+03:00")).toBe(false);
    expect(at("2026-12-01T00:00:00+03:00")).toBe(true);
    expect(at("2026-12-25T12:00:00+03:00")).toBe(true);
    expect(at("2027-01-07T23:59:59+03:00")).toBe(true);
    expect(at("2027-01-08T00:00:00+03:00")).toBe(false);
  });

  it("is off for the rest of the year", () => {
    expect(at("2026-06-15T12:00:00+03:00")).toBe(false);
  });
});
