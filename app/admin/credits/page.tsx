"use client";

import { useMutation, useQuery } from "@/lib/rpc/react";
import { CircleSlash, Coins, Search, TriangleAlert, Users } from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import { toast } from "sonner";
import { FilterBar, Table, TableSkeleton, Td } from "@/components/admin/table";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent } from "@/components/ui/dialog";
import { Field, Input, Select } from "@/components/ui/input";
import { Badge, PageHeader, Stat } from "@/components/ui/misc";
import { StatusBadge } from "@/components/ui/status-badge";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { useViewer } from "@/hooks/use-viewer";
import { errorMessage } from "@/lib/errors";
import { formatDate, formatDateTime } from "@/lib/utils";

type View = "all" | "low" | "out" | "ended";

export default function AdminCreditsPage() {
  const data = useQuery(api.admin.credits, {});
  const adjust = useMutation(api.admin.adjustCredits);
  const { viewer } = useViewer();
  const canAdjust = viewer?.permissions.includes("credits.adjust");
  const [target, setTarget] = useState<{ id: Id<"contactCredits">; email: string } | null>(null);
  const [search, setSearch] = useState("");
  const [view, setView] = useState<View>("all");
  const [delta, setDelta] = useState("1");
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);

  const term = search.trim().toLowerCase();
  const source = !data ? [] : view === "ended" ? data.ended : view === "all" ? data.members : data.members.filter((c) => c.level === view);
  const rows = source.filter((c) => !term || [c.customerName, c.customerEmail, c.customerUsername ?? ""].some((x) => x.toLowerCase().includes(term)));
  const countOf = (level: "low" | "out") => data?.members.filter((c) => c.level === level).length ?? 0;

  return (
    <>
      <PageHeader eyebrow="Billing" title="Contact credits" description="How many contact unlocks each member has left, fewest first. Balances update live across the website, Telegram bot and Mini App. Adjustments are for support cases and are fully audit-logged." />
      {data === undefined ? <TableSkeleton /> : (
        <>
          <div className="mb-6 grid grid-cols-2 gap-3 lg:grid-cols-4">
            <Stat label="Members" value={data.members.length} icon={<Users />} />
            <Stat label="Credits left" value={data.members.reduce((n, c) => n + c.remainingCredits, 0)} icon={<Coins />} />
            <Stat label="Running low" value={countOf("low")} icon={<TriangleAlert />} />
            <Stat label="None left" value={countOf("out")} icon={<CircleSlash />} />
          </div>
          <FilterBar>
            <div className="relative sm:w-80">
              <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted" />
              <Input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Name, email or username" className="pl-9" aria-label="Search members" />
            </div>
            <Select value={view} onChange={(e) => setView(e.target.value as View)} className="sm:w-52" aria-label="Filter by credits">
              <option value="all">All current members</option><option value="low">Running low</option><option value="out">None left</option><option value="ended">Ended memberships</option>
            </Select>
          </FilterBar>
          {data.truncated && <p className="mb-3 text-sm text-warning">Showing {data.members.length} members only; there are more.</p>}
          <Table head={["Customer", "Credits left", "Used", "Plan", "Status", "Period", ""]} empty={rows.length === 0}>
            {rows.map((c) => {
              const creditId = c.creditId;
              return (
                <tr key={c._id}>
                  <Td><Link href={`/admin/customers/${c.userId}`} className="hover:text-gold"><div className="font-medium">{c.customerName || "—"}</div><div className="text-xs text-muted">{c.customerEmail}</div></Link></Td>
                  <Td>
                    <span className="inline-flex items-center gap-2 tabular-nums">
                      <span><span className="font-semibold">{c.remainingCredits}</span><span className="text-muted"> / {c.totalCredits}</span></span>
                      {view !== "ended" && c.level !== "ok" && <Badge tone={c.level === "out" ? "error" : "warning"}>{c.level === "out" ? "None left" : "Low"}</Badge>}
                    </span>
                  </Td>
                  <Td className="tabular-nums">{c.usedCredits}</Td>
                  <Td>{c.planName}</Td>
                  <Td><StatusBadge status={c.subscriptionStatus} /></Td>
                  <Td className="text-muted">{formatDate(c.periodStart)} – {formatDate(c.periodEnd)}</Td>
                  <Td>{canAdjust && creditId && c.subscriptionStatus === "active" && <Button size="sm" variant="secondary" onClick={() => setTarget({ id: creditId, email: c.customerEmail })}>Adjust</Button>}</Td>
                </tr>
              );
            })}
          </Table>
          <h2 className="mb-3 mt-10 font-display text-2xl">Recent adjustments</h2>
          <Table head={["When", "Customer", "Change", "Reason", "By"]} empty={data.adjustments.length === 0}>
            {data.adjustments.map((a) => (
              <tr key={a._id}>
                <Td className="text-muted">{formatDateTime(a.createdAt)}</Td>
                <Td>{a.customerEmail}</Td>
                <Td className={a.delta > 0 ? "text-success" : "text-error"}>{a.delta > 0 ? `+${a.delta}` : a.delta}</Td>
                <Td truncate="md">{a.reason}</Td>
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
