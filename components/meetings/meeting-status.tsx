import { Ban, CalendarCheck, CalendarClock, CalendarX, CheckCircle2, Clock, Hourglass, UserX, type LucideIcon } from "lucide-react";
import type { MeetingStatus, MeetingType } from "@/convex/lib/validators";
import { cn } from "@/lib/utils";

type Tone = "gold" | "rose" | "success" | "neutral" | "error";

const TONE: Record<Tone, string> = {
  gold: "bg-gold/15 text-gold ring-gold/30",
  rose: "bg-rose/15 text-[#ff8db6] ring-rose/30",
  success: "bg-success/15 text-success ring-success/30",
  neutral: "bg-ivory/8 text-ivory/75 ring-line",
  error: "bg-error/15 text-error ring-error/30",
};

const STATUS: Record<MeetingStatus, { label: string; icon: LucideIcon; tone: Tone }> = {
  pending_owner_response: { label: "Awaiting reply", icon: Hourglass, tone: "gold" },
  accepted: { label: "Accepted", icon: CalendarCheck, tone: "success" },
  declined: { label: "Declined", icon: CalendarX, tone: "neutral" },
  alternative_proposed: { label: "New time suggested", icon: CalendarClock, tone: "rose" },
  pending_subscriber_confirmation: { label: "Your answer needed", icon: CalendarClock, tone: "rose" },
  confirmed: { label: "Confirmed", icon: CalendarCheck, tone: "success" },
  cancelled_by_subscriber: { label: "Cancelled", icon: Ban, tone: "neutral" },
  cancelled_by_admin: { label: "Cancelled by us", icon: Ban, tone: "error" },
  completed: { label: "Completed", icon: CheckCircle2, tone: "neutral" },
  expired: { label: "Expired", icon: Clock, tone: "neutral" },
  no_show: { label: "No-show", icon: UserX, tone: "error" },
};

export const MEETING_STATUS_LABEL = Object.fromEntries(Object.entries(STATUS).map(([k, v]) => [k, v.label])) as Record<MeetingStatus, string>;

export function MeetingStatusPill({ status, className }: { status: MeetingStatus; className?: string }) {
  const { label, icon: Icon, tone } = STATUS[status];
  return (
    <span className={cn("inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-[11px] font-semibold uppercase tracking-[0.12em] ring-1 ring-inset", TONE[tone], className)}>
      <Icon className="size-3" aria-hidden /> {label}
    </span>
  );
}

export const MEETING_TYPE_LABEL: Record<MeetingType, string> = {
  public_place: "Public place",
  video: "Video meeting",
  other: "Other agreed arrangement",
};

export const MEETING_TYPE_HINT: Record<MeetingType, string> = {
  public_place: "A café, restaurant or hotel lobby where other people are around.",
  video: "A video call first is a safe way to get to know each other.",
  other: "Something else you both agree on. Never a private home.",
};

/** What the member should know about each status. */
export function memberStatusHint(status: MeetingStatus) {
  switch (status) {
    case "pending_owner_response":
      return "Not confirmed yet. We've sent your request privately and will let you know when there's an answer.";
    case "pending_subscriber_confirmation":
      return "A different time was suggested. The meeting is only confirmed once you accept it.";
    case "confirmed":
      return "Both sides have agreed. Meet somewhere public and tell someone you trust where you'll be.";
    case "declined":
      return "This request was declined. Thank you for respecting their answer.";
    case "expired":
      return "There was no confirmed time before the deadline, so this request closed.";
    case "cancelled_by_subscriber":
      return "You cancelled this request.";
    case "cancelled_by_admin":
      return "Our team cancelled this request. Contact support if you have questions.";
    case "completed":
      return "This meeting has taken place.";
    case "no_show":
      return "This meeting was marked as a no-show.";
    default:
      return "";
  }
}

const CLOSED_REASON: Record<string, string> = {
  owner_declined: "Declined",
  subscriber_cancelled: "Cancelled by you",
  alternative_rejected: "You declined the suggested time",
  no_owner_response: "No answer before the deadline",
  proposal_not_confirmed: "The suggested time wasn't confirmed in time",
  subscription_lapsed: "Your membership was no longer active",
  subscriber_inactive: "Your account was not active",
  profile_unavailable: "The profile is no longer available",
  profile_deleted: "The profile is no longer available",
  admin_cancelled: "Cancelled by our team",
  account_closed: "Account closed",
};

export function closedReasonLabel(reason: string | null) {
  return reason ? (CLOSED_REASON[reason] ?? null) : null;
}

const HISTORY: Record<string, string> = {
  created: "Request sent",
  accepted: "Accepted",
  confirmed: "Meeting confirmed",
  declined: "Declined",
  alternative_proposed: "Another time suggested",
  proposal_accepted: "You accepted the suggested time",
  proposal_rejected: "You declined the suggested time",
  cancelled: "Cancelled",
  cancelled_by_admin: "Cancelled by our team",
  expired: "Expired",
  completed: "Completed",
  no_show: "Marked as no-show",
};

export function historyLabel(action: string) {
  return HISTORY[action] ?? action.replace(/_/g, " ");
}
