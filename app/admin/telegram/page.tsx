"use client";

import { useAction, useMutation, useQuery } from "convex/react";
import { Activity, Bot, CheckCircle2, Link2, MessageSquare, RefreshCw, ShieldAlert, Sparkles, Star, XCircle } from "lucide-react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { Suspense, useEffect, useState } from "react";
import { toast } from "sonner";
import { BarChart } from "@/components/admin/bar-chart";
import { SourceBadge } from "@/components/admin/source-badge";
import { FilterBar, Table, TableSkeleton, Td } from "@/components/admin/table";
import { Button } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/ui/dialog";
import { Field, Input, Select, Textarea } from "@/components/ui/input";
import { Badge, Card, EmptyState, PageHeader, Skeleton, Stat, Switch } from "@/components/ui/misc";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { useViewer } from "@/hooks/use-viewer";
import { errorMessage } from "@/lib/errors";
import { cn, formatDateTime, humanize } from "@/lib/utils";

const TABS = [
  { key: "overview", label: "Overview", perm: "telegram.read" },
  { key: "accounts", label: "Linked accounts", perm: "telegram.read" },
  { key: "safety", label: "AI safety", perm: "reports.manage" },
  { key: "bot", label: "Bot settings", perm: "bot.manage" },
  { key: "ai", label: "AI matchmaker", perm: "ai.manage" },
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
      <PageHeader eyebrow="Channels" title="Telegram & AI" description="The Telegram bot, the Mini App and the AI matchmaker share the website's accounts, memberships, credits and moderation." />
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
      {tab === "bot" && <BotSettings />}
      {tab === "ai" && <AiSettings />}
    </>
  );
}

