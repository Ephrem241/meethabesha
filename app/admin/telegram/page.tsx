"use client";

import { useAction, useMutation, useQuery } from "convex/react";
import { Activity, CheckCircle2, Link2, RefreshCw, ShieldAlert, Sparkles, Star, XCircle } from "lucide-react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { Suspense, useEffect, useState } from "react";
import { toast } from "sonner";
import { BarChart } from "@/components/admin/bar-chart";
import { SourceBadge } from "@/components/admin/source-badge";
import { FilterBar, Table, TableSkeleton, Td } from "@/components/admin/table";
import { Button } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/ui/dialog";
import { Field, Input, Select } from "@/components/ui/input";
import { Badge, Card, EmptyState, PageHeader, Skeleton, Stat } from "@/components/ui/misc";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { useViewer } from "@/hooks/use-viewer";
import { errorMessage } from "@/lib/errors";
import { cn, formatDateTime, humanize } from "@/lib/utils";

const TABS = [
  { key: "overview", label: "Overview", perm: "telegram.read" },
  { key: "accounts", label: "Linked accounts", perm: "telegram.read" },
  { key: "safety", label: "AI safety", perm: "reports.manage" },
] as const;
type TabKey = (typeof TABS)[number]["key"];

export default function AdminTelegramPage() {
  return (
    <Suspense fallback={<Skeleton className="h-64" />}>
      <TelegramAdmin />
    </Suspense>
  );
}

function TelegramAdmin() {
  const { viewer } = useViewer();
  const params = useSearchParams();
  const router = useRouter();
  const perms = viewer?.permissions ?? [];
  const tabs = TABS.filter((t) => (perms as string[]).includes(t.perm));
  const requested = params.get("tab") as TabKey | null;
  const tab: TabKey | undefined = tabs.find((t) => t.key === requested)?.key ?? tabs[0]?.key;

  if (!viewer) return <Skeleton className="h-64" />;
  if (!tab) return <EmptyState title="No access" description="Your role can't view Telegram settings." />;
  return (
    <>
      <PageHeader eyebrow="Channels" title="Telegram" description="Activity, linked accounts and AI safety flags for the Telegram bot and Mini App. They share the website's accounts, memberships, credits and moderation." />
      <div className="no-scrollbar -mx-4 mb-6 flex gap-1 overflow-x-auto px-4 sm:mx-0 sm:px-0" role="tablist">
        {tabs.map((t) => (
          <button
            key={t.key}
            role="tab"
            aria-selected={tab === t.key}
            onClick={() => router.replace(`/admin/telegram?tab=${t.key}`)}
            className={cn("shrink-0 rounded-full px-4 py-2 text-sm transition", tab === t.key ? "bg-rose text-ivory" : "text-muted ring-1 ring-line hover:text-ivory")}
          >
            {t.label}
          </button>
        ))}
      </div>
      {tab === "overview" && <Overview />}
      {tab === "accounts" && <Accounts canManage={(perms as string[]).includes("telegram.manage")} />}
      {tab === "safety" && <Safety />}
    </>
  );
}

function Check({ ok, label, hint }: { ok: boolean; label: React.ReactNode; hint?: string }) {
  return (
    <li className="flex items-start gap-2.5 text-sm">
      {ok ? <CheckCircle2 className="mt-0.5 size-4 shrink-0 text-success" /> : <XCircle className="mt-0.5 size-4 shrink-0 text-error" />}
      <span className="min-w-0">
        {label}
        {hint && <span className="block text-xs text-muted">{hint}</span>}
      </span>
    </li>
  );
}

