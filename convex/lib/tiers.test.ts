import { describe, expect, test } from "vitest";
import { accessibleCategories, canAccessCategory, describeAccess, MEMBERSHIP_TIERS, parseTier, type MembershipTier } from "./tiers";

describe("canAccessCategory (central authorization rule)", () => {
  // membership -> category -> expected
  const matrix: Record<MembershipTier, Record<MembershipTier, boolean>> = {
    VIP: { VIP: true, VVIP: false, SUPER_VVIP: false },
    VVIP: { VIP: true, VVIP: true, SUPER_VVIP: false },
    SUPER_VVIP: { VIP: true, VVIP: true, SUPER_VVIP: true },
  };
  for (const membership of MEMBERSHIP_TIERS) {
    for (const category of MEMBERSHIP_TIERS) {
      const expected = matrix[membership][category];
      test(`${membership} membership → ${category} profile: ${expected ? "ALLOW" : "DENY"}`, () => {
        expect(canAccessCategory(membership, category)).toBe(expected);
      });
    }
  }

  test("no membership opens nothing", () => {
    for (const category of MEMBERSHIP_TIERS) {
      expect(canAccessCategory(null, category)).toBe(false);
      expect(canAccessCategory(undefined, category)).toBe(false);
    }
  });

  test("accessible categories are cumulative", () => {
    expect(accessibleCategories("VIP")).toEqual(["VIP"]);
    expect(accessibleCategories("VVIP")).toEqual(["VIP", "VVIP"]);
    expect(accessibleCategories("SUPER_VVIP")).toEqual(["VIP", "VVIP", "SUPER_VVIP"]);
    expect(accessibleCategories(null)).toEqual([]);
    expect(describeAccess("VVIP")).toBe("VIP + VVIP");
  });
});

describe("parseTier (legacy plan codes)", () => {
  test("maps old plan codes and enum values; rejects anything else", () => {
    expect(parseTier("vip")).toBe("VIP");
    expect(parseTier("vvip")).toBe("VVIP");
    expect(parseTier("super-vvip")).toBe("SUPER_VVIP");
    expect(parseTier("SUPER_VVIP")).toBe("SUPER_VVIP");
    expect(parseTier(" VVIP ")).toBe("VVIP");
    expect(parseTier("gold")).toBeNull();
    expect(parseTier("")).toBeNull();
    expect(parseTier(undefined)).toBeNull();
  });
});
