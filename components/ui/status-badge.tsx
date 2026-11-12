import { humanize } from "@/lib/utils";
import { Badge } from "./misc";

const TONES: Record<string, "neutral" | "rose" | "gold" | "success" | "warning" | "error"> = {
  active: "success", success: "success", published: "success", verified: "success", granted: "success", resolved: "success",
  pending: "warning", draft: "neutral", reviewing: "warning", awaiting_review: "warning", refund_pending: "warning", unverified: "neutral", not_requested: "neutral",
  hidden: "gold", replaced: "neutral", archived: "neutral", expired: "neutral", dismissed: "neutral", open: "rose",
  failed: "error", cancelled: "error", rejected: "error", revoked: "error", suspended: "error", refunded: "gold", closed: "neutral",
  // Meeting requests and their notifications.
  pending_owner_response: "warning", pending_subscriber_confirmation: "rose", confirmed: "success", declined: "neutral",
  cancelled_by_subscriber: "neutral", cancelled_by_admin: "error", completed: "neutral", no_show: "error",
  sent: "gold", delivered: "success", retry_scheduled: "warning", skipped: "neutral",
};

export function StatusBadge({ status }: { status: string }) {
  return <Badge tone={TONES[status] ?? "neutral"}>{humanize(status)}</Badge>;
}
