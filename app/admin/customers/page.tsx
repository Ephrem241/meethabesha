"use client";

import { useQuery } from "@/lib/rpc/react";
import { Search } from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import { FilterBar, Table, TableSkeleton, Td } from "@/components/admin/table";
import { Input, Select } from "@/components/ui/input";
import { PageHeader } from "@/components/ui/misc";
import { StatusBadge } from "@/components/ui/status-badge";
import { api } from "@/convex/_generated/api";
import { formatDate } from "@/lib/utils";

export default function AdminCustomersPage() {
  const [search, setSearch] = useState("");
  const [status, setStatus] = useState<"" | "active" | "suspended" | "closed">("");
  const rows = useQuery(api.admin.customers, { search: search || undefined, status: status || undefined });
  return (
    <>
      <PageHeader eyebrow="People" title="Customers" />
      <FilterBar>
        <div className="relative sm:w-80">
          <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted" />
          <Input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Name or email" className="pl-9" aria-label="Search customers" />
        </div>
        <Select value={status} onChange={(e) => setStatus(e.target.value as typeof status)} className="sm:w-44" aria-label="Filter by status">
          <option value="">All</option><option value="active">Active</option><option value="suspended">Suspended</option><option value="closed">Closed</option>
        </Select>
      </FilterBar>
      {rows === undefined ? <TableSkeleton /> : (
        <Table head={["Customer", "Status", "Plan", "Credits left", "Joined"]} empty={rows.length === 0}>
          {rows.map((u) => (
            <tr key={u._id} className="hover:bg-ivory/[0.03]">
              <Td><Link href={`/admin/customers/${u._id}`} className="hover:text-gold"><div className="font-medium">{u.name || "—"}</div><div className="text-xs text-muted">{u.email}</div></Link></Td>
              <Td><StatusBadge status={u.status} /></Td>
              <Td>{u.planName ?? <span className="text-muted">None</span>}</Td>
              <Td>{u.remainingCredits ?? "—"}</Td>
              <Td className="text-muted">{formatDate(u.createdAt)}</Td>
            </tr>
          ))}
        </Table>
      )}
    </>
  );
}
