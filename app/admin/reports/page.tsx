"use client";

import { useMutation, useQuery } from "convex/react";
import Link from "next/link";
import { useState } from "react";
import { toast } from "sonner";
import { SourceBadge } from "@/components/admin/source-badge";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent } from "@/components/ui/dialog";
import { Field, Select, Textarea } from "@/components/ui/input";
import { Badge, EmptyState, PageHeader, Skeleton } from "@/components/ui/misc";
import { StatusBadge } from "@/components/ui/status-badge";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { errorMessage } from "@/lib/errors";
import { cn, formatDateTime, humanize } from "@/lib/utils";
import { Flag } from "lucide-react";

type RS = "open" | "reviewing" | "resolved" | "dismissed";
type Target = { kind: "report"; id: Id<"reports">; status: RS; note: string; hide: boolean } | { kind: "request"; id: Id<"removalRequests">; status: RS; note: string };

export default function ModerationPage() {
  const [status, setStatus] = useState<RS>("open");
  const [tab, setTab] = useState<"reports" | "requests">("reports");
  const data = useQuery(api.reports.adminQueue, { status });
  const resolveReport = useMutation(api.reports.resolveReport);
  const resolveRequest = useMutation(api.reports.resolveRemovalRequest);
  const [target, setTarget] = useState<Target | null>(null);
  const [busy, setBusy] = useState(false);

  return (
    <>
      <PageHeader
        eyebrow="Safety"
        title="Moderation queue"
        description="Member reports (website, Telegram bot and Mini App) and correction/removal requests from people featured on profiles."
        actions={<Button asChild variant="secondary" size="sm"><Link href="/admin/telegram?tab=safety">AI matchmaker flags</Link></Button>}
      />
      <div className="mb-4 flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
        <div className="no-scrollbar inline-flex max-w-full overflow-x-auto rounded-full bg-plum p-1 ring-1 ring-line" role="tablist">
          {([["reports", "Reports", data?.reports.length], ["requests", "Removal requests", data?.removalRequests.length]] as const).map(([k, label, n]) => (
            <button key={k} role="tab" aria-selected={tab === k} onClick={() => setTab(k)} className={cn("rounded-full px-4 py-2 text-sm", tab === k ? "bg-rose" : "text-muted")}>{label}{n !== undefined && ` (${n})`}</button>
          ))}
        </div>
        <Select value={status} onChange={(e) => setStatus(e.target.value as RS)} className="sm:w-44" aria-label="Filter by status">
          <option value="open">Open</option><option value="reviewing">Reviewing</option><option value="resolved">Resolved</option><option value="dismissed">Dismissed</option>
        </Select>
      </div>
      {data === undefined ? <Skeleton className="h-64" /> : tab === "reports" ? (
        data.reports.length === 0 ? <EmptyState icon={<Flag />} title="Queue is clear" description={`No ${status} reports.`} /> : (
          <div className="space-y-3">
            {data.reports.map((r) => (
              <div key={r._id} className="surface p-4 sm:p-5">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <div className="flex flex-wrap items-center gap-2">
                      <Badge tone={r.reason === "underage_concern" || r.reason === "no_consent" ? "error" : "neutral"}>{humanize(r.reason)}</Badge>
                      <Link href={`/admin/profiles/${r.profileId}`} className="font-medium hover:text-gold">{r.profileName}</Link>
                      {r.profileStatus && <StatusBadge status={r.profileStatus} />}
                      <SourceBadge source={r.source} />
                    </div>
                    <p className="mt-1 break-all text-xs text-muted">by {r.reporterEmail} · {formatDateTime(r.createdAt)}</p>
                  </div>
                  <Button size="sm" variant="secondary" onClick={() => setTarget({ kind: "report", id: r._id, status: r.status === "open" ? "reviewing" : r.status, note: r.resolutionNote, hide: false })}>Review</Button>
                </div>
                {r.description && <p className="mt-3 whitespace-pre-line text-sm text-ivory/85">{r.description}</p>}
                {r.resolutionNote && <p className="mt-2 text-xs text-muted">Note: {r.resolutionNote}</p>}
              </div>
            ))}
          </div>
        )
      ) : data.removalRequests.length === 0 ? <EmptyState icon={<Flag />} title="No requests" description={`No ${status} removal requests.`} /> : (
        <div className="space-y-3">
          {data.removalRequests.map((r) => (
            <div key={r._id} className="surface p-4 sm:p-5">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <div className="flex flex-wrap items-center gap-2">
                    <Badge tone={r.requestType === "consent_revocation" ? "error" : "gold"}>{humanize(r.requestType)}</Badge>
                    {r.profileId ? <Link href={`/admin/profiles/${r.profileId}`} className="font-medium hover:text-gold">Open matched profile</Link> : <span className="text-sm text-muted">Ref: {r.profileReference}</span>}
                  </div>
                  <p className="mt-1 break-all text-xs text-muted">{r.requesterName} · {r.requesterContact} · {formatDateTime(r.createdAt)}</p>
                </div>
                <Button size="sm" variant="secondary" onClick={() => setTarget({ kind: "request", id: r._id, status: r.status === "open" ? "reviewing" : r.status, note: r.resolutionNote })}>Review</Button>
              </div>
              <p className="mt-3 whitespace-pre-line text-sm text-ivory/85">{r.details}</p>
              {r.requestType === "consent_revocation" && <p className="mt-2 text-xs text-warning">To act on this, open the profile and set consent to Revoked — that hides the profile and stops contact sharing immediately.</p>}
            </div>
          ))}
        </div>
      )}

      <Dialog open={!!target} onOpenChange={(o) => !o && setTarget(null)}>
        <DialogContent title={target?.kind === "report" ? "Review report" : "Review removal request"}>
          {target && (
            <form className="space-y-4" onSubmit={async (e) => {
              e.preventDefault();
              setBusy(true);
              try {
                if (target.kind === "report") await resolveReport({ reportId: target.id, status: target.status, note: target.note, hideProfile: target.hide });
                else await resolveRequest({ requestId: target.id, status: target.status, note: target.note });
                toast.success("Updated");
                setTarget(null);
              } catch (err) { toast.error(errorMessage(err)); } finally { setBusy(false); }
            }}>
              <Field label="Status" htmlFor="m-status">
                <Select id="m-status" value={target.status} onChange={(e) => setTarget({ ...target, status: e.target.value as RS })}>
                  <option value="open">Open</option><option value="reviewing">Reviewing</option><option value="resolved">Resolved</option><option value="dismissed">Dismissed</option>
                </Select>
              </Field>
              <Field label="Resolution note" htmlFor="m-note"><Textarea id="m-note" maxLength={1000} value={target.note} onChange={(e) => setTarget({ ...target, note: e.target.value })} /></Field>
              {target.kind === "report" && (
                <label className="flex items-center gap-3 text-sm"><input type="checkbox" className="size-4 accent-[#c82d69]" checked={target.hide} onChange={(e) => setTarget({ ...target, hide: e.target.checked })} /> Hide the profile from customers now</label>
              )}
              <Button type="submit" className="w-full" loading={busy}>Save</Button>
            </form>
          )}
        </DialogContent>
      </Dialog>
    </>
  );
}
