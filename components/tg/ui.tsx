"use client";

import * as D from "@radix-ui/react-dialog";
import { Slot } from "@radix-ui/react-slot";
import { cva, type VariantProps } from "class-variance-authority";
import { Loader2, X } from "lucide-react";
import * as React from "react";
import { cn } from "@/lib/utils";

/**
 * Mini App design kit: warm cream surfaces, burgundy actions, gold accents.
 * Colours come from the --tg-* tokens (app/globals.css), so every component
 * works in Telegram's light and dark schemes.
 */

export const tgButton = cva(
  "inline-flex select-none items-center justify-center gap-2 whitespace-nowrap rounded-full text-[15px] font-medium transition-all duration-200 active:scale-[0.97] disabled:pointer-events-none disabled:opacity-50 [&_svg]:size-[18px] [&_svg]:shrink-0",
  {
    variants: {
      variant: {
        primary:
          "bg-gradient-to-b from-tg-burgundy-2 to-tg-burgundy text-tg-on-accent shadow-[0_10px_24px_-12px_rgb(122_31_61/0.7)] hover:brightness-110",
        gold: "bg-gradient-to-b from-tg-gold-soft to-tg-gold text-[#2b1117] shadow-[0_10px_24px_-14px_rgb(169_123_47/0.8)] hover:brightness-105",
        soft: "bg-tg-burgundy/10 text-tg-burgundy hover:bg-tg-burgundy/15",
        outline: "text-tg-ink ring-1 ring-inset ring-tg-line hover:bg-tg-ink/5",
        ghost: "text-tg-ink-2 hover:bg-tg-ink/5",
        danger: "bg-tg-error/10 text-tg-error hover:bg-tg-error/15",
      },
      size: { sm: "h-9 px-4 text-sm", md: "h-12 px-5", lg: "h-[52px] px-6 text-base", icon: "size-11" },
    },
    defaultVariants: { variant: "primary", size: "md" },
  },
);

export interface TgButtonProps extends React.ButtonHTMLAttributes<HTMLButtonElement>, VariantProps<typeof tgButton> {
  asChild?: boolean;
  loading?: boolean;
}

export const TgButton = React.forwardRef<HTMLButtonElement, TgButtonProps>(({ className, variant, size, asChild, loading, children, disabled, ...props }, ref) => {
  if (asChild) return <Slot ref={ref} className={cn(tgButton({ variant, size }), className)} {...props}>{children}</Slot>;
  return (
    <button ref={ref} className={cn(tgButton({ variant, size }), className)} disabled={disabled || loading} {...props}>
      {loading && <Loader2 className="animate-spin" aria-hidden />}
      {children}
    </button>
  );
});
TgButton.displayName = "TgButton";

export function TgCard({ className, ...props }: React.HTMLAttributes<HTMLDivElement>) {
  return <div className={cn("tg-card p-4", className)} {...props} />;
}

export function TgSkeleton({ className }: { className?: string }) {
  return <div className={cn("tg-shimmer rounded-2xl", className)} aria-hidden />;
}

export function TgEyebrow({ className, ...props }: React.HTMLAttributes<HTMLParagraphElement>) {
  return <p className={cn("text-[11px] font-semibold uppercase tracking-[0.2em] text-tg-gold", className)} {...props} />;
}

export function TgHeader({ eyebrow, title, subtitle, action }: { eyebrow?: string; title: string; subtitle?: React.ReactNode; action?: React.ReactNode }) {
  return (
    <header className="mb-5 flex items-end justify-between gap-3">
      <div className="min-w-0">
        {eyebrow && <TgEyebrow className="mb-1.5">{eyebrow}</TgEyebrow>}
        <h1 className="font-display text-[1.9rem] leading-tight text-tg-ink">{title}</h1>
        {subtitle && <p className="mt-1.5 text-sm leading-relaxed text-tg-muted">{subtitle}</p>}
      </div>
      {action}
    </header>
  );
}

export function TgEmpty({ icon, title, description, action }: { icon?: React.ReactNode; title: string; description?: string; action?: React.ReactNode }) {
  return (
    <div className="tg-card flex flex-col items-center px-6 py-12 text-center">
      {icon && <div className="mb-4 grid size-14 place-items-center rounded-2xl bg-tg-burgundy/10 text-tg-burgundy [&_svg]:size-6">{icon}</div>}
      <h2 className="font-display text-xl text-tg-ink">{title}</h2>
      {description && <p className="mt-2 max-w-xs text-sm leading-relaxed text-tg-muted">{description}</p>}
      {action && <div className="mt-6">{action}</div>}
    </div>
  );
}

