import { Check, Sparkles, Users } from "lucide-react";
import type { PublicPlan } from "@/lib/types";
import { cn, formatMoney, intervalLabel } from "@/lib/utils";

export function PlanCard({
  plan,
  isCurrent,
  action,
  compact,
}: {
  plan: PublicPlan;
  isCurrent?: boolean;
  action?: React.ReactNode;
  compact?: boolean;
}) {
  return (
    <div
      className={cn(
        "relative flex flex-col rounded-[1.5rem] p-6 ring-1 transition",
        plan.isPopular
          ? "bg-gradient-to-b from-[#3a1d3d] to-plum ring-rose/50 shadow-[0_24px_60px_-30px_rgba(200,45,105,0.7)]"
          : "bg-plum/80 ring-line",
      )}
    >
      {plan.isPopular && (
        <span className="absolute -top-3 left-6 inline-flex items-center gap-1 rounded-full bg-rose px-3 py-1 text-xs font-semibold shadow-glow">
          <Sparkles className="size-3.5" /> Most popular
        </span>
      )}
      {isCurrent && (
        <span className="absolute -top-3 right-6 rounded-full bg-gold px-3 py-1 text-xs font-semibold text-midnight">Current plan</span>
      )}
      <h3 className="font-display text-2xl">{plan.name}</h3>
      {plan.description && !compact && <p className="mt-1 text-sm text-muted">{plan.description}</p>}
      <div className="mt-5 flex items-baseline gap-1.5">
        <span className="font-display text-4xl">{formatMoney(plan.price, plan.currency)}</span>
        <span className="text-sm text-muted">/ {intervalLabel(plan.billingInterval)}</span>
      </div>
      <div className="mt-4 rounded-2xl bg-midnight/50 px-4 py-3 ring-1 ring-line">
        <span className="text-gradient-gold font-display text-3xl">{plan.contactAllowance}</span>
        <span className="ml-2 text-sm text-ivory/80">contact unlocks</span>
      </div>
      <p className="mt-3 flex items-center gap-2 text-sm font-medium text-gold">
        <Users className="size-4 shrink-0" />
        {plan.perks.allTiers ? "See every profile" : `See ${plan.name} profiles`}
      </p>
      {!compact && (
        <ul className="mt-5 flex-1 space-y-2.5">
          {plan.features.map((f) => (
            <li key={f} className="flex gap-2.5 text-sm text-ivory/85">
              <Check className="mt-0.5 size-4 shrink-0 text-success" /> {f}
            </li>
          ))}
        </ul>
      )}
      {action && <div className="mt-6">{action}</div>}
    </div>
  );
}