function Overview() {
  const s = useQuery(api.telegram.admin.stats, {});
  if (!s) return <Skeleton className="h-96" />;
  const n = (v: number) => v.toLocaleString();
  return (
    <div className="space-y-6">
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Stat label="Linked accounts" value={n(s.linkedAccounts)} hint={`+${s.linkedLast7Days} in 7 days · ${s.botBlocked} blocked the bot`} icon={<Link2 />} />
        <Stat label="Active today" value={n(s.dailyActiveToday)} hint="Telegram users" icon={<Activity />} />
        <Stat label="AI messages" value={n(s.totals.ai_messages ?? 0)} hint={`${s.totals.ai_blocked ?? 0} declined · 30 days`} icon={<Sparkles />} />
        <Stat label="Stars revenue" value={`${n(s.totals.stars_revenue ?? 0)} ⭐`} hint={`${s.totals.stars_payments ?? 0} payments · 30 days`} icon={<Star />} />
      </div>
      <div className="grid gap-4 lg:grid-cols-2">
        <Card><h2 className="mb-3 font-display text-lg">Daily active Telegram users</h2><BarChart data={s.activeSeries} format={n} label="Daily active users" /></Card>
        <Card><h2 className="mb-3 font-display text-lg">AI assistant messages</h2><BarChart data={s.series.ai_messages} format={n} label="AI messages" /></Card>
        <Card><h2 className="mb-3 font-display text-lg">Profiles viewed in the bot</h2><BarChart data={s.series.discover_views} format={n} label="Bot profile views" /></Card>
        <Card><h2 className="mb-3 font-display text-lg">Stars revenue</h2><BarChart data={s.series.stars_revenue} format={(v) => `${n(v)} ⭐`} label="Stars revenue" /></Card>
      </div>
      <div className="grid gap-4 lg:grid-cols-2">
        <Card>
          <h2 className="font-display text-lg">Contact unlocks by platform (30 days)</h2>
          <ul className="mt-4 space-y-2 text-sm">
            {(["web", "telegram_bot", "telegram_miniapp"] as const).map((k) => (
              <li key={k} className="flex items-center justify-between"><SourceBadge source={k} /><span className="font-medium">{n(s.unlocksBySource30d[k])}</span></li>
            ))}
          </ul>
          <p className="mt-4 text-xs text-muted">All platforms spend the same credits. <Link href="/admin/unlocks" className="text-gold hover:underline">Unlock history →</Link></p>
        </Card>
        <Card>
          <h2 className="font-display text-lg">Configuration</h2>
          <ul className="mt-4 space-y-2.5">
            <Check ok={s.config.botConfigured} label={s.config.botUsername ? `Bot token set (@${s.config.botUsername})` : "Bot token set"} hint={s.config.botConfigured ? undefined : "Set TELEGRAM_BOT_TOKEN and TELEGRAM_BOT_USERNAME in Convex."} />
            <Check ok={s.config.webhookSecretSet} label="Webhook secret set" hint={s.config.webhookSecretSet ? undefined : "Set TELEGRAM_WEBHOOK_SECRET (16+ characters) in Convex."} />
            <Check ok={s.config.aiKeyConfigured} label="AI key set" hint={s.config.aiKeyConfigured ? undefined : "Set ANTHROPIC_API_KEY in Convex."} />
            <Check
              ok={s.config.aiEnabled}
              label="AI assistant turned on"
              hint={s.config.aiEnabled ? undefined : `Turned off in settings, so members see "not available". Run: npx convex run --prod telegram/admin:cliSetAiConfig '{"enabled":true}'`}
            />
            <Check ok={s.config.miniAppUrlValid} label={<span className="break-all">Mini App URL: {s.config.miniAppUrl}</span>} hint={s.config.miniAppUrlValid ? undefined : "SITE_URL must be a public https URL."} />
          </ul>
          <WebhookStatus />
          {s.openSafetyEvents > 0 && <p className="mt-4 text-sm"><Badge tone="warning">{s.openSafetyEvents} open AI safety flags</Badge></p>}
        </Card>
      </div>
    </div>
  );
}

