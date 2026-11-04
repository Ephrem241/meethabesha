/**
 * Membership tiers and the cumulative access rule.
 *
 * This module is the single source of truth for "which membership may see
 * which profile category". It is pure (no Convex server imports) so the
 * frontend imports it too, but the frontend only uses it for labels: every
 * access decision is made on the server with `canAccessCategory`.
 *
 *   membership \ category   VIP    VVIP   SUPER_VVIP
 *   VIP                     allow  deny   deny
 *   VVIP                    allow  allow  deny
 *   SUPER_VVIP              allow  allow  allow
 */

export const MEMBERSHIP_TIERS = ["VIP", "VVIP", "SUPER_VVIP"] as const;
export type MembershipTier = (typeof MEMBERSHIP_TIERS)[number];

const RANK: Record<MembershipTier, number> = { VIP: 1, VVIP: 2, SUPER_VVIP: 3 };

export const TIER_LABEL: Record<MembershipTier, string> = {
  VIP: "VIP",
  VVIP: "VVIP",
  SUPER_VVIP: "Super VVIP",
};

/** Profiles without a category (saved before categories existed) count as VIP. */
export const DEFAULT_CATEGORY: MembershipTier = "VIP";

export function tierRank(tier: MembershipTier): number {
  return RANK[tier];
}

export function isMembershipTier(value: unknown): value is MembershipTier {
  return typeof value === "string" && (MEMBERSHIP_TIERS as readonly string[]).includes(value);
}

/**
 * The central authorization rule. A membership opens its own category and
 * every lower one. No membership (null / undefined) opens nothing.
 */
export function canAccessCategory(membership: MembershipTier | null | undefined, category: MembershipTier): boolean {
  if (!membership) return false;
  return RANK[membership] >= RANK[category];
}

/** The categories a membership opens, lowest first. */
export function accessibleCategories(membership: MembershipTier | null | undefined): MembershipTier[] {
  return MEMBERSHIP_TIERS.filter((c) => canAccessCategory(membership, c));
}

/**
 * Plan codes and profile tiers were free-form strings before tiers became an
 * enum ("vip", "vvip", "super-vvip"). Returns null for anything unrecognised so
 * callers fail closed.
 */
const LEGACY: Record<string, MembershipTier> = {
  vip: "VIP",
  vvip: "VVIP",
  "super-vvip": "SUPER_VVIP",
  super_vvip: "SUPER_VVIP",
  supervvip: "SUPER_VVIP",
};

export function parseTier(raw: string | null | undefined): MembershipTier | null {
  if (!raw) return null;
  if (isMembershipTier(raw)) return raw;
  return LEGACY[raw.trim().toLowerCase()] ?? null;
}

/** Legacy spellings that map to `tier`, used to match old rows in database filters. */
export function legacyCodesFor(tier: MembershipTier): string[] {
  return Object.entries(LEGACY)
    .filter(([, t]) => t === tier)
    .map(([code]) => code);
}

/** "VIP", "VIP + VVIP", "VIP + VVIP + Super VVIP". */
export function describeAccess(membership: MembershipTier | null | undefined): string {
  return accessibleCategories(membership).map((t) => TIER_LABEL[t]).join(" + ");
}
