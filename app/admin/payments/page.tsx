"use client";

import { useAction, useMutation, useQuery } from "@/lib/rpc/react";
import type { FunctionReturnType } from "convex/server";
import { AlertTriangle, CheckCircle2, Eye, Search, XCircle } from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import { toast } from "sonner";
import { FilterBar, Table, TableSkeleton, Td } from "@/components/admin/table";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent } from "@/components/ui/dialog";
import { Field, Input, Select, Textarea } from "@/components/ui/input";
import { PageHeader, Skeleton } from "@/components/ui/misc";
import { StatusBadge } from "@/components/ui/status-badge";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { useViewer } from "@/hooks/use-viewer";
import { errorMessage } from "@/lib/errors";
import { cn, formatDateTime, formatMoney, humanize } from "@/lib/utils";

type P = "pending" | "success" | "failed" | "cancelled" | "refund_pending" | "refunded";
type Filter = P | "review" | "";
type Row = FunctionReturnType<typeof api.payments.adminList>[number];

export default function AdminPaymentsPage() {
  const [filter, setFilter] = useState<Filter>("review");
  const [search, setSearch] = useState("");
  const rows = useQuery(api.payments.adminList, {
    needsReview: filter === "review" || undefined,
    status: filter && filter !== "review" ? filter : undefined,
    search: search || undefined,
  });
  const setRefund = useMutation(api.payments.setRefundStatus);
  const { viewer } = useViewer();
  const canManage = viewer?.permissions.includes("payments.manage");
  const canReview = viewer?.permissions.includes("payments.review");
  const [busy, setBusy] = useState<string | null>(null);
  const [reviewing, setReviewing] = useState<Row | null>(null);
  const [refund, setRefundTarget] = useState<{ id: Id<"payments">; ref: string; status: "refund_pending" | "refunded"; note: string } | null>(null);
  const [starsRefund, setStarsRefund] = useState<{ id: Id<"payments">; ref: string; note: string } | null>(null);
  const refundStars = useAction(api.telegramPayments.refundStars);

  return (
    <>
      <PageHeader eyebrow="Billing" title="Payments" description="Customers pay into your payment accounts and send a receipt, on the website or in the Telegram bot; a plan activates only when staff approve it here. Telegram Stars payments are confirmed automatically by Telegram's verified webhook." />
      <FilterBar>
        <div className="relative sm:w-80">
          <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted" />
          <Input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Payment code, transaction ID or email" className="pl-9" aria-label="Search payments" />
        </div>
        <Select value={filter} onChange={(e) => setFilter(e.target.value as Filter)} className="sm:w-52" aria-label="Filter by status">
          <option value="review">Awaiting review</option>
          <option value="">All statuses</option>
          {(["pending", "success", "failed", "cancelled", "refund_pending", "refunded"] as const).map((s) => <option key={s} value={s}>{humanize(s)}</option>)}
        </Select>
      </FilterBar>
      {rows === undefined ? <TableSkeleton /> : (
        <Table head={["Created", "Customer", "Plan", "Amount", "Status", "Code / transaction ID", ""]} empty={rows.length === 0}>
          {rows.map((p) => (
            <tr key={p._id}>
              <Td className="text-muted">{formatDateTime(p.createdAt)}</Td>
              <Td><Link href={`/admin/customers/${p.userId}`} className="hover:text-gold">{p.customerEmail ?? "(closed)"}</Link></Td>
              <Td>
                {p.planName} <span className="text-xs text-muted">· {p.purpose}</span>
                <div className="mt-1 text-xs text-muted">{p.provider === "telegram_stars" ? "Telegram Stars" : "Bank / Telebirr"}</div>
              </Td>
              <Td>{formatMoney(p.amount, p.currency)}</Td>
              <Td>
                {p.awaitingReview ? <StatusBadge status="awaiting_review" /> : <StatusBadge status={p.status} />}
                {p.status === "pending" && !p.awaitingReview && <div className="mt-1 text-xs text-muted">No receipt yet</div>}
                {p.failureReason && <div className="mt-1 text-xs text-muted">{humanize(p.failureReason)}</div>}
                {p.reviewNote && <div className="mt-1 max-w-48 truncate text-xs text-muted" title={p.reviewNote}>{p.reviewNote}</div>}
                {p.refundNote && <div className="mt-1 max-w-48 truncate text-xs text-muted" title={p.refundNote}>{p.refundNote}</div>}
              </Td>
              <Td className="text-xs text-muted">
                <div className="font-mono text-ivory/90">{p.reference}</div>
                {p.payerTransactionRef && <div className="font-mono">{p.payerTransactionRef}</div>}
                {p.paidTo && <div>{p.paidTo.label}</div>}
              </Td>
              <Td>
                <div className="flex gap-1.5">
                  {p.awaitingReview && canReview && (
                    <Button size="sm" onClick={() => setReviewing(p)}><Eye /> Review</Button>
                  )}
                  {!p.awaitingReview && p.payerTransactionRef && (
                    <Button size="sm" variant="ghost" onClick={() => setReviewing(p)}><Eye /> Receipt</Button>
                  )}
                  {canManage && p.provider === "telegram_stars" && (p.status === "success" || p.status === "refund_pending") && p.telegramChargeId && (
                    <Button size="sm" variant="ghost" onClick={() => setStarsRefund({ id: p._id, ref: p.reference, note: "" })}>Refund Stars…</Button>
                  )}
                  {canManage && p.provider !== "telegram_stars" && (p.status === "success" || p.status === "refund_pending") && (
                    <Button size="sm" variant="ghost" onClick={() => setRefundTarget({ id: p._id, ref: p.reference, status: p.status === "success" ? "refund_pending" : "refunded", note: "" })}>Refund…</Button>
                  )}
                </div>
              </Td>
            </tr>
          ))}
        </Table>
      )}

      <ReviewDialog payment={reviewing} canReview={!!canReview} onClose={() => setReviewing(null)} />

      <Dialog open={!!starsRefund} onOpenChange={(o) => !o && setStarsRefund(null)}>
        <DialogContent title="Refund Telegram Stars" description="The Stars are returned to the customer through Telegram, and the membership this payment activated is cancelled.">
          {starsRefund && (
            <form className="space-y-4" onSubmit={async (e) => {
              e.preventDefault();
              setBusy("stars");
              try { await refundStars({ paymentId: starsRefund.id, note: starsRefund.note }); toast.success("Stars refunded"); setStarsRefund(null); } catch (err) { toast.error(errorMessage(err)); } finally { setBusy(null); }
            }}>
              <p className="font-mono text-xs text-muted">{starsRefund.ref}</p>
              <Field label="Note" htmlFor="sr-note"><Textarea id="sr-note" required minLength={3} value={starsRefund.note} onChange={(e) => setStarsRefund({ ...starsRefund, note: e.target.value })} placeholder="Reason for the refund" /></Field>
              <Button type="submit" variant="danger" className="w-full" loading={busy === "stars"}>Refund through Telegram</Button>
            </form>
          )}
        </DialogContent>
      </Dialog>

      <Dialog open={!!refund} onOpenChange={(o) => !o && setRefundTarget(null)}>
        <DialogContent title="Record refund status" description="Send the money back to the customer, then record it here. Marking a payment refunded cancels the subscription it activated.">
          {refund && (
            <form className="space-y-4" onSubmit={async (e) => {
              e.preventDefault();
              setBusy("refund");
              try { await setRefund({ paymentId: refund.id, status: refund.status, note: refund.note }); toast.success("Refund status saved"); setRefundTarget(null); } catch (err) { toast.error(errorMessage(err)); } finally { setBusy(null); }
            }}>
              <p className="font-mono text-xs text-muted">{refund.ref}</p>
              <Field label="Status" htmlFor="rf-status">
                <Select id="rf-status" value={refund.status} onChange={(e) => setRefundTarget({ ...refund, status: e.target.value as "refund_pending" | "refunded" })}>
                  <option value="refund_pending">Refund pending</option>
                  <option value="refunded">Refunded</option>
                </Select>
              </Field>
              <Field label="Note" htmlFor="rf-note"><Textarea id="rf-note" required minLength={3} value={refund.note} onChange={(e) => setRefundTarget({ ...refund, note: e.target.value })} placeholder="Reason and how the money was returned" /></Field>
              <Button type="submit" className="w-full" loading={busy === "refund"}>Save</Button>
            </form>
          )}
        </DialogContent>
      </Dialog>
    </>
  );
}

