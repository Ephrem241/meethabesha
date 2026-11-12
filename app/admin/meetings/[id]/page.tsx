"use client";

import { useMutation, useQuery } from "convex/react";
import { ArrowLeft, Copy, Link2, RefreshCw, Send } from "lucide-react";
import Link from "next/link";
import { useParams } from "next/navigation";
import { useState } from "react";
import { toast } from "sonner";
import { Table, Td } from "@/components/admin/table";
import { MEETING_TYPE_LABEL } from "@/components/meetings/meeting-status";
import { MeetingTime } from "@/components/meetings/meeting-time";
import { Button } from "@/components/ui/button";
import { ConfirmDialog, Dialog, DialogContent } from "@/components/ui/dialog";
import { Field, Textarea } from "@/components/ui/input";
import { Card, EmptyState, PageHeader, Skeleton } from "@/components/ui/misc";
import { StatusBadge } from "@/components/ui/status-badge";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { formatMeetingTime } from "@/convex/lib/meetings/time";
import { errorMessage } from "@/lib/errors";
import { formatDateTime, humanize } from "@/lib/utils";

type DialogKind = "cancel" | "revoke" | "no_show" | "completed" | null;

export default function AdminMeetingPage() {
  const { id } = useParams<{ id: string }>();
  const m = useQuery(api.meetingAdmin.get, { requestId: id });
  const retry = useMutation(api.meetingAdmin.retryNotification);
  const resend = useMutation(api.meetingAdmin.resendInvitations);
  const manualLink = useMutation(api.meetingAdmin.manualLink);
  const revoke = useMutation(api.meetingAdmin.revokeLinks);
  const cancel = useMutation(api.meetingAdmin.cancel);
  const outcome = useMutation(api.meetingAdmin.markOutcome);
  const [busy, setBusy] = useState<string | null>(null);
  const [dialog, setDialog] = useState<DialogKind>(null);
  const [reason, setReason] = useState("");
  const [link, setLink] = useState<{ url: string; expiresAt: number } | null>(null);

  if (m === undefined) return <Skeleton className="h-96" />;
  if (m === null) return <EmptyState title="Meeting request not found" />;

  const run = async (key: string, fn: () => Promise<unknown>, ok: string) => {
    setBusy(key);
    try {
      await fn();
      toast.success(ok);
      setDialog(null);
      setReason("");
    } catch (err) {
      toast.error(errorMessage(err));
    } finally {
      setBusy(null);
    }
  };

  const open = m.status === "pending_owner_response" || m.status === "pending_subscriber_confirmation" || m.status === "confirmed";
  const started = !!m.confirmedStartAt && m.confirmedStartAt <= Date.now();
  const canManage = m.permissions.canManage;

  return (
    <>
      <Link href="/admin/meetings" className="-ml-2 mb-3 inline-flex min-h-11 items-center gap-2 rounded-full px-3 text-sm text-muted transition hover:bg-ivory/6 hover:text-ivory">
        <ArrowLeft className="size-4" /> All meetings
      </Link>
      <PageHeader
        eyebrow={`Meeting · ${m.profile.ref}`}
        title={`${m.profile.name} ← ${m.subscriber.name ?? m.subscriber.email ?? "Member"}`}
        actions={
          <span className="flex items-center gap-2">
            <StatusBadge status={m.status} />
            {m.needsAdminAssist && m.status === "pending_owner_response" && <StatusBadge status="needs help" />}
          </span>
        }
      />
      <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_320px]">
        <div className="space-y-4">
          <Card>
            <h2 className="font-display text-xl">Request</h2>
            <dl className="mt-3 grid gap-4 text-sm sm:grid-cols-2">
              <Item label="Requested time">
                <MeetingTime at={m.requestedStartAt} end={m.requestedEndAt} timeZone={m.timezone} size="sm" />
              </Item>
              {m.proposedStartAt && (
                <Item label="Owner’s suggested time">
                  <MeetingTime at={m.proposedStartAt} end={m.proposedEndAt} timeZone={m.timezone} size="sm" />
                </Item>
              )}
              {m.confirmedStartAt && (
                <Item label="Confirmed time">
                  <MeetingTime at={m.confirmedStartAt} end={m.confirmedEndAt} timeZone={m.timezone} size="sm" />
                </Item>
              )}
              <Item label="Type">{MEETING_TYPE_LABEL[m.meetingType]}</Item>
              {m.deadlineAt && <Item label="Next deadline">{formatMeetingTime(m.deadlineAt, m.timezone)}</Item>}
              {m.closedReason && <Item label="Closed because">{humanize(m.closedReason)}</Item>}
              {m.venueNote && <Item label="Member’s suggested place">{m.venueNote}</Item>}
              {m.ownerNote && <Item label="Owner’s note">{m.ownerNote}</Item>}
              {m.optionalMessage && (
                <Item label="Member’s message" wide>
                  <span className="whitespace-pre-line break-words">{m.optionalMessage}</span>
                </Item>
              )}
            </dl>
          </Card>

          <div>
            <h2 className="mb-2 font-display text-xl">Owner notifications</h2>
            <p className="mb-3 text-xs text-muted">“Sent” means the provider accepted the message. Only WhatsApp reports “Delivered”.</p>
            <Table head={["Channel", "Kind", "Status", "Attempts", "Destination", "Last error", "Updated", ""]} empty={m.notificationRows.length === 0}>
              {m.notificationRows.map((n) => (
                <tr key={n._id}>
                  <Td className="capitalize">{n.channel}</Td>
                  <Td>{n.kind === "new_request" ? "Request" : `Update · ${humanize(n.event ?? "")}`}</Td>
                  <Td>
                    <StatusBadge status={n.status} />
                    {n.nextRetryAt && n.status === "retry_scheduled" && <span className="ml-1.5 text-xs text-muted">{formatDateTime(n.nextRetryAt)}</span>}
                  </Td>
                  <Td>{n.attempts}</Td>
                  <Td className="font-mono text-xs">{n.destination}</Td>
                  <Td truncate="md" className="text-xs text-muted">
                    {n.lastError ? humanize(n.lastError) : "—"}
                  </Td>
                  <Td className="text-xs text-muted">{formatDateTime(n.updatedAt)}</Td>
                  <Td>
                    {canManage && (n.status === "failed" || n.status === "skipped" || n.status === "retry_scheduled") && (n.kind === "update" || m.status === "pending_owner_response") ? (
                      <Button size="sm" variant="secondary" loading={busy === n._id} onClick={() => run(n._id, () => retry({ notificationId: n._id as Id<"meetingNotifications"> }), "Retry scheduled")}>
                        <RefreshCw /> Retry
                      </Button>
                    ) : null}
                  </Td>
                </tr>
              ))}
            </Table>
          </div>

          <Card>
            <h2 className="font-display text-xl">History</h2>
            <ol className="mt-3 space-y-2.5 border-l border-line pl-4 text-sm">
              {m.history.map((h) => (
                <li key={h._id} className="relative">
                  <span className="absolute -left-[21px] top-1.5 size-2 rounded-full bg-gold/70" aria-hidden />
                  <span className="font-medium">{humanize(h.action)}</span>
                  {h.toStatus && h.fromStatus && (
                    <span className="ml-1.5 text-xs text-muted">
                      {humanize(h.fromStatus)} → {humanize(h.toStatus)}
                    </span>
                  )}
                  <span className="block text-xs text-muted">
                    {formatDateTime(h.at)} · {h.actorType}
                    {h.actorName ? ` (${h.actorName})` : ""}
                    {h.metadata ? ` · ${Object.entries(h.metadata).map(([k, v]) => `${k}: ${String(v)}`).join(", ")}` : ""}
                  </span>
                </li>
              ))}
            </ol>
          </Card>
        </div>

        <aside className="space-y-4 lg:sticky lg:top-6 lg:self-start">
          {canManage && (
            <Card className="space-y-2">
              <h2 className="font-display text-lg">Actions</h2>
              {m.status === "pending_owner_response" && (
                <>
                  <Button className="w-full" variant="secondary" loading={busy === "resend"} onClick={() => run("resend", () => resend({ requestId: id }), "Invitations re-sent")}>
                    <Send /> Resend invitations
                  </Button>
                  <Button
                    className="w-full"
                    variant="secondary"
                    loading={busy === "manual"}
                    onClick={async () => {
                      setBusy("manual");
                      try {
                        setLink(await manualLink({ requestId: id }));
                      } catch (err) {
                        toast.error(errorMessage(err));
                      } finally {
                        setBusy(null);
                      }
                    }}
                  >
                    <Link2 /> Create manual link
                  </Button>
                  <p className="text-xs text-muted">For owners we can’t reach automatically: pass the link on by phone or in person. It replaces any earlier manual link.</p>
                </>
              )}
              {m.links.active > 0 && (
                <Button className="w-full" variant="secondary" onClick={() => setDialog("revoke")}>
                  Revoke response links ({m.links.active})
                </Button>
              )}
              {started && m.status === "confirmed" && (
                <div className="grid grid-cols-2 gap-2">
                  <Button variant="secondary" onClick={() => setDialog("completed")}>
                    Completed
                  </Button>
                  <Button variant="secondary" onClick={() => setDialog("no_show")}>
                    No-show
                  </Button>
                </div>
              )}
              {m.status === "completed" && (
                <Button className="w-full" variant="secondary" onClick={() => setDialog("no_show")}>
                  Mark as no-show
                </Button>
              )}
              {open && (
                <Button className="w-full" variant="danger" onClick={() => setDialog("cancel")}>
                  Cancel request
                </Button>
              )}
            </Card>
          )}
          <Card className="space-y-3 text-sm">
            <div>
              <p className="text-xs text-muted">Member</p>
              <Link href={`/admin/customers/${m.subscriber._id}`} className="font-medium text-gold hover:underline">
                {m.subscriber.name ?? "Member"}
              </Link>
              {m.subscriber.email && <p className="break-all text-xs text-muted">{m.subscriber.email}</p>}
            </div>
            <div>
              <p className="text-xs text-muted">Profile</p>
              <Link href={`/admin/profiles/${m.profile._id}#meetings`} className="font-medium text-gold hover:underline">
                {m.profile.name}
              </Link>
              <p className="font-mono text-xs text-muted">{m.profile.ref}</p>
            </div>
            <div>
              <p className="text-xs text-muted">Response links</p>
              <p className="text-xs">
                {m.links.active} active · {m.links.used} used · {m.links.revoked} revoked · {m.links.expired} expired
              </p>
            </div>
          </Card>
        </aside>
      </div>

      <Dialog open={!!link} onOpenChange={(o) => !o && setLink(null)}>
        <DialogContent title="Manual response link" description="Shown once. Pass it to the owner privately; anyone with this link can answer the request.">
          {link && (
            <>
              <p className="break-all rounded-xl bg-midnight/60 p-3 font-mono text-xs ring-1 ring-line">{link.url}</p>
              <p className="mt-2 text-xs text-muted">Works until {formatDateTime(link.expiresAt)} or until the owner answers.</p>
              <Button
                className="mt-4 w-full"
                onClick={async () => {
                  try {
                    await navigator.clipboard.writeText(link.url);
                    toast.success("Link copied");
                  } catch {
                    toast.error("Couldn’t copy. Select the link and copy it manually.");
                  }
                }}
              >
                <Copy /> Copy link
              </Button>
            </>
          )}
        </DialogContent>
      </Dialog>

      <ConfirmDialog
        open={dialog === "cancel"}
        onOpenChange={(o) => !o && setDialog(null)}
        title="Cancel this meeting request?"
        description="The member and (if reached) the owner are told it was cancelled by our team. All response links stop working."
        confirmLabel="Cancel request"
        tone="danger"
        loading={busy === "cancel"}
        onConfirm={() => (reason.trim() ? run("cancel", () => cancel({ requestId: id, reason }), "Request cancelled") : toast.error("Please give a reason."))}
      >
        <Field label="Reason (staff only)" htmlFor="cancel-reason" hint="Recorded in the audit log. Not shown to the member or owner.">
          <Textarea id="cancel-reason" rows={3} value={reason} onChange={(e) => setReason(e.target.value)} maxLength={300} />
        </Field>
      </ConfirmDialog>
      <ConfirmDialog
        open={dialog === "revoke"}
        onOpenChange={(o) => !o && setDialog(null)}
        title="Revoke response links?"
        description="Every active link for this request stops working immediately. The request itself stays as it is."
        confirmLabel="Revoke links"
        tone="danger"
        loading={busy === "revoke"}
        onConfirm={() => (reason.trim() ? run("revoke", () => revoke({ requestId: id, reason }), "Links revoked") : toast.error("Please give a reason."))}
      >
        <Field label="Reason (staff only)" htmlFor="revoke-reason">
          <Textarea id="revoke-reason" rows={2} value={reason} onChange={(e) => setReason(e.target.value)} maxLength={300} />
        </Field>
      </ConfirmDialog>
      <ConfirmDialog
        open={dialog === "completed" || dialog === "no_show"}
        onOpenChange={(o) => !o && setDialog(null)}
        title={dialog === "no_show" ? "Mark as no-show?" : "Mark as completed?"}
        confirmLabel="Confirm"
        loading={busy === "outcome"}
        onConfirm={() => dialog && dialog !== "cancel" && dialog !== "revoke" && run("outcome", () => outcome({ requestId: id, outcome: dialog }), "Outcome recorded")}
      />
    </>
  );
}

function Item({ label, children, wide }: { label: string; children: React.ReactNode; wide?: boolean }) {
  return (
    <div className={wide ? "sm:col-span-2" : undefined}>
      <dt className="text-[11px] font-semibold uppercase tracking-[0.14em] text-muted">{label}</dt>
      <dd className="mt-1">{children}</dd>
    </div>
  );
}
