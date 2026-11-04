import { tierRank, type MembershipTier } from "@/convex/lib/tiers";

/** Label for buying `planTier` while holding `currentTier` (labels only; the server decides access). */
export function planActionLabel(planName: string, planTier: MembershipTier | null, currentTier: MembershipTier | null | undefined) {
  if (!currentTier || !planTier) return `Get ${planName}`;
  const d = tierRank(planTier) - tierRank(currentTier);
  if (d === 0) return `Renew ${planName}`;
  return d > 0 ? `Upgrade to ${planName}` : `Switch to ${planName}`;
}
