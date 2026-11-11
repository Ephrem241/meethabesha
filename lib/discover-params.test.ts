import { describe, expect, test } from "vitest";
import { activeFilterCount, EMPTY_FILTERS, parseDiscoverParams, serializeDiscoverParams } from "./discover-params";

describe("discover URL state", () => {
  test("round-trips search, every filter and the mode", () => {
    const state = {
      search: "music",
      mode: "swipe" as const,
      filters: { ...EMPTY_FILTERS, city: "Addis Ababa", gender: "Woman", minAge: "21", maxAge: "35", verifiedOnly: true, interests: ["Music", "Art"], datingIntentions: ["Friendship"], languages: ["Amharic"] },
    };
    const qs = serializeDiscoverParams(state);
    expect(parseDiscoverParams(new URLSearchParams(qs))).toEqual(state);
  });

  test("empty state produces an empty query string; grid is the default", () => {
    expect(serializeDiscoverParams({ search: "", mode: "grid", filters: EMPTY_FILTERS })).toBe("");
    expect(parseDiscoverParams(new URLSearchParams("")).mode).toBeNull();
  });

  test("sanitises hostile or malformed input", () => {
    const p = parseDiscoverParams(new URLSearchParams(`min=5&max=abc&mode=evil&i=${"x,".repeat(50)}&q=${"a".repeat(300)}`));
    expect(p.filters.minAge).toBe("");
    expect(p.filters.maxAge).toBe("");
    expect(p.mode).toBeNull();
    expect(p.filters.interests.length).toBeLessThanOrEqual(20);
    expect(p.search.length).toBe(100);
  });

  test("counts active filters; advanced ones only when available", () => {
    const f = { ...EMPTY_FILTERS, city: "Adama", minAge: "20", interests: ["Music", "Art"] };
    expect(activeFilterCount(f, false)).toBe(2);
    expect(activeFilterCount(f, true)).toBe(4);
  });
});