function WebhookStatus() {
  const { viewer } = useViewer();
  const info = useAction(api.telegram.admin.webhookInfo);
  const setup = useAction(api.telegram.admin.setup);
  const [state, setState] = useState<Awaited<ReturnType<typeof info>> | null>(null);
  const [steps, setSteps] = useState<Awaited<ReturnType<typeof setup>>["steps"] | null>(null);
  const [busy, setBusy] = useState<"check" | "register" | null>(null);
  if (!(viewer?.permissions as string[] | undefined)?.includes("bot.manage")) return null;
  const check = async () => {
    setBusy("check");
    try {
      setState(await info({}));
    } catch (e) {
      toast.error(errorMessage(e));
    } finally {
      setBusy(null);
    }
  };
  const register = async () => {
    setBusy("register");
    try {
      const res = await setup({});
      setSteps(res.steps);
      if (res.ok) toast.success("Webhook, commands and menu button registered. Send /start to the bot to try it.");
      else toast.error("Some steps failed. See the list below.");
      setState(await info({}));
    } catch (e) {
      toast.error(errorMessage(e));
    } finally {
      setBusy(null);
    }
  };
  return (
    <div className="mt-5 rounded-2xl bg-midnight/50 p-4 text-sm ring-1 ring-line">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="font-medium">Webhook</span>
        <div className="flex gap-2">
          <Button size="sm" variant="secondary" loading={busy === "check"} disabled={!!busy} onClick={check}>
            <RefreshCw /> Check
          </Button>
          <Button size="sm" loading={busy === "register"} disabled={!!busy} onClick={register}>
            <Link2 /> Register webhook
          </Button>
        </div>
      </div>
      <p className="mt-2 text-xs text-muted">
        If the bot doesn&apos;t answer /start, press Register webhook. It connects the bot to this site and sets its commands and menu button. Do it again after changing the bot token.
      </p>
      {state && (
        <div className="mt-2 space-y-1 text-xs text-muted">
          {state.tokenBot && <p>The bot token belongs to @{state.tokenBot}. Only messages to this bot reach the site.</p>}
          {!state.botMatches && (
            <p className="text-error">
              TELEGRAM_BOT_USERNAME is @{state.configuredBot}, but the token is for @{state.tokenBot}. Use the token and username of the same bot.
            </p>
          )}
          <p className="break-all">{state.configured ? `Registered: ${state.url}` : "Not registered"}</p>
          {!state.matches && (
            <p className="break-all text-error">
              {state.configured ? "The webhook points somewhere else" : "The bot can't receive messages"}, so /start gets no reply. Press Register webhook. Expected: {state.expectedUrl}
            </p>
          )}
          <p>Pending updates: {state.pending}</p>
          {state.lastError && <p className="break-words text-error">Last error ({state.lastErrorAt ? formatDateTime(state.lastErrorAt) : ""}): {state.lastError}</p>}
        </div>
      )}
      {steps && (
        <ul className="mt-2 space-y-1 text-xs">
          {steps.map((s) => (
            <li key={s.step} className={cn("flex items-start gap-1.5", s.ok ? "text-success" : "text-error")}>
              {s.ok ? <CheckCircle2 className="mt-px size-3.5 shrink-0" /> : <XCircle className="mt-px size-3.5 shrink-0" />}
              <span className="break-words">{s.step}{s.detail ? `: ${s.detail}` : ""}</span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

function Accounts({ canManage }: { canManage: boolean }) {
  const [search, setSearch] = useState("");
  const [q, setQ] = useState("");
  useEffect(() => {
    const id = setTimeout(() => setQ(search), 300);
    return () => clearTimeout(id);
  }, [search]);
  const rows = useQuery(api.telegram.admin.accounts, { search: q || undefined });
  const unlink = useMutation(api.telegram.admin.unlinkAccount);
  const [target, setTarget] = useState<{ userId: Id<"users">; email: string } | null>(null);
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  return (
    <>
      <FilterBar>
        <Input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search email, name, @username or Telegram id" className="sm:max-w-sm" aria-label="Search linked accounts" />
      </FilterBar>
      {rows === undefined ? <TableSkeleton /> : (
        <Table head={["Telegram", "Account", "Linked via", "Linked", "Last seen", "Status", ""]} empty={rows.length === 0}>
          {rows.map((r) => (
            <tr key={r.userId}>
              <Td>
                <div className="font-medium">{r.username ? `@${r.username}` : (r.firstName ?? "—")}</div>
                <div className="text-xs text-muted">id {r.telegramUserId} · {r.locale === "am" ? "Amharic" : "English"}</div>
              </Td>
              <Td><Link href={`/admin/customers/${r.userId}`} className="hover:text-gold">{r.email}</Link></Td>
              <Td>{r.linkedVia === "miniapp" ? "Mini App" : "Website code"}</Td>
              <Td className="text-muted">{formatDateTime(r.linkedAt)}</Td>
              <Td className="text-muted">{r.lastSeenAt ? formatDateTime(r.lastSeenAt) : "—"}</Td>
              <Td>{r.botBlocked ? <Badge tone="warning">Blocked the bot</Badge> : <Badge tone="success">Active</Badge>}{!r.notifications && <Badge className="ml-1">Muted</Badge>}</Td>
              <Td>{canManage && <Button size="sm" variant="danger" onClick={() => { setTarget({ userId: r.userId, email: r.email }); setReason(""); }}>Unlink</Button>}</Td>
            </tr>
          ))}
        </Table>
      )}
      <ConfirmDialog
        open={!!target}
        onOpenChange={(o) => !o && setTarget(null)}
        title="Unlink this Telegram account?"
        description={target ? `${target.email} will be signed out of the Telegram app. Their membership and unlocks are not affected.` : undefined}
        confirmLabel="Unlink"
        tone="danger"
        loading={busy}
        onConfirm={async () => {
          if (!target) return;
          setBusy(true);
          try {
            await unlink({ userId: target.userId, reason });
            toast.success("Unlinked");
            setTarget(null);
          } catch (e) {
            toast.error(errorMessage(e));
          } finally {
            setBusy(false);
          }
        }}
      >
        <Field label="Reason (kept in the audit log)" htmlFor="unlink-reason"><Input id="unlink-reason" value={reason} onChange={(e) => setReason(e.target.value)} maxLength={200} /></Field>
      </ConfirmDialog>
    </>
  );
}

const CATEGORY_TONE: Record<string, "error" | "warning" | "neutral"> = { minor: "error", harm: "error", sexual: "warning", harassment: "warning" };

function Safety() {
  const [status, setStatus] = useState<"open" | "reviewed" | "actioned">("open");
  const rows = useQuery(api.telegram.admin.safetyEvents, { status });
  const resolve = useMutation(api.telegram.admin.resolveSafetyEvent);
  return (
    <>
      <FilterBar>
        <Select value={status} onChange={(e) => setStatus(e.target.value as typeof status)} className="sm:w-48" aria-label="Filter by status">
          <option value="open">Open</option><option value="reviewed">Reviewed</option><option value="actioned">Actioned</option>
        </Select>
        <p className="text-sm text-muted">Requests the AI assistant declined (minors, explicit or transactional requests, locating people, abuse). Phone numbers and emails are redacted.</p>
      </FilterBar>
      {rows === undefined ? <Skeleton className="h-64" /> : rows.length === 0 ? (
        <EmptyState icon={<ShieldAlert />} title="Nothing to review" description={`No ${status} AI safety flags.`} />
      ) : (
        <div className="space-y-3">
          {rows.map((r) => (
            <div key={r._id} className="surface p-4 sm:p-5">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="flex flex-wrap items-center gap-2">
                  <Badge tone={CATEGORY_TONE[r.category] ?? "neutral"}>{humanize(r.category)}</Badge>
                  <SourceBadge source={r.channel} />
                  {r.userId && <Link href={`/admin/customers/${r.userId}`} className="text-sm hover:text-gold">{r.email}</Link>}
                  <span className="text-xs text-muted">{formatDateTime(r.createdAt)}</span>
                </div>
                {status === "open" && (
                  <div className="flex gap-2">
                    <Button size="sm" variant="secondary" onClick={() => resolve({ eventId: r._id, status: "reviewed" }).then(() => toast.success("Marked reviewed"))}>Reviewed</Button>
                    <Button size="sm" variant="danger" onClick={() => resolve({ eventId: r._id, status: "actioned", note: "Account action taken" }).then(() => toast.success("Marked actioned"))}>Actioned</Button>
                  </div>
                )}
              </div>
              <p className="mt-3 rounded-xl bg-midnight/50 p-3 text-sm text-ivory/85 ring-1 ring-line">“{r.excerpt}”</p>
              {r.note && <p className="mt-2 text-xs text-muted">Note: {r.note}</p>}
            </div>
          ))}
        </div>
      )}
    </>
  );
}
