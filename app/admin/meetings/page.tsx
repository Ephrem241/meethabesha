"use client";

import { useQuery } from "@/lib/rpc/react";
import { CalendarHeart, CheckCircle2, ChevronRight, LifeBuoy, XCircle } from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import { FilterBar, Table, TableSkeleton, Td } from "@/components/admin/table";
import { Field, Input } from "@/components/ui/input";
import { Card, EmptyState, PageHeader } from "@/components/ui/misc";
import { StatusBadge } from "@/components/ui/status-badge";
import { api } from "@/convex/_generated/api";
import { formatMeetingTime } from "@/convex/lib/meetings/time";
import type { MeetingStatus } from "@/convex/lib/validators";
import { cn } from "@/lib/utils";

type Tab = "assist" | "pending_owner_response" | "pending_subscriber_confirmation" | "confirmed" | "all" | "setup";

const TABS: { key: Tab; label: string }[] = [
  { key: "assist", label: "Needs help" },
  { key: "pending_owner_response", label: "Awaiting owner" },
  { key: "pending_subscriber_confirmation", label: "Awaiting member" },
  { key: "confirmed", label: "Confirmed" },
  { key: "all", label: "All" },
  { key: "setup", label: "Setup" },
];

const toTs = (date: string, endOfDay = false) => (date ? Date.parse(`${date}T${endOfDay ? "23:59:59" : "00:00:00"}Z`) + (endOfDay ? 1000 : 0) : undefined);

export default function AdminMeetingsPage() {
  const [tab, setTab] = useState<Tab>("assist");
  const [email, setEmail] = useState("");
  const [profileId, setProfileId] = useState("");
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const counts = useQuery(api.meetingAdmin.counts, {});

  return (
    <>
      <PageHeader
        eyebrow="Meetings"
        title="Meeting requests"
        description="Requests from members to profile owners. Owners answer through private links sent by WhatsApp and Telegram; nothing is confirmed until both sides agree."
      />
      <div className="no-scrollbar mb-4 inline-flex max-w-full overflow-x-auto rounded-full bg-plum p-1 ring-1 ring-line" role="tablist" aria-label="Meeting views">
        {TABS.map(({ key, label }) => (
          <button
            key={key}
            role="tab"
            aria-selected={tab === key}
            onClick={() => setTab(key)}
            className={cn("shrink-0 rounded-full px-4 py-2 text-sm transition", tab === key ? "bg-rose text-ivory" : "text-muted hover:text-ivory")}
          >
            {label}
            {key === "assist" && !!counts?.needsAssist && <span className="ml-1.5 rounded-full bg-gold px-1.5 text-[11px] font-semibold text-midnight">{counts.needsAssist}</span>}
          </button>
        ))}
      </div>

      {tab === "setup" ? (
        <SetupView />
      ) : (
        <>
          <FilterBar>
            <Field label="Member email" htmlFor="f-email" className="sm:w-64">
              <Input id="f-email" type="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="member@example.com" />
            </Field>
            <Field label="Profile ID" htmlFor="f-profile" className="sm:w-64">
              <Input id="f-profile" value={profileId} onChange={(e) => setProfileId(e.target.value)} placeholder="From the profile's admin URL" />
            </Field>
            <Field label="Meeting from" htmlFor="f-from" className="sm:w-44">
              <Input id="f-from" type="date" value={from} onChange={(e) => setFrom(e.target.value)} />
            </Field>
            <Field label="to" htmlFor="f-to" className="sm:w-44">
              <Input id="f-to" type="date" value={to} onChange={(e) => setTo(e.target.value)} />
            </Field>
          </FilterBar>
          <RequestList
            args={{
              status: tab === "all" || tab === "assist" ? undefined : (tab as MeetingStatus),
              needsAssist: tab === "assist" || undefined,
              subscriberEmail: email.trim() || undefined,
              profileId: profileId.trim() || undefined,
              from: toTs(from),
              to: toTs(to, true),
            }}
            assist={tab === "assist"}
          />
        </>
      )}
    </>
  );
}

function ChannelCell({ n }: { n: { status: string; lastError: string | null } | null }) {
  if (!n) return <span className="text-muted">—</span>;
  return (
    <span title={n.lastError ?? undefined}>
      <StatusBadge status={n.status} />
    </span>
  );
}

function RequestList({
  args,
  assist,
}: {
  args: { status?: MeetingStatus; needsAssist?: boolean; subscriberEmail?: string; profileId?: string; from?: number; to?: number };
  assist: boolean;
}) {
  const rows = useQuery(api.meetingAdmin.list, args);
  if (rows === undefined) return <TableSkeleton />;
  const visible = assist ? rows.filter((r) => r.status === "pending_owner_response") : rows;
  if (visible.length === 0) {
    return (
      <EmptyState
        icon={assist ? <LifeBuoy /> : <CalendarHeart />}
        title={assist ? "No requests need help" : "No meeting requests"}
        description={assist ? "Every waiting owner was reached on WhatsApp or Telegram." : "Nothing matches these filters."}
      />
    );
  }
  return (
    <Table head={["Profile", "Member", "When", "Status", "WhatsApp", "Telegram", ""]}>
      {visible.map((r) => {
        const at = r.confirmedStartAt ?? r.proposedStartAt ?? r.requestedStartAt;
        return (
          <tr key={r._id} className={cn(r.needsAdminAssist && r.status === "pending_owner_response" && "bg-gold/[0.04]")}>
            <Td>
              <span className="font-medium">{r.profile.name}</span>
              <span className="ml-2 font-mono text-xs text-muted">{r.profile.ref}</span>
            </Td>
            <Td truncate="sm">{r.subscriber.email ?? r.subscriber.name ?? "—"}</Td>
            <Td>{formatMeetingTime(at, r.timezone)}</Td>
            <Td>
              <StatusBadge status={r.status} />
              {r.needsAdminAssist && r.status === "pending_owner_response" && <span className="ml-1.5 text-xs text-gold">needs help</span>}
            </Td>
            <Td>
              <ChannelCell n={r.notifications.whatsapp} />
            </Td>
            <Td>
              <ChannelCell n={r.notifications.telegram} />
            </Td>
            <Td>
              <Link href={`/admin/meetings/${r._id}`} className="inline-flex min-h-11 items-center gap-1 text-sm text-gold hover:underline md:min-h-0">
                Open <ChevronRight className="size-4" aria-hidden />
              </Link>
            </Td>
          </tr>
        );
      })}
    </Table>
  );
}

