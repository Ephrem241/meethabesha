import { Tag } from "lucide-react";
import type { ButtonProps } from "@/components/ui/button";
import type { MembershipTier } from "@/convex/lib/tiers";
import type { PublicPlan } from "@/lib/types";
import { cn, formatDate, formatMoney } from "@/lib/utils";

/** Price color by tier: VIP silver, VVIP rose, Super VVIP gold. */
const PRICE_TONE: Record<MembershipTier, string> = {
  VIP: "text-ivory",
  VVIP: "text-[#ff8db6]",
  SUPER_VVIP: "text-gradient-gold",
};
export const priceTone = (tier: MembershipTier | null) => PRICE_TONE[tier ?? "VIP"];

const BUTTON: Record<MembershipTier, ButtonProps["variant"]> = { VIP: "secondary", VVIP: "primary", SUPER_VVIP: "gold" };
/** Color of the "Choose plan" link, matching the plan's price. */
export const planButtonVariant = (tier: MembershipTier | null) => BUTTON[tier ?? "VIP"];

/** Always in Ethiopian time, so the server and every browser print the same date. */
const endLabel = (ts: number) => formatDate(ts, { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", timeZone: "Africa/Addis_Ababa" });

/** "-20%" pill. */
export function DiscountPill({ percent, className }: { percent: number; className?: string }) {
  return <span className={cn("inline-block whitespace-nowrap rounded-full bg-success/15 px-2 py-0.5 text-xs font-semibold text-success ring-1 ring-inset ring-success/30", className)}>-{percent}%</span>;
}

/** The price in its tier color, after the crossed-out regular price while a discount runs. */
export function PlanPrice({ plan, className }: { plan: PublicPlan; className?: string }) {
  return (
    <>
      {plan.originalPrice !== null && (
        <>
          <span className="sr-only">Regular price</span>
          <s className="mr-1.5 text-xs text-muted">{formatMoney(plan.originalPrice, plan.currency)}</s>
          <span className="sr-only">Now</span>
        </>
      )}
      <span className={cn("inline-block font-display", priceTone(plan.tier), className)}>{formatMoney(plan.price, plan.currency)}</span>
    </>
  );
}

/** Announces the discounts running on these plans. Nothing when there are none. */
export function DiscountBanner({ plans, className }: { plans: PublicPlan[] | undefined; className?: string }) {
  const groups = new Map<string, { discount: NonNullable<PublicPlan["discount"]>; names: string[] }>();
  for (const p of plans ?? []) {
    if (!p.discount) continue;
    const key = `${p.discount.title}|${p.discount.percent}|${p.discount.endsAt}`;
    const group = groups.get(key) ?? { discount: p.discount, names: [] };
    group.names.push(p.name);
    groups.set(key, group);
  }
  if (groups.size === 0) return null;
  return (
    <div className={cn("mx-auto max-w-2xl space-y-3", className)}>
      {[...groups].map(([key, { discount, names }]) => (
        <div key={key} className="flex items-center gap-4 rounded-2xl bg-gold/[0.08] p-4 ring-1 ring-gold/30">
          <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-gold/15 text-gold"><Tag className="size-5" aria-hidden /></span>
          <div className="min-w-0 flex-1">
            <p className="break-words font-medium">{discount.title}</p>
            <p className="mt-0.5 text-sm text-muted">
              {discount.percent}% off {names.length === plans!.length ? "every membership" : names.join(" and ")}
              {discount.endsAt !== null && <> · ends {endLabel(discount.endsAt)}</>}
            </p>
          </div>
          <span className="text-gradient-gold font-display text-3xl" aria-hidden>-{discount.percent}%</span>
        </div>
      ))}
    </div>
  );
}
