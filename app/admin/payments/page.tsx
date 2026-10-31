"use client";

import { useAction, useMutation, useQuery } from "convex/react";
import { RefreshCcw, Search } from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import { toast } from "sonner";
import { FilterBar, Table, TableSkeleton, Td } from "@/components/admin/table";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent } from "@/components/ui/dialog";
import { Field, Input, Select, Textarea } from "@/components/ui/input";
import { PageHeader } from "@/components/ui/misc";
import { StatusBadge } from "@/components/ui/status-badge";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { useViewer } from "@/hooks/use-viewer";
import { errorMessage } from "@/lib/errors";
import { formatDateTime, formatMoney, humanize } from "@/lib/utils";

type P = "pending" | "success" | "failed" | "cancelled" | "refund_pending" | "refunded";

export default function AdminPaymentsPage() {
  const [status, setStatus] = useState<P | "">("");
  const [search, setSearch] = useState("");
  const rows = useQuery(api.payments.adminList, { status: status || undefined, search: search || undefined });
  const reverify = useAction(api.payments.adminReverify);
  const setRefund = useMutation(api.payments.setRefundStatus);
  const { viewer } = useViewer();
  const canManage = viewer?.permissions.includes("payments.manage");
  const [busy, setBusy] = useState<string | null>(null);
  const [refund, setRefundTarget] = useState<{ id: Id<"payments">; ref: string; status: "refund_pending" | "refunded"; note: string } | null>(null);

  return (
    <>
      <PageHeader eyebrow="Billing" title="Payments" description="Every subscription activation is tied to a payment verified server-side with the provider." />
      <FilterBar>
        <div className="relative sm:w-80">
          <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted" />
          <Input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Reference or customer email" className="pl-9" aria-label="Search payments" />
        </div>
        <Select value={status} onChange={(e) => setStatus(e.target.value as P | "")} className="sm:w-48" aria-label="Filter by status">
          <option value="">All statuses</option>
          {(["pending", "success", "failed", "cancelled", "refund_pending", "refunded"] as const).map((s) => <option key={s} value={s}>{humanize(s)}</option>)}
        </Select>
      </FilterBar>
      {rows === undefined ? <TableSkeleton /> : (
        <Table head={["Created", "Customer", "Plan", "Amount", "Status", "Provider / reference", ""]} empty={rows.length === 0}>
          {rows.map((p) => (
            <tr key={p._id}>
              <Td className="text-muted">{formatDateTime(p.createdAt)}</Td>
              <Td><Link href={`/admin/customers/${p.userId}`} className="hover:text-gold">{p.customerEmail ?? "(closed)"}</Link></Td>
              <Td>{p.planName} <span className="text-xs text-muted">· {p.purpose}</span></Td>
              <Td>{formatMoney(p.amount, p.currency)}</Td>
              <Td>
                <StatusBadge status={p.status} />
                {p.failureReason && <div className="mt-1 text-xs text-muted">{humanize(p.failureReason)}</div>}
                {p.refundNote && <div className="mt-1 max-w-48 truncate text-xs text-muted" title={p.refundNote}>{p.refundNote}</div>}
              </Td>
              <Td className="text-xs text-muted"><div>{p.provider}</div><div className="font-mono">{p.reference}</div></Td>
              <Td>
                <div className="flex gap-1.5">
                  {(p.status === "pending" || p.failureReason === "abandoned") && (
                    <Button size="sm" variant="secondary" loading={busy === p.reference} onClick={async () => {
                      setBusy(p.reference);
                      try { const r = await reverify({ reference: p.reference }); toast.success(`Provider status: ${r.status}`); } catch (err) { toast.error(errorMessage(err)); } finally { setBusy(null); }
                    }}><RefreshCcw /> Verify</Button>
                  )}
                  {canManage && (p.status === "success" || p.status === "refund_pending") && (
                    <Button size="sm" variant="ghost" onClick={() => setRefundTarget({ id: p._id, ref: p.reference, status: p.status === "success" ? "refund_pending" : "refunded", note: "" })}>Refund…</Button>
                  )}
                </div>
              </Td>
            </tr>
          ))}
        </Table>
      )}
      <Dialog open={!!refund} onOpenChange={(o) => !o && setRefundTarget(null)}>
        <DialogContent title="Record refund status" description="Issue the refund in the payment provider's dashboard, then record it here. Marking a payment refunded cancels the subscription it activated.">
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
              <Field label="Note" htmlFor="rf-note"><Textarea id="rf-note" required minLength={3} value={refund.note} onChange={(e) => setRefundTarget({ ...refund, note: e.target.value })} placeholder="Reason and provider refund reference" /></Field>
              <Button type="submit" className="w-full" loading={busy === "refund"}>Save</Button>
            </form>
          )}
        </DialogContent>
      </Dialog>
    </>
  );
}
