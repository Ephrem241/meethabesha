"use client";

import { useQuery } from "@/lib/rpc/react";
import { AlertTriangle, BadgeCheck, CreditCard, Flag, Gem, Unlock, UserRound, Users, Wallet } from "lucide-react";
import Link from "next/link";
import { BarChart } from "@/components/admin/bar-chart";
import { Card, PageHeader, Skeleton, Stat } from "@/components/ui/misc";
import { StatusBadge } from "@/components/ui/status-badge";
import { api } from "@/convex/_generated/api";
import { useViewer } from "@/hooks/use-viewer";
import { formatDateTime, formatMoney, humanize } from "@/lib/utils";

export default function AdminDashboard() {
  const d = useQuery(api.admin.dashboard, {});
  const settings = useQuery(api.settings.publicSettings, {});
  const { viewer } = useViewer();
  if (d === undefined) {
    return <div className="space-y-4"><Skeleton className="h-10 w-48" /><div className="grid grid-cols-2 gap-4 lg:grid-cols-4">{Array.from({ length: 8 }).map((_, i) => <Skeleton key={i} className="h-28" />)}</div></div>;
  }
  const m = d.metrics;
  const revenue = m.revenueByCurrency ? Object.entries(m.revenueByCurrency) : null;
  const plans = m.subscribersByPlan ? Object.values(m.subscribersByPlan) : null;
  const fmt = (n: number | null) => (n === null ? "—" : n.toLocaleString());

  return (
    <>
      <PageHeader eyebrow="Overview" title="Dashboard" description="Live figures from the database." />
      {settings?.paymentsOpen === false && (
        <div className="mb-5 flex items-start gap-3 rounded-2xl bg-warning/10 p-4 text-sm text-warning ring-1 ring-warning/30">
          <AlertTriangle className="mt-0.5 size-4 shrink-0" />
          <p>
            Customers can&apos;t subscribe: no payment account is active, so every Subscribe button is switched off.{" "}
            {viewer?.permissions.includes("settings.manage") ? (
              <Link href="/admin/settings" className="font-medium underline underline-offset-4">Add a bank or Telebirr account in Settings.</Link>
            ) : (
              "Ask a super admin to add a bank or Telebirr account in Settings."
            )}
          </p>
        </div>
      )}
      <div className="grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-4">
        {m.totalCustomers !== null && <Stat label="Customers" value={fmt(m.totalCustomers)} icon={<Users />} />}
        {m.activeSubscribers !== null && <Stat label="Active subscribers" value={fmt(m.activeSubscribers)} icon={<Gem />} />}
        <Stat label="Published profiles" value={fmt(m.publishedProfiles)} hint={`${m.totalProfiles} total`} icon={<UserRound />} />
        <Stat label="Verified (published)" value={fmt(m.verifiedProfiles)} icon={<BadgeCheck />} />
        {revenue && (
          // Full width on phones: amounts like "ETB 1,234,567.00" don't fit a half-width card.
          <div className="col-span-2 lg:col-span-1">
            <Stat label="Total revenue" value={revenue.length ? revenue.map(([c, v]) => formatMoney(v, c)).join(" · ") : "ETB 0"} icon={<Wallet />} />
          </div>
        )}
        {m.successfulPayments !== null && <Stat label="Successful payments" value={fmt(m.successfulPayments)} icon={<CreditCard />} />}
        {m.totalUnlocks !== null && <Stat label="Contact unlocks" value={fmt(m.totalUnlocks)} icon={<Unlock />} />}
        {/* Last card: full width on phones so it never sits alone beside an empty slot. */}
        <Link href="/admin/reports" className="col-span-2 lg:col-span-1"><Stat label="Pending reports" value={fmt(m.pendingReports)} hint="Reports + removal requests" icon={<Flag />} /></Link>
      </div>

      {plans && (
        <Card className="mt-5">
          <h2 className="text-sm font-medium text-muted">Active subscribers by plan</h2>
          {plans.length === 0 ? <p className="mt-3 text-sm text-muted">No active subscribers yet.</p> : (
            <div className="mt-4 grid gap-3 sm:grid-cols-3">
              {plans.map((p) => (
                <div key={p.planName} className="rounded-xl bg-midnight/40 p-4 ring-1 ring-line">
                  <div className="text-sm text-muted">{p.planName}</div>
                  <div className="mt-1 font-display text-2xl">{p.count}</div>
                </div>
              ))}
            </div>
          )}
        </Card>
      )}

      {d.revenueSeries && d.subscriptionSeries && (
        <div className="mt-5 grid gap-5 xl:grid-cols-2">
          <Card>
            <h2 className="font-medium">Revenue (ETB) · last 30 days</h2>
            <div className="mt-4"><BarChart data={d.revenueSeries} format={(v) => formatMoney(v, "ETB")} label="Revenue" /></div>
          </Card>
          <Card>
            <h2 className="font-medium">New subscriptions · last 30 days</h2>
            <div className="mt-4"><BarChart data={d.subscriptionSeries} format={(v) => `${v} subscription${v === 1 ? "" : "s"}`} label="Subscriptions" /></div>
          </Card>
        </div>
      )}

      <div className="mt-5 grid gap-5 xl:grid-cols-2">
        {d.recentPayments.length > 0 && (
          <Feed title="Recent payments" href="/admin/payments">
            {d.recentPayments.map((p) => (
              <Row key={p._id} left={<><div className="truncate">{p.customerEmail}</div><div className="text-xs text-muted">{p.planName} · {formatDateTime(p.createdAt)}</div></>} right={<><span>{formatMoney(p.amount, p.currency)}</span><StatusBadge status={p.status} /></>} />
            ))}
          </Feed>
        )}
        {d.recentSubscriptions.length > 0 && (
          <Feed title="Recent subscriptions" href="/admin/subscriptions">
            {d.recentSubscriptions.map((s) => (
              <Row key={s._id} left={<><div className="truncate">{s.customerEmail}</div><div className="text-xs text-muted">{formatDateTime(s.startDate)}</div></>} right={<><span>{s.planName}</span><StatusBadge status={s.status} /></>} />
            ))}
          </Feed>
        )}
        {d.recentRegistrations.length > 0 && (
          <Feed title="Recent registrations" href="/admin/customers">
            {d.recentRegistrations.map((u) => (
              <Row key={u._id} left={<><div className="truncate">{u.name || "—"}</div><div className="truncate text-xs text-muted">{u.email}</div></>} right={<span className="text-xs text-muted">{formatDateTime(u.createdAt)}</span>} />
            ))}
          </Feed>
        )}
        <Feed title="Recent profile activity" href="/admin/profiles">
          {d.recentProfileActivity.length === 0 ? <p className="p-4 text-sm text-muted">No activity yet.</p> : d.recentProfileActivity.map((a) => (
            <Row key={a._id} left={<><div>{humanize(a.action)}</div><div className="text-xs text-muted">{a.actor}</div></>} right={<span className="text-xs text-muted">{formatDateTime(a.timestamp)}</span>} />
          ))}
        </Feed>
        <Feed title="Recent admin activity" href="/admin/audit-logs">
          {d.recentAdminActivity.length === 0 ? <p className="p-4 text-sm text-muted">No activity yet.</p> : d.recentAdminActivity.map((a) => (
            <Row key={a._id} left={<><div>{humanize(a.action)}</div><div className="text-xs text-muted">{a.actor}</div></>} right={<span className="text-xs text-muted">{formatDateTime(a.timestamp)}</span>} />
          ))}
        </Feed>
      </div>
    </>
  );
}

function Feed({ title, href, children }: { title: string; href: string; children: React.ReactNode }) {
  return (
    <div className="surface overflow-hidden p-0">
      <div className="flex items-center justify-between border-b border-line px-4 py-3">
        <h2 className="font-medium">{title}</h2>
        <Link href={href} className="text-xs text-gold hover:underline">View all</Link>
      </div>
      <div className="divide-y divide-line">{children}</div>
    </div>
  );
}

function Row({ left, right }: { left: React.ReactNode; right: React.ReactNode }) {
  return (
    <div className="flex items-center justify-between gap-3 px-4 py-3 text-sm">
      <div className="min-w-0 [&>*]:truncate">{left}</div>
      <div className="flex shrink-0 items-center gap-2">{right}</div>
    </div>
  );
}
