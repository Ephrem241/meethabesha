"use client";

import * as D from "@radix-ui/react-dialog";
import { X } from "lucide-react";
import * as React from "react";
import { cn } from "@/lib/utils";

export const Dialog = D.Root;
export const DialogTrigger = D.Trigger;
export const DialogClose = D.Close;

export function DialogContent({
  title,
  description,
  children,
  className,
}: {
  title: string;
  description?: React.ReactNode;
  children?: React.ReactNode;
  className?: string;
}) {
  return (
    <D.Portal>
      <D.Overlay className="fixed inset-0 z-50 bg-black/75 backdrop-blur-md data-[state=open]:animate-fade-in" />
      <D.Content
        className={cn(
          "fixed inset-x-0 bottom-0 z-50 max-h-[92dvh] overflow-y-auto rounded-t-[1.75rem] border border-ivory/10 bg-gradient-to-b from-plum-2 to-plum p-6 pb-[max(1.5rem,env(safe-area-inset-bottom))] shadow-[0_-20px_60px_-20px_rgb(0_0_0/0.8)] focus:outline-none data-[state=open]:animate-sheet-up",
          "sm:inset-auto sm:left-1/2 sm:top-1/2 sm:w-full sm:max-w-md sm:-translate-x-1/2 sm:-translate-y-1/2 sm:rounded-[1.75rem] sm:shadow-[0_40px_80px_-30px_rgb(0_0_0/0.9)]",
          className,
        )}
      >
        <div className="pointer-events-none absolute inset-x-0 top-0 h-px bg-gradient-to-r from-transparent via-gold/50 to-transparent" aria-hidden />
        <div className="mx-auto mb-4 h-1 w-10 rounded-full bg-ivory/15 sm:hidden" aria-hidden />
        <D.Title className="pr-8 font-display text-2xl">{title}</D.Title>
        {description ? (
          <D.Description className="mt-2 text-sm text-muted">{description}</D.Description>
        ) : (
          <D.Description className="sr-only">{title}</D.Description>
        )}
        <div className="mt-5">{children}</div>
        <D.Close className="absolute right-3 top-3 grid size-11 place-items-center rounded-full text-muted hover:bg-ivory/8 hover:text-ivory" aria-label="Close">
          <X className="size-4" />
        </D.Close>
      </D.Content>
    </D.Portal>
  );
}

/** Confirmation dialog for destructive or significant actions. */
export function ConfirmDialog({
  open,
  onOpenChange,
  title,
  description,
  confirmLabel = "Confirm",
  tone = "primary",
  onConfirm,
  loading,
  children,
}: {
  open: boolean;
  onOpenChange: (o: boolean) => void;
  title: string;
  description?: React.ReactNode;
  confirmLabel?: string;
  tone?: "primary" | "danger";
  onConfirm: () => void;
  loading?: boolean;
  children?: React.ReactNode;
}) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent title={title} description={description}>
        {children}
        <div className="mt-6 flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
          <D.Close asChild>
            <button className="h-11 rounded-full px-5 text-sm text-ivory/80 hover:bg-ivory/8">Cancel</button>
          </D.Close>
          <button
            onClick={onConfirm}
            disabled={loading}
            className={cn(
              "h-11 rounded-full px-5 text-sm font-medium disabled:opacity-60",
              tone === "danger" ? "bg-error text-ivory hover:brightness-110" : "bg-gradient-to-b from-rose-hover to-rose text-ivory shadow-glow hover:brightness-110",
            )}
          >
            {loading ? "Working…" : confirmLabel}
          </button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
