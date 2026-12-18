"use client";

import { SourceBadge } from "@/components/admin/source-badge";
import { useMutation, useQuery } from "@/lib/rpc/react";
import { ArrowLeft } from "lucide-react";
import Link from "next/link";
import { useParams } from "next/navigation";
import { useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Card, Skeleton } from "@/components/ui/misc";
import { StatusBadge } from "@/components/ui/status-badge";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { useViewer } from "@/hooks/use-viewer";
import { errorMessage } from "@/lib/errors";
import { formatDate, formatDateTime, formatMoney, humanize } from "@/lib/utils";

export default function CustomerDetailPage() {
  const { id } = useParams<{ id: Id<"users"> }>();
  const data = useQuery(api.admin.customerDetail, { userId: id });
  const setStatus = useMutation(api.admin.setCustomerStatus);
  const { viewer } = useViewer();
  const canManage = viewer?.permissions.includes("customers.manage");
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);

  if (data === undefined) return <Skeleton className="h-96" />;
  if (data === null) return <p className="text-muted">Customer not found.</p>;
  const u = data.user;
  const suspended = u.status === "suspended";

  return (
    <div className="mx-auto max-w-5xl">
      <Link href="/admin/customers" className="mb-4 inline-flex items-center gap-2 text-sm text-muted hover:text-ivory"><ArrowLeft className="size-4" /> Customers</Link>
      <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
        <div>
          <h1 className="break-all font-display text-2xl sm:text-3xl">{u.name || u.email || "Closed account"}</h1>
          <p className="mt-1 break-all text-sm text-muted">{u.email} {u.username && `· username ${u.username}`} {u.phone && `· ${u.phone}`} · joined {formatDate(u.createdAt)}</p>
          <div className="mt-2 flex gap-2"><StatusBadge status={u.status} />{u.role !== "customer" && <StatusBadge status={u.role} />}</div>
          {suspended && u.suspendedReason && <p className="mt-2 text-sm text-error">Suspended: {u.suspendedReason}</p>}
        </div>
        {canManage && u.role === "customer" && u.status !== "closed" && (
          <Button variant={suspended ? "secondary" : "danger"} onClick={() => setOpen(true)}>{suspended ? "Reactivate" : "Suspend"}</Button>
        )}
      </div>

      <Card className="mt-6">
        <h2 className="font-medium">Current subscription</h2>
        {data.activeSubscription ? (
          <p className="mt-2 text-sm">{data.activeSubscription.planName} · {data.activeSubscription.remainingCredits}/{data.activeSubscription.totalCredits} credits · ends {formatDate(data.activeSubscription.currentPeriodEnd)}</p>
        ) : <p className="mt-2 text-sm text-muted">No active subscription.</p>}
        <h2 className="mt-5 font-medium">Telegram</h2>
        {data.telegram ? (
          <p className="mt-2 text-sm">
            Linked{data.telegram.username ? ` as @${data.telegram.username}` : data.telegram.firstName ? ` as ${data.telegram.firstName}` : ""} since {formatDate(data.telegram.linkedAt)}
            {data.telegram.lastSeenAt ? ` · last seen ${formatDateTime(data.telegram.lastSeenAt)}` : ""}
            {data.telegram.botBlocked ? " · has blocked the bot" : ""} · <Link href="/admin/telegram?tab=accounts" className="text-gold hover:underline">Manage</Link>
          </p>
        ) : <p className="mt-2 text-sm text-muted">Not linked.</p>}
      </Card>

      <div className="mt-5 grid gap-5 lg:grid-cols-2">
        <List title="Payments" empty={data.payments.length === 0}>
          {data.payments.map((p) => <Item key={p._id} l={<><div>{formatMoney(p.amount, p.currency)}</div><div className="font-mono text-xs text-muted">{p.reference}</div></>} r={<><span className="text-xs text-muted">{formatDateTime(p.createdAt)}</span><StatusBadge status={p.status} /></>} />)}
        </List>
        <List title="Subscriptions" empty={data.subscriptions.length === 0}>
          {data.subscriptions.map((s) => <Item key={s._id} l={s.planName} r={<><span className="text-xs text-muted">{formatDate(s.startDate)} – {formatDate(s.currentPeriodEnd)}</span><StatusBadge status={s.status} /></>} />)}
        </List>
        <List title="Unlocked contacts" empty={data.unlocks.length === 0}>
          {data.unlocks.map((x) => <Item key={x._id} l={<Link href={`/admin/profiles/${x.profileId}`} className="hover:text-gold">{x.profileName}</Link>} r={<><SourceBadge source={x.source} /><span className="text-xs text-muted">{formatDateTime(x.unlockedAt)}</span></>} />)}
        </List>
        <List title="Reports filed" empty={data.reports.length === 0}>
          {data.reports.map((r) => <Item key={r._id} l={humanize(r.reason)} r={<><span className="text-xs text-muted">{formatDate(r.createdAt)}</span><StatusBadge status={r.status} /></>} />)}
        </List>
      </div>

      <ConfirmDialog open={open} onOpenChange={setOpen} title={suspended ? "Reactivate this customer?" : "Suspend this customer?"} description={suspended ? "They'll be able to sign in and use their subscription again." : "They won't be able to unlock contacts or make purchases while suspended."} tone={suspended ? "primary" : "danger"} confirmLabel={suspended ? "Reactivate" : "Suspend"} loading={busy}
        onConfirm={async () => {
          setBusy(true);
          try { await setStatus({ userId: id, status: suspended ? "active" : "suspended", reason: reason || undefined }); toast.success("Customer updated"); setOpen(false); setReason(""); } catch (err) { toast.error(errorMessage(err)); } finally { setBusy(false); }
        }}>
        {!suspended && <Input value={reason} onChange={(e) => setReason(e.target.value)} placeholder="Reason (required)" aria-label="Reason" />}
      </ConfirmDialog>
    </div>
  );
}

function List({ title, empty, children }: { title: string; empty: boolean; children: React.ReactNode }) {
  return (
    <div className="surface overflow-hidden p-0">
      <h2 className="border-b border-line px-4 py-3 font-medium">{title}</h2>
      {empty ? <p className="p-4 text-sm text-muted">None.</p> : <div className="divide-y divide-line">{children}</div>}
    </div>
  );
}
function Item({ l, r }: { l: React.ReactNode; r: React.ReactNode }) {
  // Phones: the right side wraps under the left instead of squeezing it.
  return (
    <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1.5 px-4 py-3 text-sm">
      <div className="min-w-0 break-words [&_.font-mono]:break-all">{l}</div>
      <div className="flex shrink-0 flex-wrap items-center gap-2">{r}</div>
    </div>
  );
}
