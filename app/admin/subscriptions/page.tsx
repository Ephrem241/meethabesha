"use client";

import { useMutation, useQuery } from "@/lib/rpc/react";
import Link from "next/link";
import { useState } from "react";
import { toast } from "sonner";
import { FilterBar, Table, TableSkeleton, Td } from "@/components/admin/table";
import { TierBadge } from "@/components/profile/tier-badge";
import { Button } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/ui/dialog";
import { Field, Input, Select } from "@/components/ui/input";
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
  const extend = useMutation(api.subscriptions.adminExtend);
  const { viewer } = useViewer();
  const canManage = viewer?.permissions.includes("subscriptions.manage");
  const [target, setTarget] = useState<Id<"subscriptions"> | null>(null);
  const [extendTarget, setExtendTarget] = useState<Id<"subscriptions"> | null>(null);
  const [days, setDays] = useState("7");
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);

  const close = () => {
    setTarget(null);
    setExtendTarget(null);
    setReason("");
    setDays("7");
  };

  return (
    <>
      <PageHeader
        eyebrow="Billing"
        title="Memberships"
        description="Every membership with its tier and contact allowance. Renewals happen through approved payments; you can also extend or cancel an active membership here."
      />
      <FilterBar>
        <Select value={status} onChange={(e) => setStatus(e.target.value as S | "")} className="sm:w-48" aria-label="Filter by status">
          <option value="">All</option><option value="active">Active</option><option value="expired">Expired</option><option value="cancelled">Cancelled</option><option value="replaced">Replaced</option>
        </Select>
      </FilterBar>
      {rows === undefined ? <TableSkeleton /> : (
        <Table head={["Customer", "Membership", "Status", "Started", "Expires", "Unlocks (used / total)", ""]} empty={rows.length === 0}>
          {rows.map((s) => (
            <tr key={s._id}>
              <Td><Link href={`/admin/customers/${s.userId}`} className="hover:text-gold">{s.customerEmail}</Link></Td>
              <Td>
                <span className="flex items-center gap-2">{s.planName} <TierBadge tier={s.tier} /></span>
                <span className="text-xs text-muted">{s.paymentProvider === "telegram_stars" ? "Telegram Stars" : "Bank / Telebirr"}</span>
              </Td>
              <Td><StatusBadge status={s.status} />{s.cancelReason && <span className="ml-2 text-xs text-muted">{s.cancelReason}</span>}</Td>
              <Td className="text-muted">{formatDate(s.startDate)}</Td>
              <Td className="text-muted">{formatDate(s.currentPeriodEnd)}</Td>
              <Td>{s.usedCredits} / {s.totalCredits}</Td>
              <Td>
                {canManage && s.canExtend && (
                  <div className="flex gap-2">
                    <Button size="sm" variant="secondary" onClick={() => setExtendTarget(s._id)}>Extend</Button>
                    <Button size="sm" variant="danger" onClick={() => setTarget(s._id)}>Cancel</Button>
                  </div>
                )}
              </Td>
            </tr>
          ))}
        </Table>
      )}
      <ConfirmDialog open={!!target} onOpenChange={(o) => !o && close()} title="Cancel this membership?" description="The customer immediately loses access to premium profiles and unlocked contacts. Issue any refund from the Payments page." tone="danger" confirmLabel="Cancel membership" loading={busy}
        onConfirm={async () => {
          if (!target) return;
          setBusy(true);
          try { await cancel({ subscriptionId: target, reason }); toast.success("Membership cancelled"); close(); } catch (err) { toast.error(errorMessage(err)); } finally { setBusy(false); }
        }}>
        <Input value={reason} onChange={(e) => setReason(e.target.value)} placeholder="Reason (required)" aria-label="Reason" />
      </ConfirmDialog>
      <ConfirmDialog open={!!extendTarget} onOpenChange={(o) => !o && close()} title="Extend this membership?" description="Moves the expiry date later. The contact allowance doesn't change (use Credits for that). The change is audit-logged." confirmLabel="Extend membership" loading={busy}
        onConfirm={async () => {
          if (!extendTarget) return;
          setBusy(true);
          try { await extend({ subscriptionId: extendTarget, days: Number(days), reason }); toast.success("Membership extended"); close(); } catch (err) { toast.error(errorMessage(err)); } finally { setBusy(false); }
        }}>
        <div className="grid gap-3 sm:grid-cols-[8rem_1fr]">
          <Field label="Days" htmlFor="ext-days"><Input id="ext-days" type="number" min={1} max={90} step={1} value={days} onChange={(e) => setDays(e.target.value)} /></Field>
          <Field label="Reason" htmlFor="ext-reason"><Input id="ext-reason" value={reason} onChange={(e) => setReason(e.target.value)} placeholder="e.g. Payment confirmation delay" /></Field>
        </div>
      </ConfirmDialog>
    </>
  );
}
