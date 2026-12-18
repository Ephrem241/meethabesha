"use client";

import { useMutation, useQuery } from "@/lib/rpc/react";
import { ArrowLeft, CalendarClock, CalendarHeart, Clock, Info, ShieldCheck } from "lucide-react";
import Link from "next/link";
import { useParams } from "next/navigation";
import { useEffect, useState } from "react";
import { toast } from "sonner";
import { closedReasonLabel, historyLabel, MEETING_TYPE_LABEL, MeetingStatusPill, memberStatusHint } from "@/components/meetings/meeting-status";
import { MeetingTime } from "@/components/meetings/meeting-time";
import { ProfilePhoto } from "@/components/profile/profile-photo";
import { Button } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/ui/dialog";
import { Card, EmptyState, Skeleton } from "@/components/ui/misc";
import { api } from "@/convex/_generated/api";
import { formatMeetingTime } from "@/convex/lib/meetings/time";
import { errorMessage } from "@/lib/errors";

type Dialog = "cancel" | "accept" | "reject" | null;

export default function MeetingDetailPage() {
  const { requestId } = useParams<{ requestId: string }>();
  const m = useQuery(api.meetings.get, { requestId });
  const markSeen = useMutation(api.meetings.markSeen);
  const cancel = useMutation(api.meetings.cancel);
  const respond = useMutation(api.meetings.respondToProposal);
  const [dialog, setDialog] = useState<Dialog>(null);
  const [busy, setBusy] = useState(false);

  const unread = m?.unread;
  useEffect(() => {
    if (unread) markSeen({ requestId }).catch(() => {});
  }, [unread, requestId, markSeen]);

  if (m === undefined) {
    return (
      <div className="space-y-4" aria-busy="true" aria-label="Loading meeting">
        <Skeleton className="h-20 w-full" />
        <Skeleton className="h-48 w-full rounded-[var(--radius-card)]" />
        <Skeleton className="h-40 w-full rounded-[var(--radius-card)]" />
      </div>
    );
  }
  if (m === null) {
    return (
      <EmptyState
        icon={<CalendarHeart />}
        title="Meeting request not found"
        description="This request doesn't exist or isn't yours."
        action={
          <Button asChild>
            <Link href="/dashboard/meetings">My meetings</Link>
          </Button>
        }
      />
    );
  }

  const run = async (fn: () => Promise<unknown>, ok: string) => {
    setBusy(true);
    try {
      await fn();
      toast.success(ok);
      setDialog(null);
    } catch (err) {
      toast.error(errorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  const reason = closedReasonLabel(m.closedReason);
  const proposalAt = m.proposedStartAt;

  return (
    <div className="space-y-4">
      <Link href="/dashboard/meetings" className="-ml-2 inline-flex min-h-11 items-center gap-2 rounded-full px-3 text-sm text-muted transition hover:bg-ivory/6 hover:text-ivory">
        <ArrowLeft className="size-4" /> All meetings
      </Link>

      <Card className="flex items-center gap-4">
        <div className="relative size-16 shrink-0 overflow-hidden rounded-2xl ring-1 ring-gold/25">
          <ProfilePhoto src={m.profile.thumbnailUrl} name={m.profile.displayName} sizes="64px" className="size-full object-cover" />
        </div>
        <div className="min-w-0 flex-1">
          <p className="text-xs text-muted">Meeting with</p>
          <h1 className="truncate font-display text-2xl">{m.profile.displayName}</h1>
          <MeetingStatusPill status={m.status} className="mt-1.5" />
        </div>
      </Card>

      <p className="flex items-start gap-2 rounded-2xl bg-ivory/[0.04] px-4 py-3 text-sm leading-relaxed text-ivory/85 ring-1 ring-line" role="status">
        <Info className="mt-0.5 size-4 shrink-0 text-gold" aria-hidden />
        <span>
          {memberStatusHint(m.status)}
          {reason && m.status !== "cancelled_by_subscriber" && <span className="block text-xs text-muted">{reason}</span>}
          {m.deadlineAt && <span className="block text-xs text-muted">Waiting for an answer until {formatMeetingTime(m.deadlineAt, m.timezone)}.</span>}
        </span>
      </p>

      {m.canRespondToProposal && proposalAt && (
        <Card className="ring-1 ring-rose/40">
          <h2 className="flex items-center gap-2 font-display text-xl">
            <CalendarClock className="size-5 text-[#ff8db6]" aria-hidden /> A new time was suggested
          </h2>
          <MeetingTime at={proposalAt} end={m.proposedEndAt} timeZone={m.timezone} className="mt-3" />
          {m.ownerNote && <p className="mt-3 whitespace-pre-line break-words rounded-xl bg-ivory/[0.04] p-3 text-sm text-ivory/85 ring-1 ring-line">“{m.ownerNote}”</p>}
          <p className="mt-3 text-xs text-muted">The meeting is only confirmed once you accept this time.</p>
          <div className="mt-4 flex flex-col gap-2 sm:flex-row">
            <Button className="sm:flex-1" onClick={() => setDialog("accept")}>
              Accept new time
            </Button>
            <Button variant="secondary" className="sm:flex-1" onClick={() => setDialog("reject")}>
              Decline
            </Button>
          </div>
        </Card>
      )}

      {m.status === "confirmed" && m.confirmedStartAt && (
        <Card className="ring-1 ring-success/30">
          <h2 className="font-display text-xl">Your meeting</h2>
          <MeetingTime at={m.confirmedStartAt} end={m.confirmedEndAt} timeZone={m.timezone} className="mt-3" />
          <dl className="mt-4 grid gap-3 text-sm sm:grid-cols-2">
            <div>
              <dt className="text-[11px] font-semibold uppercase tracking-[0.14em] text-muted">Type</dt>
              <dd className="mt-1">{MEETING_TYPE_LABEL[m.meetingType]}</dd>
            </div>
            {m.venueNote && (
              <div>
                <dt className="text-[11px] font-semibold uppercase tracking-[0.14em] text-muted">Your suggested place</dt>
                <dd className="mt-1 break-words">{m.venueNote}</dd>
              </div>
            )}
            {m.ownerNote && (
              <div className="sm:col-span-2">
                <dt className="text-[11px] font-semibold uppercase tracking-[0.14em] text-muted">Their note</dt>
                <dd className="mt-1 whitespace-pre-line break-words">{m.ownerNote}</dd>
              </div>
            )}
          </dl>
          <p className="mt-4 text-xs leading-relaxed text-muted">
            Contact details are never shared through meeting requests. If your membership has unlocked this profile’s contact details, you’ll find them{" "}
            <Link href={`/profiles/${m.profile._id}`} className="text-ivory underline-offset-2 hover:underline">
              on the profile
            </Link>
            .
          </p>
          <p className="mt-3 flex items-start gap-2 rounded-xl bg-success/[0.06] p-3 text-xs leading-relaxed text-ivory/80 ring-1 ring-success/20">
            <ShieldCheck className="mt-0.5 size-3.5 shrink-0 text-success" aria-hidden />
            <span>
              Meet somewhere public, arrange your own transport, tell someone you trust where you’ll be, and never send money.{" "}
              <Link href="/safety" className="text-ivory underline-offset-2 hover:underline">
                Safety tips
              </Link>
            </span>
          </p>
        </Card>
      )}

      <Card>
        <h2 className="font-display text-xl">Your request</h2>
        <dl className="mt-3 divide-y divide-line text-sm">
          <div className="py-3">
            <dt className="text-[11px] font-semibold uppercase tracking-[0.14em] text-muted">Requested time</dt>
            <dd className="mt-1">
              <MeetingTime at={m.requestedStartAt} end={m.requestedEndAt} timeZone={m.timezone} size="sm" />
            </dd>
          </div>
          <div className="py-3">
            <dt className="text-[11px] font-semibold uppercase tracking-[0.14em] text-muted">Meeting type</dt>
            <dd className="mt-1">{MEETING_TYPE_LABEL[m.meetingType]}</dd>
          </div>
          {m.venueNote && m.status !== "confirmed" && (
            <div className="py-3">
              <dt className="text-[11px] font-semibold uppercase tracking-[0.14em] text-muted">Suggested place</dt>
              <dd className="mt-1 break-words">{m.venueNote}</dd>
            </div>
          )}
          {m.optionalMessage && (
            <div className="py-3">
              <dt className="text-[11px] font-semibold uppercase tracking-[0.14em] text-muted">Your message</dt>
              <dd className="mt-1 whitespace-pre-line break-words text-ivory/85">{m.optionalMessage}</dd>
            </div>
          )}
        </dl>
      </Card>

      {m.history.length > 0 && (
        <Card>
          <h2 className="font-display text-xl">History</h2>
          <ol className="mt-3 space-y-3 border-l border-line pl-4">
            {m.history.map((h, i) => (
              <li key={`${h.action}-${h.at}-${i}`} className="relative text-sm">
                <span className="absolute -left-[21px] top-1.5 size-2 rounded-full bg-gold/70" aria-hidden />
                <span className="text-ivory/90">{historyLabel(h.action)}</span>
                <span className="ml-2 inline-flex items-center gap-1 text-xs text-muted">
                  <Clock className="size-3" aria-hidden /> {formatMeetingTime(h.at, m.timezone)}
                </span>
              </li>
            ))}
          </ol>
        </Card>
      )}

      {m.canCancel && (
        <div className="flex justify-end">
          <Button variant="danger" onClick={() => setDialog("cancel")}>
            Cancel request
          </Button>
        </div>
      )}

      <ConfirmDialog
        open={dialog === "cancel"}
        onOpenChange={(o) => !o && setDialog(null)}
        title="Cancel this meeting request?"
        description={m.status === "confirmed" ? "The meeting will be cancelled and the other person will be told. This can't be undone." : "Your request will be withdrawn. This can't be undone."}
        confirmLabel="Cancel request"
        tone="danger"
        loading={busy}
        onConfirm={() => run(() => cancel({ requestId }), "Meeting request cancelled")}
      />
      <ConfirmDialog
        open={dialog === "accept"}
        onOpenChange={(o) => !o && setDialog(null)}
        title="Accept the suggested time?"
        description={proposalAt ? `Your meeting will be confirmed for ${formatMeetingTime(proposalAt, m.timezone)}.` : undefined}
        confirmLabel="Confirm meeting"
        loading={busy}
        onConfirm={() => run(() => respond({ requestId, accept: true }), "Meeting confirmed")}
      />
      <ConfirmDialog
        open={dialog === "reject"}
        onOpenChange={(o) => !o && setDialog(null)}
        title="Decline the suggested time?"
        description="This closes the request. You can send a new request later."
        confirmLabel="Decline"
        tone="danger"
        loading={busy}
        onConfirm={() => run(() => respond({ requestId, accept: false }), "Suggested time declined")}
      />
    </div>
  );
}
