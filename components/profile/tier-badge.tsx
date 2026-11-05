import { Crown, Gem, Sparkles } from "lucide-react";
import { TIER_LABEL, type MembershipTier } from "@/convex/lib/tiers";
import { cn } from "@/lib/utils";

const STYLE: Record<MembershipTier, { className: string; Icon: typeof Gem }> = {
  VIP: { className: "bg-ivory/90 text-midnight ring-1 ring-white/40", Icon: Sparkles },
  VVIP: { className: "bg-gradient-to-r from-gold to-[#d99a4e] text-midnight ring-1 ring-gold-soft/50", Icon: Gem },
  SUPER_VVIP: {
    className: "bg-gradient-to-r from-[#1b1421] to-[#2b1d33] text-gold-soft ring-1 ring-gold/70 shadow-[0_0_14px_rgba(232,183,106,0.45)]",
    Icon: Crown,
  },
};

/** Membership category of a profile, or the tier of a plan / membership. */
export function TierBadge({ tier, className, size = "sm" }: { tier: MembershipTier | null | undefined; className?: string; size?: "sm" | "md" }) {
  if (!tier) return null;
  const { className: tone, Icon } = STYLE[tier];
  return (
    <span
      className={cn(
        "inline-flex items-center gap-1 rounded-full font-semibold uppercase tracking-[0.12em]",
        size === "sm" ? "px-2 py-0.5 text-[10px]" : "px-2.5 py-1 text-xs",
        tone,
        className,
      )}
    >
      <Icon className={size === "sm" ? "size-3" : "size-3.5"} aria-hidden />
      {TIER_LABEL[tier]}
    </span>
  );
}
