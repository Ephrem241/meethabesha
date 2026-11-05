import { Check } from "lucide-react";
import { cn } from "@/lib/utils";

const STEPS = ["Confirm plan", "Pay & upload", "Confirmation"];

/**
 * Progress through the existing manual checkout flow. `current` is the index of the
 * step in progress; STEPS.length means every step is done. Display only.
 */
export function CheckoutSteps({ current, className }: { current: number; className?: string }) {
  return (
    <ol className={cn("flex items-center gap-2 text-xs sm:gap-3 sm:text-sm", className)} aria-label="Checkout progress">
      {STEPS.map((label, i) => {
        const done = i < current;
        const active = i === current;
        return (
          <li key={label} className="flex min-w-0 flex-1 items-center gap-2 sm:gap-3" aria-current={active ? "step" : undefined}>
            <span
              className={cn(
                "grid size-7 shrink-0 place-items-center rounded-full text-xs font-semibold ring-1 transition",
                done && "bg-success/15 text-success ring-success/40",
                active && "bg-gradient-to-b from-gold-soft to-gold text-midnight ring-gold",
                !done && !active && "bg-ivory/[0.04] text-muted ring-line",
              )}
            >
              {done ? <Check className="size-3.5" /> : i + 1}
            </span>
            <span className={cn("truncate", active ? "font-medium text-ivory" : done ? "text-ivory/70" : "text-muted")}>{label}</span>
            {i < STEPS.length - 1 && <span className={cn("hidden h-px flex-1 sm:block", done ? "bg-success/40" : "bg-line")} aria-hidden />}
          </li>
        );
      })}
    </ol>
  );
}
