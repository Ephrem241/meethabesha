"use client";

import { useMutation, useQuery } from "convex/react";
import { CalendarClock, Gem, Receipt, RefreshCcw } from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/ui/dialog";
import { Card, EmptyState, PageHeader, Skeleton } from "@/components/ui/misc";
import { StatusBadge } from "@/components/ui/status-badge";
import { api } from "@/convex/_generated/api";
import { errorMessage } from "@/lib/errors";
import { formatDate, formatDateTime, formatMoney, humanize } from "@/lib/utils";

export default function SubscriptionPage() {
  const data = useQuery(api.subscriptions.mine, {});
  const payments = useQuery(api.payments.myPayments, {});
  const unlocks = useQuery(api.unlocks.myUnlocks, {});
  const cancel = useMutation(api.subscriptions.cancelMine);
  const [confirm, setConfirm] = useState(false);
  const [busy, setBusy] = useState(false);

  if (data === undefined) return <Skeleton className="h-72" />;
  const cur = data.current;
  const pct = cur && cur.totalCredits ? Math.round((cur.usedCredits / cur.totalCredits) * 100) : 0;

  return (
    <>
      <PageHeader eyebrow="Billing" title="Subscription" />
      {cur ? (
        <Card>
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div>
              <div className="flex items-center gap-2"><h2 className="font-display text-3xl">{cur.planName}</h2><StatusBadge status={cur.status} /></div>
              <p className="mt-1 text-sm text-muted">Started {formatDate(cur.startDate)}</p>
            </div>
            <Button asChild variant="secondary" size="sm"><Link href="/plans"><RefreshCcw /> Renew or change</Link></Button>
          </div>
          <div className="mt-6">
            <div className="flex items-end justify-between text-sm">
              <span className="text-muted">Contact credits</span>
              <span><strong className="font-display text-2xl">{cur.remainingCredits}</strong> <span className="text-muted">remaining</span></span>
            </div>
            <div className="mt-2 h-2.5 overflow-hidden rounded-full bg-ivory/8" role="progressbar" aria-valuenow={cur.usedCredits} aria-valuemin={0} aria-valuemax={cur.totalCredits} aria-label="Credits used">
              <div className="h-full rounded-full bg-gradient-to-r from-rose to-gold" style={{ width: `${pct}%` }} />
            </div>
            <div className="mt-2 flex justify-between text-xs text-muted"><span>{cur.usedCredits} used</span><span>{cur.totalCredits} total</span></div>
          </div>
          <dl className="mt-6 grid gap-3 sm:grid-cols-3">
            {[
              ["Current period", `${formatDate(cur.currentPeriodStart)} – ${formatDate(cur.currentPeriodEnd)}`],
              ["Renewal date", formatDate(cur.renewalDate)],
              ["Expires", formatDateTime(cur.currentPeriodEnd)],
            ].map(([k, v]) => (
              <div key={k} className="rounded-xl bg-midnight/40 p-3.5 ring-1 ring-line">
                <dt className="text-xs text-muted">{k}</dt>
                <dd className="mt-1 text-sm font-medium">{v}</dd>
              </div>
            ))}
          </dl>
          <p className="mt-5 flex gap-2 text-xs text-muted">
            <CalendarClock className="size-4 shrink-0" />
            Plans don&apos;t auto-charge. Renew from the plans page before your end date to keep unlocking — renewing starts a fresh period with a full credit allowance.
          </p>
          <div className="mt-5 border-t border-line pt-5">
            <Button variant="danger" size="sm" onClick={() => setConfirm(true)}>Cancel subscription</Button>
          </div>
        </Card>
      ) : (
        <EmptyState icon={<Gem />} title="No active subscription" description="Choose a plan to start unlocking contacts." action={<Button asChild><Link href="/plans">View plans</Link></Button>} />
      )}

      <h2 className="mb-3 mt-10 font-display text-2xl">Payment history</h2>
      {payments === undefined ? <Skeleton className="h-32" /> : payments.length === 0 ? (
        <p className="text-sm text-muted">No payments yet.</p>
      ) : (
        <div className="surface divide-y divide-line overflow-hidden">
          {payments.map((p) => (
            <div key={p._id} className="flex flex-wrap items-center justify-between gap-3 p-4">
              <div className="flex items-center gap-3">
                <Receipt className="size-5 text-muted" />
                <div>
                  <div className="text-sm font-medium">{p.planName} · {humanize(p.purpose)}</div>
                  <div className="text-xs text-muted">{formatDateTime(p.createdAt)} · {p.reference.slice(-10)}</div>
                  {p.failureReason === "proof_rejected" && p.reviewNote && <div className="mt-1 text-xs text-error">Not confirmed: {p.reviewNote}</div>}
                </div>
              </div>
              <div className="flex items-center gap-3">
                <span className="text-sm">{formatMoney(p.amount, p.currency)}</span>
                {p.status === "pending" && p.provider === "manual" ? (
                  <Link href={`/checkout/${encodeURIComponent(p.reference)}`} className="text-xs font-medium text-gold hover:underline">
                    {p.awaitingReview ? "Awaiting approval" : "Upload receipt"} →
                  </Link>
                ) : (
                  <StatusBadge status={p.status} />
                )}
              </div>
            </div>
          ))}
        </div>
      )}

      <h2 className="mb-3 mt-10 font-display text-2xl">Subscription history</h2>
      {data.history.length === 0 ? <p className="text-sm text-muted">No subscriptions yet.</p> : (
        <div className="surface divide-y divide-line overflow-hidden">
          {data.history.map((s) => (
            <div key={s._id} className="flex flex-wrap items-center justify-between gap-2 p-4 text-sm">
              <span className="font-medium">{s.planName}</span>
              <span className="text-muted">{formatDate(s.currentPeriodStart)} – {formatDate(s.currentPeriodEnd)}</span>
              <StatusBadge status={s.status} />
            </div>
          ))}
        </div>
      )}

      <div className="mt-10 flex items-center justify-between">
        <h2 className="font-display text-2xl">Previously unlocked</h2>
        <Link href="/account/unlocked" className="text-sm text-gold hover:underline">See all</Link>
      </div>
      <p className="mt-1 text-sm text-muted">{unlocks?.length ?? 0} profile{unlocks?.length === 1 ? "" : "s"} unlocked in total.</p>

      <ConfirmDialog
        open={confirm}
        onOpenChange={setConfirm}
        title="Cancel your subscription?"
        description={cur ? `Cancellation is immediate. Your remaining ${cur.remainingCredits} credit${cur.remainingCredits === 1 ? "" : "s"} will be forfeited and payments are not automatically refunded. Contacts you already unlocked stay available.` : ""}
        confirmLabel="Cancel subscription"
        tone="danger"
        loading={busy}
        onConfirm={async () => {
          if (!cur) return;
          setBusy(true);
          try {
            await cancel({ subscriptionId: cur._id });
            toast.success("Subscription cancelled");
            setConfirm(false);
          } catch (err) {
            toast.error(errorMessage(err));
          } finally {
            setBusy(false);
          }
        }}
      />
    </>
  );
}
