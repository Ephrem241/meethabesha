"use client";

import { useQuery } from "@/lib/rpc/react";
import { useState } from "react";
import { FilterBar, Table, TableSkeleton, Td } from "@/components/admin/table";
import { Input, Select } from "@/components/ui/input";
import { PageHeader } from "@/components/ui/misc";
import { api } from "@/convex/_generated/api";
import { formatDateTime } from "@/lib/utils";

const TYPES = ["profile", "plan", "discount", "payment", "subscription", "user", "report", "removal_request", "settings", "text", "meeting"];

export default function AuditLogsPage() {
  const [targetType, setTargetType] = useState("");
  const [action, setAction] = useState("");
  const rows = useQuery(api.admin.auditLogs, { targetType: targetType || undefined, action: action || undefined });
  return (
    <>
      <PageHeader eyebrow="Compliance" title="Audit logs" description="Every administrative and system change. Contact details and secrets are never logged." />
      <FilterBar>
        <Select value={targetType} onChange={(e) => setTargetType(e.target.value)} className="sm:w-52" aria-label="Filter by target">
          <option value="">All targets</option>
          {TYPES.map((t) => <option key={t} value={t}>{t.replace("_", " ")}</option>)}
        </Select>
        <Input value={action} onChange={(e) => setAction(e.target.value)} placeholder="Filter by action, e.g. published" className="sm:w-72" aria-label="Filter by action" />
      </FilterBar>
      {rows === undefined ? <TableSkeleton /> : (
        <Table head={["When", "Actor", "Action", "Target", "Details"]} empty={rows.length === 0}>
          {rows.map((r) => (
            <tr key={r._id}>
              <Td className="text-muted">{formatDateTime(r.timestamp)}</Td>
              <Td>{r.actor}</Td>
              <Td className="font-mono text-xs">{r.action}</Td>
              <Td className="text-xs text-muted">{r.targetType}{r.targetId ? ` · ${r.targetId.slice(-8)}` : ""}</Td>
              <Td truncate="lg" className="text-xs text-muted">{r.metadata ? JSON.stringify(r.metadata) : ""}</Td>
            </tr>
          ))}
        </Table>
      )}
    </>
  );
}
