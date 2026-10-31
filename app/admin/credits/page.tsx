"use client";

import { useMutation, useQuery } from "convex/react";
import Link from "next/link";
import { useState } from "react";
import { toast } from "sonner";
import { Table, TableSkeleton, Td } from "@/components/admin/table";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent } from "@/components/ui/dialog";
import { Field, Input } from "@/components/ui/input";
import { PageHeader } from "@/components/ui/misc";
import { StatusBadge } from "@/components/ui/status-badge";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { useViewer } from "@/hooks/use-viewer";
import { errorMessage } from "@/lib/errors";
import { formatDate, formatDateTime } from "@/lib/utils";

export default function AdminCreditsPage() {
  const data = useQuery(api.admin.credits, {});
  const adjust = useMutation(api.admin.adjustCredits);
  const { viewer } = useViewer();
  const canAdjust = viewer?.permissions.includes("credits.adjust");
  const [target, setTarget] = useState<{ id: Id<"contactCredits">; email: string } | null>(null);
  const [delta, setDelta] = useState("1");
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);

  return (
    <>
      <PageHeader eyebrow="Billing" title="Contact credits" description="Credit balances per subscription period. Adjustments are for support cases and are fully audit-logged." />
      {data === undefined ? <TableSkeleton /> : (
        <>
          <Table head={["Customer", "Plan", "Subscription", "Used", "Remaining", "Total", "Period", ""]} empty={data.balances.length === 0}>
            {data.balances.map((c) => (
              <tr key={c._id}>
                <Td><Link href={`/admin/customers/${c.userId}`} className="hover:text-gold">{c.customerEmail}</Link></Td>
                <Td>{c.planName}</Td>
                <Td><StatusBadge status={c.subscriptionStatus} /></Td>
                <Td>{c.usedCredits}</Td>
                <Td className="font-medium">{c.remainingCredits}</Td>
                <Td>{c.totalCredits}</Td>
                <Td className="text-muted">{formatDate(c.periodStart)} – {formatDate(c.periodEnd)}</Td>
                <Td>{canAdjust && c.subscriptionStatus === "active" && <Button size="sm" variant="secondary" onClick={() => setTarget({ id: c._id, email: c.customerEmail })}>Adjust</Button>}</Td>
              </tr>
            ))}
          </Table>
          <h2 className="mb-3 mt-10 font-display text-2xl">Recent adjustments</h2>
          <Table head={["When", "Customer", "Change", "Reason", "By"]} empty={data.adjustments.length === 0}>
            {data.adjustments.map((a) => (
              <tr key={a._id}>
                <Td className="text-muted">{formatDateTime(a.createdAt)}</Td>
                <Td>{a.customerEmail}</Td>
                <Td className={a.delta > 0 ? "text-success" : "text-error"}>{a.delta > 0 ? `+${a.delta}` : a.delta}</Td>
                <Td className="max-w-xs truncate">{a.reason}</Td>
                <Td className="text-muted">{a.adminName}</Td>
              </tr>
            ))}
          </Table>
        </>
      )}
      <Dialog open={!!target} onOpenChange={(o) => !o && setTarget(null)}>
        <DialogContent title="Adjust credits" description={target?.email}>
          <form className="space-y-4" onSubmit={async (e) => {
            e.preventDefault();
            if (!target) return;
            setBusy(true);
            try { await adjust({ creditId: target.id, delta: Number(delta), reason }); toast.success("Credits adjusted"); setTarget(null); setReason(""); setDelta("1"); } catch (err) { toast.error(errorMessage(err)); } finally { setBusy(false); }
          }}>
            <Field label="Change" htmlFor="cr-delta" hint="Positive to add, negative to remove (max ±50)"><Input id="cr-delta" type="number" step="1" min={-50} max={50} value={delta} onChange={(e) => setDelta(e.target.value)} /></Field>
            <Field label="Reason" htmlFor="cr-reason"><Input id="cr-reason" required minLength={5} value={reason} onChange={(e) => setReason(e.target.value)} placeholder="e.g. Contact number was disconnected" /></Field>
            <Button type="submit" className="w-full" loading={busy}>Apply adjustment</Button>
          </form>
        </DialogContent>
      </Dialog>
    </>
  );
}
