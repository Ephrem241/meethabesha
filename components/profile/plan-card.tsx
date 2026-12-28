import { CalendarClock, Check, Lock, Sparkles } from "lucide-react";
import { MEMBERSHIP_TIERS, TIER_LABEL, type MembershipTier } from "@/convex/lib/tiers";
import type { PublicPlan } from "@/lib/types";
import { cn, formatMoney, intervalLabel } from "@/lib/utils";
import { DiscountPill, priceTone } from "./plan-price";
import { TierBadge } from "./tier-badge";

/** Accent bar along the top of each plan card, by tier. */
const ACCENT: Record<MembershipTier, string> = {
  VIP: "from-transparent via-ivory/60 to-transparent",
  VVIP: "from-transparent via-rose-hover to-transparent",
  SUPER_VVIP: "from-transparent via-gold to-transparent",
};

export function PlanCard({
  plan,
  isCurrent,
  action,
  compact,
  summary,
}: {
  plan: PublicPlan;
  isCurrent?: boolean;
  action?: React.ReactNode;
  compact?: boolean;
  /** Checkout order summary. Replaces the price, duration, unlocks and profile-access sections so nothing shows twice. */
  summary?: React.ReactNode;
}) {
  const included = new Set(plan.accessibleCategories);
  const [currency, amount] = splitMoney(formatMoney(plan.price, plan.currency), plan.currency);
  return (
    <div
      className={cn(
        "relative flex h-full flex-col rounded-[1.75rem] p-6 transition duration-300 sm:p-7",
        plan.isPopular
          ? "hairline-gold bg-gradient-to-b from-[#341a36] via-plum to-midnight-2 shadow-[0_30px_70px_-30px_rgba(200,45,105,0.75)] md:-translate-y-3"
          : "bg-gradient-to-b from-plum-2/80 to-plum/60 ring-1 ring-ivory/10 hover:ring-gold/30",
      )}
    >
      <div className={cn("absolute inset-x-8 top-0 h-px bg-gradient-to-r", plan.tier ? ACCENT[plan.tier] : ACCENT.VIP)} aria-hidden />
      {plan.isPopular && (
        <span className="absolute -top-3.5 left-1/2 inline-flex -translate-x-1/2 items-center gap-1 whitespace-nowrap rounded-full bg-gradient-to-b from-rose-hover to-rose px-3.5 py-1 text-xs font-semibold shadow-glow ring-1 ring-white/15">
          <Sparkles className="size-3.5" /> Most popular
        </span>
      )}
      {isCurrent && (
        <span className="absolute -top-3.5 right-6 rounded-full bg-gradient-to-b from-gold-soft to-gold px-3 py-1 text-xs font-semibold text-midnight">Your membership</span>
      )}
      <div className="flex items-center justify-between gap-2">
        <h3 className="font-display text-2xl sm:text-[1.7rem]">{plan.name}</h3>
        <TierBadge tier={plan.tier} />
      </div>
      {plan.description && !compact && <p className="mt-1.5 text-sm leading-relaxed text-muted">{plan.description}</p>}
      {summary ? (
        <div className="mt-6 rounded-2xl bg-midnight/60 p-4 ring-1 ring-gold/15">{summary}</div>
      ) : (
      <>
      {plan.originalPrice !== null && plan.discount && (
        <p className="mt-6 flex items-center gap-2">
          <span className="sr-only">Regular price</span>
          <s className="text-lg text-muted">{formatMoney(plan.originalPrice, plan.currency)}</s>
          <DiscountPill percent={plan.discount.percent} />
        </p>
      )}
      <div className={cn("flex items-baseline gap-1.5", plan.discount ? "mt-2" : "mt-6")}>
        {currency && <span className="text-sm font-medium text-ivory/60">{currency}</span>}
        <span className={cn("font-display text-5xl leading-none tracking-tight", priceTone(plan.tier))}>{amount}</span>
        <span className="text-sm text-muted">/ {intervalLabel(plan.billingInterval)}</span>
      </div>
      <p className="mt-2 flex items-center gap-1.5 text-xs text-muted">
        <CalendarClock className="size-3.5" /> Valid for 1 {intervalLabel(plan.billingInterval)} from activation
      </p>
      <div className="mt-5 flex items-center gap-3 rounded-2xl bg-midnight/60 px-4 py-3 ring-1 ring-gold/15">
        <span className="text-gradient-gold font-display text-4xl leading-none">{plan.contactAllowance}</span>
        <span className="text-sm leading-tight text-ivory/80">unique contact<br />unlocks</span>
      </div>
      <div className="mt-5">
        <p className="eyebrow">Profile access</p>
        <ul className="mt-2.5 space-y-2">
          {MEMBERSHIP_TIERS.map((c) => (
            <li key={c} className={cn("flex items-center gap-2.5 text-sm", included.has(c) ? "text-ivory/90" : "text-muted/60")}>
              {included.has(c) ? (
                <span className="grid size-5 shrink-0 place-items-center rounded-full bg-success/15 text-success ring-1 ring-success/30"><Check className="size-3" /></span>
              ) : (
                <span className="grid size-5 shrink-0 place-items-center rounded-full bg-ivory/[0.04] ring-1 ring-line"><Lock className="size-2.5" /></span>
              )}
              {TIER_LABEL[c]} profiles
              {!included.has(c) && <span className="sr-only">(not included)</span>}
            </li>
          ))}
        </ul>
      </div>
      </>
      )}
      {!compact && plan.features.length > 0 && (
        <ul className="mt-5 flex-1 space-y-2.5 border-t border-line pt-5">
          {plan.features.map((f) => (
            <li key={f} className="flex gap-2.5 text-sm text-ivory/80">
              <Check className="mt-0.5 size-4 shrink-0 text-gold" /> {f}
            </li>
          ))}
        </ul>
      )}
      {action && <div className="mt-auto pt-7">{action}</div>}
    </div>
  );
}

/** "ETB 1,200" → ["ETB", "1,200"], so the amount can be set larger than the currency. */
function splitMoney(formatted: string, currency: string): [string, string] {
  return formatted.startsWith(`${currency} `) ? [currency, formatted.slice(currency.length + 1)] : ["", formatted];
}