function ReviewDialog({ payment, canReview, onClose }: { payment: Row | null; canReview: boolean; onClose: () => void }) {
  const proof = useQuery(api.payments.adminProof, payment && canReview ? { paymentId: payment._id } : "skip");
  const approve = useMutation(api.payments.approve);
  const reject = useMutation(api.payments.reject);
  const [mode, setMode] = useState<"view" | "reject">("view");
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState<"approve" | "reject" | null>(null);

  const close = () => {
    setMode("view");
    setReason("");
    onClose();
  };

  const run = async (kind: "approve" | "reject") => {
    if (!payment) return;
    setBusy(kind);
    try {
      if (kind === "approve") {
        await approve({ paymentId: payment._id });
        toast.success("Payment approved — the plan is now active");
      } else {
        await reject({ paymentId: payment._id, reason });
        toast.success("Payment rejected — the customer can see the reason");
      }
      close();
    } catch (err) {
      toast.error(errorMessage(err));
    } finally {
      setBusy(null);
    }
  };

  return (
    <Dialog open={!!payment} onOpenChange={(o) => !o && !busy && close()}>
      <DialogContent title={payment?.awaitingReview ? "Review payment" : "Payment receipt"} className="sm:max-w-lg" description="Check that the money arrived in your account with this transaction ID before approving.">
        {payment && (
          <div className="space-y-4">
            {proof === undefined ? (
              <Skeleton className="h-64" />
            ) : proof?.proofUrl ? (
              <a href={proof.proofUrl} target="_blank" rel="noreferrer" className="block overflow-hidden rounded-xl bg-midnight/40 ring-1 ring-line" title="Open full size">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={proof.proofUrl} alt="Payment receipt" className="max-h-80 w-full object-contain" />
              </a>
            ) : (
              <p className="text-sm text-muted">No receipt image.</p>
            )}

            {proof && proof.duplicates.length > 0 && (
              <div className="flex gap-2 rounded-xl bg-warning/10 p-3 text-xs text-warning ring-1 ring-warning/30">
                <AlertTriangle className="size-4 shrink-0" />
                <div>
                  This transaction ID was also used on:
                  <ul className="mt-1 space-y-0.5">
                    {proof.duplicates.map((d) => <li key={d.reference} className="font-mono">{d.reference} · {humanize(d.status)} · {d.customerEmail ?? "?"}</li>)}
                  </ul>
                </div>
              </div>
            )}

            <dl className="space-y-1.5 rounded-xl bg-midnight/40 p-4 text-sm ring-1 ring-line">
              <Item k="Customer" v={payment.customerEmail ?? "(closed)"} />
              <Item k="Plan" v={`${payment.planName} · ${payment.purpose}`} />
              <Item k="Expected amount" v={formatMoney(payment.amount, payment.currency)} strong />
              <Item k="Paid to" v={payment.paidTo ? `${payment.paidTo.label} · ${payment.paidTo.accountNumber}` : "—"} />
              <Item k="Transaction ID" v={payment.payerTransactionRef ?? "—"} mono />
              <Item k="Payment code" v={payment.reference} mono />
              {payment.payerName && <Item k="Sender name" v={payment.payerName} />}
              {payment.proofSubmittedAt && <Item k="Submitted" v={formatDateTime(payment.proofSubmittedAt)} />}
              {payment.reviewerEmail && <Item k="Reviewed by" v={`${payment.reviewerEmail} · ${formatDateTime(payment.reviewedAt)}`} />}
            </dl>

            {payment.awaitingReview && canReview && (mode === "view" ? (
              <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
                <Button variant="danger" onClick={() => setMode("reject")} disabled={!!busy}><XCircle /> Reject</Button>
                <Button onClick={() => run("approve")} loading={busy === "approve"}><CheckCircle2 /> Approve & activate</Button>
              </div>
            ) : (
              <form className="space-y-3" onSubmit={(e) => { e.preventDefault(); run("reject"); }}>
                <Field label="Reason (shown to the customer)" htmlFor="rv-reason">
                  <Textarea id="rv-reason" required minLength={3} maxLength={500} value={reason} onChange={(e) => setReason(e.target.value)} placeholder="e.g. We couldn't find this transaction in our account. Please check the transaction ID." />
                </Field>
                <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
                  <Button type="button" variant="ghost" onClick={() => setMode("view")} disabled={!!busy}>Back</Button>
                  <Button type="submit" variant="danger" loading={busy === "reject"}>Reject payment</Button>
                </div>
              </form>
            ))}
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}

function Item({ k, v, mono, strong }: { k: string; v: string; mono?: boolean; strong?: boolean }) {
  return (
    <div className="flex justify-between gap-4">
      <dt className="shrink-0 text-muted">{k}</dt>
      <dd className={cn("min-w-0 break-all text-right", mono ? "font-mono" : strong ? "font-semibold" : "")}>{v}</dd>
    </div>
  );
}