const CONFIG_LABELS: { key: "tokenSecret" | "responseBaseUrl" | "whatsappRequests" | "whatsappUpdates" | "whatsappWebhook" | "telegramBot" | "telegramUsername"; label: string; detail: string }[] = [
  { key: "tokenSecret", label: "MEETING_RESPONSE_TOKEN_SECRET", detail: "Required. Without it members can't send meeting requests." },
  { key: "responseBaseUrl", label: "Response link address", detail: "MEETING_RESPONSE_BASE_URL or SITE_URL; must be https in production." },
  { key: "whatsappRequests", label: "WhatsApp: new-request template", detail: "WHATSAPP_ACCESS_TOKEN, WHATSAPP_PHONE_NUMBER_ID and WHATSAPP_TEMPLATE_MEETING_REQUEST." },
  { key: "whatsappUpdates", label: "WhatsApp: update template", detail: "WHATSAPP_TEMPLATE_MEETING_UPDATE (confirmations and cancellations)." },
  { key: "whatsappWebhook", label: "WhatsApp webhook", detail: "WHATSAPP_APP_SECRET and WHATSAPP_VERIFY_TOKEN, for delivery receipts and STOP replies." },
  { key: "telegramBot", label: "Telegram bot", detail: "TELEGRAM_BOT_TOKEN (shared with the member bot)." },
  { key: "telegramUsername", label: "Telegram bot username", detail: "TELEGRAM_BOT_USERNAME, for owner setup links." },
];

const REASON: Record<string, string> = {
  not_set_up: "No number",
  no_opt_in: "No opt-in recorded",
  opted_out: "Opted out",
  not_configured: "Not configured",
  not_linked: "Not linked",
  blocked: "Bot blocked",
};

function SetupView() {
  const config = useQuery(api.meetingAdmin.configStatus, {});
  const missing = useQuery(api.meetingAdmin.missingSetup, {});
  return (
    <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
      <Card>
        <h2 className="font-display text-xl">Configuration</h2>
        <p className="mt-1 text-sm text-muted">Convex environment variables. Values are never shown here.</p>
        {config === undefined ? (
          <TableSkeleton />
        ) : (
          <ul className="mt-3 divide-y divide-line">
            {CONFIG_LABELS.map(({ key, label, detail }) => (
              <li key={key} className="flex items-start gap-3 py-2.5 text-sm">
                {config[key] ? <CheckCircle2 className="mt-0.5 size-4 shrink-0 text-success" aria-label="Configured" /> : <XCircle className="mt-0.5 size-4 shrink-0 text-error" aria-label="Not configured" />}
                <span className="min-w-0">
                  <span className="font-medium">{label}</span>
                  <span className="block text-xs text-muted">{detail}</span>
                </span>
              </li>
            ))}
            <li className="py-2.5 text-xs text-muted">
              Graph API version: <span className="font-mono text-ivory/80">{config.whatsappApiVersion}</span> · Amharic WhatsApp template: {config.whatsappAmharicTemplate ? "yes" : "no (Amharic owners get English)"}
            </li>
          </ul>
        )}
      </Card>
      <Card>
        <h2 className="font-display text-xl">Owners we can’t reach</h2>
        <p className="mt-1 text-sm text-muted">Profiles that accept meeting requests but have no working WhatsApp or Telegram channel. Requests for them need an admin to pass the link on.</p>
        {missing === undefined ? (
          <TableSkeleton />
        ) : missing.length === 0 ? (
          <p className="mt-4 rounded-xl bg-success/[0.06] p-3 text-sm text-ivory/80 ring-1 ring-success/20">Every profile with meeting requests has at least one working channel.</p>
        ) : (
          <ul className="mt-3 divide-y divide-line">
            {missing.map((m) => (
              <li key={m.profileId} className="flex items-center justify-between gap-3 py-2.5 text-sm">
                <span className="min-w-0">
                  <span className="font-medium">{m.name}</span> <span className="font-mono text-xs text-muted">{m.ref}</span>
                  <span className="block text-xs text-muted">
                    WhatsApp: {REASON[m.whatsapp ?? ""] ?? m.whatsapp} · Telegram: {REASON[m.telegram ?? ""] ?? m.telegram}
                  </span>
                </span>
                <Link href={`/admin/profiles/${m.profileId}#meetings`} className="shrink-0 text-gold hover:underline">
                  Set up
                </Link>
              </li>
            ))}
          </ul>
        )}
      </Card>
    </div>
  );
}
