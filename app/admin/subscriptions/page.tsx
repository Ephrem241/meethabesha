"use client";

import { useMutation, useQuery } from "convex/react";
import Link from "next/link";
import { useState } from "react";
import { toast } from "sonner";
import { FilterBar, Table, TableSkeleton, Td } from "@/components/admin/table";
import { Button } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/ui/dialog";
import { Input, Select } from "@/components/ui/input";
import { PageHeader } from "@/components/ui/misc";
import { StatusBadge } from "@/components/ui/status-badge";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { useViewer } from "@/hooks/use-viewer";
import { errorMessage } from "@/lib/errors";
import { formatDate } from "@/lib/utils";

type S = "active" | "expired" | "cancelled" | "replaced";

export default function AdminSubscriptionsPage() {
  const [status, setStatus] = useState<S | "">("");
  const rows = useQuery(api.subscriptions.adminList, { status: status || undefined });
  const cancel = useMutation(api.subscriptions.adminCancel);
  const { viewer } = useViewer();
  const canManage = viewer?.permissions.includes("subscriptions.manage");
  const [target, setTarget] = useState<Id<"subscriptions"> | null>(null);
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  return (
    <>
      <PageHeader eyebrow="Billing" title="Subscriptions" />
      <FilterBar>
        <Select value={status} onChange={(e) => setStatus(e.target.value as S | "")} className="sm:w-48" aria-label="Filter by status">
          <option value="">All</option><option value="active">Active</option><option value="expired">Expired</option><option value="cancelled">Cancelled</option><option value="replaced">Replaced</option>
        </Select>
      </FilterBar>
      {rows === undefined ? <TableSkeleton /> : (
        <Table head={["Customer", "Plan", "Status", "Started", "Ends", "Credits (used / total)", ""]} empty={rows.length === 0}>
          {rows.map((s) => (
            <tr key={s._id}>
              <Td><Link href={`/admin/customers/${s.userId}`} className="hover:text-gold">{s.customerEmail}</Link></Td>
              <Td>{s.planName}</Td>
              <Td><StatusBadge status={s.status} />{s.cancelReason && <span className="ml-2 text-xs text-muted">{s.cancelReason}</span>}</Td>
              <Td className="text-muted">{formatDate(s.startDate)}</Td>
              <Td className="text-muted">{formatDate(s.currentPeriodEnd)}</Td>
              <Td>{s.usedCredits} / {s.totalCredits}</Td>
              <Td>{canManage && s.status === "active" && <Button size="sm" variant="danger" onClick={() => setTarget(s._id)}>Cancel</Button>}</Td>
            </tr>
          ))}
        </Table>
      )}
      <ConfirmDialog open={!!target} onOpenChange={(o) => !o && setTarget(null)} title="Cancel this subscription?" description="The customer immediately loses the ability to unlock new contacts. Issue any refund from the Payments page." tone="danger" confirmLabel="Cancel subscription" loading={busy}
        onConfirm={async () => {
          if (!target) return;
          setBusy(true);
          try { await cancel({ subscriptionId: target, reason }); toast.success("Subscription cancelled"); setTarget(null); setReason(""); } catch (err) { toast.error(errorMessage(err)); } finally { setBusy(false); }
        }}>
        <Input value={reason} onChange={(e) => setReason(e.target.value)} placeholder="Reason (required)" aria-label="Reason" />
      </ConfirmDialog>
    </>
  );
}