function Check({ ok, label, hint }: { ok: boolean; label: string; hint?: string }) {
  return (
    <li className="flex items-start gap-2.5 text-sm">
      {ok ? <CheckCircle2 className="mt-0.5 size-4 shrink-0 text-success" /> : <XCircle className="mt-0.5 size-4 shrink-0 text-error" />}
      <span>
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
        <Card><h2 className="mb-3 font-display text-lg">AI matchmaker messages</h2><BarChart data={s.series.ai_messages} format={n} label="AI messages" /></Card>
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
            <Check ok={s.config.miniAppUrlValid} label={`Mini App URL: ${s.config.miniAppUrl}`} hint={s.config.miniAppUrlValid ? undefined : "SITE_URL must be a public https URL."} />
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
  const [state, setState] = useState<Awaited<ReturnType<typeof info>> | null>(null);
  const [busy, setBusy] = useState(false);
  if (!(viewer?.permissions as string[] | undefined)?.includes("bot.manage")) return null;
  return (
    <div className="mt-5 rounded-2xl bg-midnight/50 p-4 text-sm ring-1 ring-line">
      <div className="flex items-center justify-between gap-2">
        <span className="font-medium">Webhook</span>
        <Button size="sm" variant="secondary" loading={busy} onClick={async () => { setBusy(true); try { setState(await info({})); } catch (e) { toast.error(errorMessage(e)); } finally { setBusy(false); } }}>
          <RefreshCw /> Check
        </Button>
      </div>
      {state && (
        <div className="mt-2 space-y-1 text-xs text-muted">
          <p>{state.configured ? `Registered: ${state.url}` : "Not registered"}</p>
          <p>Pending updates: {state.pending}</p>
          {state.lastError && <p className="text-error">Last error ({state.lastErrorAt ? formatDateTime(state.lastErrorAt) : ""}): {state.lastError}</p>}
        </div>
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
        <p className="text-sm text-muted">Requests the AI matchmaker declined (minors, explicit or transactional requests, locating people, abuse). Phone numbers and emails are redacted.</p>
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

function BotSettings() {
  const s = useQuery(api.telegram.admin.botSettings, {});
  const update = useMutation(api.telegram.admin.updateBotSettings);
  const setup = useAction(api.telegram.admin.setup);
  const [form, setForm] = useState<NonNullable<typeof s> | null>(null);
  const [busy, setBusy] = useState(false);
  const [steps, setSteps] = useState<{ step: string; ok: boolean; detail?: string }[] | null>(null);
  useEffect(() => {
    if (s && !form) setForm(s);
  }, [s, form]);
  if (!form) return <Skeleton className="h-64" />;
  return (
    <div className="grid gap-4 lg:grid-cols-[1fr_360px]">
      <Card className="space-y-5">
        <h2 className="flex items-center gap-2 font-display text-xl"><Bot className="size-5 text-gold" /> Bot behaviour</h2>
        <Switch id="bot-maint" label="Maintenance mode" description="The bot replies with a short notice. Payments are still processed." checked={form.maintenance} onCheckedChange={(v) => setForm({ ...form, maintenance: v })} />
        <Switch id="bot-photos" label="Send profile photos in chat" description="Only face-blurred photos are ever sent, as protected content. Telegram keeps copies of sent photos, so turn this off if you prefer text-only cards." checked={form.sendPhotos} onCheckedChange={(v) => setForm({ ...form, sendPhotos: v })} />
        <Switch id="bot-mini" label="Mini App" description="Show “Open app” buttons and allow Telegram sign-in to the Mini App." checked={form.miniAppEnabled} onCheckedChange={(v) => setForm({ ...form, miniAppEnabled: v })} />
        <Field label="Extra welcome line (English)" htmlFor="bot-wen" hint="Shown after /start. Up to 500 characters."><Textarea id="bot-wen" value={form.welcomeEn} maxLength={500} onChange={(e) => setForm({ ...form, welcomeEn: e.target.value })} /></Field>
        <Field label="Extra welcome line (Amharic)" htmlFor="bot-wam"><Textarea id="bot-wam" value={form.welcomeAm} maxLength={500} onChange={(e) => setForm({ ...form, welcomeAm: e.target.value })} /></Field>
        <Button loading={busy} onClick={async () => { setBusy(true); try { await update(form); toast.success("Saved"); } catch (e) { toast.error(errorMessage(e)); } finally { setBusy(false); } }}>Save settings</Button>
      </Card>
      <Card className="h-fit space-y-4">
        <h2 className="font-display text-xl">Webhook & commands</h2>
        <p className="text-sm text-muted">Registers the webhook with its secret token, the bot commands in English and Amharic, and the Mini App menu button. Run it after deploying or changing the bot token.</p>
        <Button
          variant="gold"
          loading={busy}
          onClick={async () => {
            setBusy(true);
            try {
              const r = await setup({});
              setSteps(r.steps);
              if (r.ok) toast.success("Telegram is set up");
              else toast.error("Some steps failed");
            } catch (e) {
              toast.error(errorMessage(e));
            } finally {
              setBusy(false);
            }
          }}
        >
          <MessageSquare /> Register webhook & commands
        </Button>
        {steps && <ul className="space-y-2">{steps.map((st) => <Check key={st.step} ok={st.ok} label={st.step} hint={st.detail} />)}</ul>}
      </Card>
    </div>
  );
}

function AiSettings() {
  const c = useQuery(api.telegram.admin.aiConfig, {});
  const update = useMutation(api.telegram.admin.updateAiConfig);
  const [form, setForm] = useState<{ enabled: boolean; model: string; effort: string; dailyLimit: number; guidance: string } | null>(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    if (c && !form) setForm({ enabled: c.enabled, model: c.model, effort: c.effort, dailyLimit: c.dailyLimit, guidance: c.guidance });
  }, [c, form]);
  if (!c || !form) return <Skeleton className="h-64" />;
  return (
    <Card className="max-w-2xl space-y-5">
      <h2 className="flex items-center gap-2 font-display text-xl"><Sparkles className="size-5 text-gold" /> AI matchmaker</h2>
      {!c.keyConfigured && <p className="rounded-xl bg-warning/10 p-3 text-sm text-warning ring-1 ring-warning/30">ANTHROPIC_API_KEY is not set in Convex, so the matchmaker is off.</p>}
      <Switch id="ai-on" label="Enabled" description="Turn the matchmaker off everywhere (bot and Mini App) without redeploying." checked={form.enabled} onCheckedChange={(v) => setForm({ ...form, enabled: v })} />
      <div className="grid gap-4 sm:grid-cols-3">
        <Field label="Model" htmlFor="ai-model">
          <Select id="ai-model" value={form.model} onChange={(e) => setForm({ ...form, model: e.target.value })}>
            {c.models.map((m) => <option key={m} value={m}>{m}</option>)}
          </Select>
        </Field>
        <Field label="Effort" htmlFor="ai-effort" hint="Low suits chat.">
          <Select id="ai-effort" value={form.effort} onChange={(e) => setForm({ ...form, effort: e.target.value })}>
            {c.efforts.map((m) => <option key={m} value={m}>{humanize(m)}</option>)}
          </Select>
        </Field>
        <Field label="Daily messages per member" htmlFor="ai-limit">
          <Input id="ai-limit" type="number" min={1} max={500} value={form.dailyLimit} onChange={(e) => setForm({ ...form, dailyLimit: Number(e.target.value) })} />
        </Field>
      </div>
      <Field label="Extra guidance" htmlFor="ai-guidance" hint="Appended to the assistant's rules for new conversations (it can't override safety, privacy or no-fake-profiles rules). Up to 2,000 characters.">
        <Textarea id="ai-guidance" value={form.guidance} maxLength={2000} onChange={(e) => setForm({ ...form, guidance: e.target.value })} />
      </Field>
      <p className="text-xs text-muted">The assistant only sees public profile fields the member may already browse, never contact details. Changing the model starts fresh conversations.</p>
      <Button loading={busy} onClick={async () => { setBusy(true); try { await update(form); toast.success("Saved"); } catch (e) { toast.error(errorMessage(e)); } finally { setBusy(false); } }}>Save</Button>
    </Card>
  );
}
