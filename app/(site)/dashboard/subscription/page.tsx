"use client";

import { useMutation, useQuery } from "@/lib/rpc/react";
import { CalendarClock, Receipt } from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import { toast } from "sonner";
import { TierBadge } from "@/components/profile/tier-badge";
import { Button } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/ui/dialog";
import { Card, PageHeader, Skeleton } from "@/components/ui/misc";
import { StatusBadge } from "@/components/ui/status-badge";
import { api } from "@/convex/_generated/api";
import { errorMessage } from "@/lib/errors";
import { formatDate, formatDateTime, formatMoney, humanize } from "@/lib/utils";
import { MembershipCard } from "../membership-card";

export default function SubscriptionPage() {
  const data = useQuery(api.subscriptions.mine, {});
  const payments = useQuery(api.payments.myPayments, {});
  const unlocks = useQuery(api.unlocks.myUnlocks, {});
  const cancel = useMutation(api.subscriptions.cancelMine);
  const [confirm, setConfirm] = useState(false);
  const [busy, setBusy] = useState(false);

  if (data === undefined) return <Skeleton className="h-72" />;
  const cur = data.current;

  return (
    <>
      <PageHeader eyebrow="Billing" title="Membership" />
      <MembershipCard membership={cur} />
      {cur && (
        <Card className="mt-5">
          <dl className="grid gap-3 sm:grid-cols-3">
            {[
              ["Started", formatDate(cur.startDate)],
              ["Current period", `${formatDate(cur.currentPeriodStart)} – ${formatDate(cur.currentPeriodEnd)}`],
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
            Memberships don&apos;t auto-charge. Renewing the same membership early adds a full period to your current end date;
            upgrading starts the new level as soon as the payment is confirmed.
          </p>
          <div className="mt-5 border-t border-line pt-5">
            <Button variant="danger" size="sm" onClick={() => setConfirm(true)}>Cancel membership</Button>
          </div>
        </Card>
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

      <h2 className="mb-3 mt-10 font-display text-2xl">Membership history</h2>
      {data.history.length === 0 ? <p className="text-sm text-muted">No memberships yet.</p> : (
        <div className="surface divide-y divide-line overflow-hidden">
          {data.history.map((s) => (
            <div key={s._id} className="flex flex-wrap items-center justify-between gap-2 p-4 text-sm">
              <span className="flex items-center gap-2 font-medium">{s.planName} <TierBadge tier={s.tier} /></span>
              <span className="text-muted">{formatDate(s.currentPeriodStart)} – {formatDate(s.currentPeriodEnd)}</span>
              <StatusBadge status={s.status} />
            </div>
          ))}
        </div>
      )}

      <div className="mt-10 flex items-center justify-between">
        <h2 className="font-display text-2xl">Previously unlocked</h2>
        <Link href="/dashboard/unlocked-contacts" className="text-sm text-gold hover:underline">See all</Link>
      </div>
      <p className="mt-1 text-sm text-muted">{unlocks?.length ?? 0} profile{unlocks?.length === 1 ? "" : "s"} unlocked in total.</p>

      <ConfirmDialog
        open={confirm}
        onOpenChange={setConfirm}
        title="Cancel your membership?"
        description={cur ? `Cancellation is immediate. Your remaining ${cur.remainingCredits} unlock${cur.remainingCredits === 1 ? "" : "s"} will be forfeited and payments are not automatically refunded. Contacts you already unlocked stay in your history and come back when you re-subscribe.` : ""}
        confirmLabel="Cancel membership"
        tone="danger"
        loading={busy}
        onConfirm={async () => {
          if (!cur) return;
          setBusy(true);
          try {
            await cancel({ subscriptionId: cur._id });
            toast.success("Membership cancelled");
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