const field =
  "w-full rounded-2xl bg-tg-surface px-4 text-base text-tg-ink ring-1 ring-inset ring-tg-line placeholder:text-tg-muted/70 transition focus:outline-none focus:ring-2 focus:ring-tg-burgundy/50 disabled:opacity-60 aria-[invalid=true]:ring-tg-error/60";

export const TgInput = React.forwardRef<HTMLInputElement, React.InputHTMLAttributes<HTMLInputElement>>(({ className, ...props }, ref) => (
  <input ref={ref} className={cn(field, "h-12", className)} {...props} />
));
TgInput.displayName = "TgInput";

export const TgTextarea = React.forwardRef<HTMLTextAreaElement, React.TextareaHTMLAttributes<HTMLTextAreaElement>>(({ className, ...props }, ref) => (
  <textarea ref={ref} className={cn(field, "min-h-24 py-3 leading-relaxed", className)} {...props} />
));
TgTextarea.displayName = "TgTextarea";

export function TgLabel({ className, ...props }: React.LabelHTMLAttributes<HTMLLabelElement>) {
  return <label className={cn("mb-1.5 block text-[13px] font-medium text-tg-ink-2", className)} {...props} />;
}

export function TgChip({ active, className, ...props }: React.ButtonHTMLAttributes<HTMLButtonElement> & { active?: boolean }) {
  return (
    <button
      type="button"
      aria-pressed={active}
      className={cn(
        "shrink-0 rounded-full px-3.5 py-1.5 text-sm transition active:scale-95",
        active ? "bg-tg-burgundy text-tg-on-accent shadow-[0_6px_16px_-8px_rgb(122_31_61/0.7)]" : "bg-tg-surface text-tg-ink-2 ring-1 ring-inset ring-tg-line",
        className,
      )}
      {...props}
    />
  );
}

export function TgSwitch({ checked, onChange, label, id }: { checked: boolean; onChange: (v: boolean) => void; label: string; id: string }) {
  return (
    <button
      id={id}
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      onClick={() => onChange(!checked)}
      className={cn("relative h-7 w-12 shrink-0 rounded-full transition", checked ? "bg-tg-burgundy" : "bg-tg-ink/15")}
    >
      <span className={cn("absolute top-0.5 size-6 rounded-full bg-white shadow transition-all", checked ? "left-[22px]" : "left-0.5")} />
    </button>
  );
}

/** Bottom sheet (Radix Dialog). Portaled, but the --tg-* tokens live on <html>. */
export function TgSheet({
  open,
  onOpenChange,
  title,
  description,
  children,
}: {
  open: boolean;
  onOpenChange: (o: boolean) => void;
  title: string;
  description?: React.ReactNode;
  children?: React.ReactNode;
}) {
  return (
    <D.Root open={open} onOpenChange={onOpenChange}>
      <D.Portal>
        <D.Overlay className="fixed inset-0 z-50 bg-[#2b1117]/40 backdrop-blur-sm data-[state=open]:animate-fade-in" />
        <D.Content className="tg-safe-bottom fixed inset-x-0 bottom-0 z-50 max-h-[88dvh] overflow-y-auto rounded-t-[1.75rem] bg-tg-bg px-5 pb-6 pt-3 text-tg-ink shadow-tg-lift focus:outline-none data-[state=open]:animate-sheet-up">
          <div className="mx-auto mb-4 h-1 w-10 rounded-full bg-tg-ink/15" aria-hidden />
          <D.Title className="pr-10 font-display text-2xl">{title}</D.Title>
          {description ? <D.Description className="mt-1.5 text-sm leading-relaxed text-tg-muted">{description}</D.Description> : <D.Description className="sr-only">{title}</D.Description>}
          <div className="mt-5">{children}</div>
          <D.Close className="absolute right-4 top-4 grid size-9 place-items-center rounded-full text-tg-muted hover:bg-tg-ink/5" aria-label="Close">
            <X className="size-4" />
          </D.Close>
        </D.Content>
      </D.Portal>
    </D.Root>
  );
}

export function TgNotice({ tone = "info", children }: { tone?: "info" | "error" | "success"; children: React.ReactNode }) {
  return (
    <p
      role={tone === "error" ? "alert" : "status"}
      className={cn(
        "rounded-2xl px-4 py-3 text-sm leading-relaxed",
        tone === "error" ? "bg-tg-error/10 text-tg-error" : tone === "success" ? "bg-tg-success/10 text-tg-success" : "bg-tg-gold/10 text-tg-ink-2",
      )}
    >
      {children}
    </p>
  );
}
