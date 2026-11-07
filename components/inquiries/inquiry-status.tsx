import { CheckCircle2, Clock, MessageCircle } from "lucide-react";
import { cn } from "@/lib/utils";

export type InquiryStatusValue = "open" | "pending" | "resolved";

const STYLE: Record<InquiryStatusValue, { label: string; icon: typeof Clock; className: string }> = {
  open: { label: "Open", icon: MessageCircle, className: "bg-rose/15 text-[#ff8db6] ring-rose/30" },
  pending: { label: "Pending", icon: Clock, className: "bg-gold/15 text-gold ring-gold/30" },
  resolved: { label: "Resolved", icon: CheckCircle2, className: "bg-success/15 text-success ring-success/30" },
};

/** What each status means, from the reader's side. */
export function statusHint(status: InquiryStatusValue, perspective: "member" | "admin") {
  if (status === "resolved") return "This inquiry is closed.";
  if (perspective === "member") return status === "open" ? "Our concierge will reply shortly." : "The concierge replied. Over to you.";
  return status === "open" ? "Awaiting a reply from staff." : "Awaiting the member.";
}

export function InquiryStatusPill({ status, className }: { status: InquiryStatusValue; className?: string }) {
  const { label, icon: Icon, className: tone } = STYLE[status];
  return (
    <span className={cn("inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-[11px] font-semibold uppercase tracking-[0.12em] ring-1 ring-inset", tone, className)}>
      <Icon className="size-3" aria-hidden /> {label}
    </span>
  );
}

export function UnreadBadge({ count, className }: { count: number; className?: string }) {
  if (!count) return null;
  return (
    <span
      className={cn("inline-grid min-w-5 place-items-center rounded-full bg-rose px-1.5 text-[11px] font-semibold leading-5 text-ivory shadow-glow", className)}
      aria-label={`${count} unread`}
    >
      {count > 99 ? "99+" : count}
    </span>
  );
}
