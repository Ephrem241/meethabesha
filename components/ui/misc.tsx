import { cva, type VariantProps } from "class-variance-authority";
import * as React from "react";
import { cn } from "@/lib/utils";

export const badgeVariants = cva("inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-xs font-medium [&_svg]:size-3.5", {
  variants: {
    tone: {
      neutral: "bg-ivory/8 text-ivory/85 ring-1 ring-inset ring-line",
      rose: "bg-rose/15 text-[#ff8db6] ring-1 ring-inset ring-rose/30",
      gold: "bg-gold/15 text-gold ring-1 ring-inset ring-gold/30",
      success: "bg-success/15 text-success ring-1 ring-inset ring-success/30",
      warning: "bg-warning/15 text-warning ring-1 ring-inset ring-warning/30",
      error: "bg-error/15 text-error ring-1 ring-inset ring-error/30",
    },
  },
  defaultVariants: { tone: "neutral" },
});

export function Badge({ className, tone, ...props }: React.HTMLAttributes<HTMLSpanElement> & VariantProps<typeof badgeVariants>) {
  return <span className={cn(badgeVariants({ tone }), className)} {...props} />;
}

export function Card({ className, ...props }: React.HTMLAttributes<HTMLDivElement>) {
  return <div className={cn("surface p-5 sm:p-6", className)} {...props} />;
}

export function Skeleton({ className, ...props }: React.HTMLAttributes<HTMLDivElement>) {
  return <div className={cn("shimmer rounded-xl", className)} aria-hidden {...props} />;
}

export function EmptyState({
  icon,
  title,
  description,
  action,
  className,
}: {
  icon?: React.ReactNode;
  title: string;
  description?: string;
  action?: React.ReactNode;
  className?: string;
}) {
  return (
    <div className={cn("surface relative flex flex-col items-center overflow-hidden px-6 py-14 text-center", className)}>
      <div className="pointer-events-none absolute -top-24 left-1/2 size-56 -translate-x-1/2 rounded-full bg-rose/15 blur-3xl" aria-hidden />
      {icon && (
        <div className="relative mb-5 grid size-14 place-items-center rounded-2xl bg-gradient-to-br from-rose/25 to-gold/10 text-gold ring-1 ring-gold/25 [&_svg]:size-6">
          {icon}
        </div>
      )}
      <h3 className="relative font-display text-2xl">{title}</h3>
      {description && <p className="relative mt-2 max-w-sm text-sm leading-relaxed text-muted">{description}</p>}
      {action && <div className="relative mt-7">{action}</div>}
    </div>
  );
}

export function PageHeader({
  eyebrow,
  title,
  description,
  actions,
  className,
}: {
  eyebrow?: string;
  title: string;
  description?: React.ReactNode;
  actions?: React.ReactNode;
  className?: string;
}) {
  return (
    <div className={cn("mb-6 flex flex-col gap-4 sm:mb-8 sm:flex-row sm:items-end sm:justify-between", className)}>
      <div>
        {eyebrow && <p className="eyebrow mb-2.5">{eyebrow}</p>}
        <h1 className="font-display text-3xl leading-tight sm:text-[2.6rem]">{title}</h1>
        {description && <p className="mt-2.5 max-w-2xl leading-relaxed text-muted">{description}</p>}
      </div>
      {actions && <div className="flex flex-wrap gap-2">{actions}</div>}
    </div>
  );
}

export function Stat({ label, value, hint, icon }: { label: string; value: React.ReactNode; hint?: string; icon?: React.ReactNode }) {
  return (
    <div className="surface group p-4 transition hover:border-gold/25 sm:p-5">
      <div className="flex items-center justify-between text-muted">
        <span className="text-[11px] font-semibold uppercase tracking-[0.16em]">{label}</span>
        {icon && <span className="grid size-8 place-items-center rounded-xl bg-gold/10 text-gold ring-1 ring-gold/20 [&_svg]:size-4">{icon}</span>}
      </div>
      <div className="mt-3 break-words font-display text-3xl sm:text-4xl">{value}</div>
      {hint && <div className="mt-1 text-xs text-muted">{hint}</div>}
    </div>
  );
}

export function Switch({
  checked,
  onCheckedChange,
  label,
  description,
  disabled,
  id,
}: {
  checked: boolean;
  onCheckedChange: (v: boolean) => void;
  label: string;
  description?: string;
  disabled?: boolean;
  id?: string;
}) {
  return (
    <label htmlFor={id} className={cn("flex cursor-pointer items-start justify-between gap-4", disabled && "cursor-not-allowed opacity-60")}>
      <span>
        <span className="block text-sm font-medium">{label}</span>
        {description && <span className="mt-0.5 block text-xs text-muted">{description}</span>}
      </span>
      <button
        id={id}
        type="button"
        role="switch"
        aria-checked={checked}
        disabled={disabled}
        onClick={() => onCheckedChange(!checked)}
        className={cn(
          "relative mt-0.5 inline-flex h-6 w-11 shrink-0 rounded-full ring-1 ring-inset transition-colors",
          checked ? "bg-rose ring-white/10" : "bg-ivory/12 ring-ivory/10",
        )}
      >
        <span className={cn("absolute top-0.5 size-5 rounded-full bg-ivory shadow transition-transform", checked ? "translate-x-5.5" : "translate-x-0.5")} />
      </button>
    </label>
  );
}
