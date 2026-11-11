import { MIN_AGE } from "../convex/lib/dates";

/**
 * Discover page state <-> URL query string, so search, filters and the view
 * mode survive navigating to a profile and back (and can be shared).
 */
export type DiscoverFilters = {
  city: string;
  gender: string;
  minAge: string;
  maxAge: string;
  verifiedOnly: boolean;
  interests: string[];
  datingIntentions: string[];
  languages: string[];
};

export type DiscoverMode = "grid" | "swipe";

export const EMPTY_FILTERS: DiscoverFilters = {
  city: "",
  gender: "",
  minAge: "",
  maxAge: "",
  verifiedOnly: false,
  interests: [],
  datingIntentions: [],
  languages: [],
};

const LIST_KEYS = { interests: "i", datingIntentions: "l", languages: "lang" } as const;
const MAX_ITEMS = 20;

function age(v: string | null) {
  const n = Number(v);
  return v && Number.isInteger(n) && n >= MIN_AGE && n <= 99 ? String(n) : "";
}

function list(v: string | null) {
  if (!v) return [];
  return [...new Set(v.split(",").map((s) => s.trim()).filter(Boolean))].slice(0, MAX_ITEMS).map((s) => s.slice(0, 60));
}

export function parseDiscoverParams(sp: URLSearchParams): { search: string; mode: DiscoverMode | null; filters: DiscoverFilters } {
  const mode = sp.get("mode");
  return {
    search: (sp.get("q") ?? "").slice(0, 100),
    mode: mode === "swipe" || mode === "grid" ? mode : null,
    filters: {
      city: (sp.get("city") ?? "").slice(0, 80),
      gender: (sp.get("gender") ?? "").slice(0, 40),
      minAge: age(sp.get("min")),
      maxAge: age(sp.get("max")),
      verifiedOnly: sp.get("verified") === "1",
      interests: list(sp.get(LIST_KEYS.interests)),
      datingIntentions: list(sp.get(LIST_KEYS.datingIntentions)),
      languages: list(sp.get(LIST_KEYS.languages)),
    },
  };
}

export function serializeDiscoverParams(state: { search: string; mode: DiscoverMode; filters: DiscoverFilters }): string {
  const sp = new URLSearchParams();
  const { search, mode, filters: f } = state;
  if (search.trim()) sp.set("q", search.trim());
  if (f.city) sp.set("city", f.city);
  if (f.gender) sp.set("gender", f.gender);
  if (f.minAge) sp.set("min", f.minAge);
  if (f.maxAge) sp.set("max", f.maxAge);
  if (f.verifiedOnly) sp.set("verified", "1");
  for (const key of ["interests", "datingIntentions", "languages"] as const) {
    if (f[key].length) sp.set(LIST_KEYS[key], f[key].join(","));
  }
  if (mode === "swipe") sp.set("mode", "swipe");
  return sp.toString();
}

export function activeFilterCount(f: DiscoverFilters, includeAdvanced: boolean) {
  return (
    (f.city ? 1 : 0) +
    (f.gender ? 1 : 0) +
    (f.minAge || f.maxAge ? 1 : 0) +
    (f.verifiedOnly ? 1 : 0) +
    (includeAdvanced ? f.interests.length + f.datingIntentions.length + f.languages.length : 0)
  );
}

