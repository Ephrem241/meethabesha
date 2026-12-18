"use client";

import { useMutation } from "@/lib/rpc/react";
import type { FunctionReturnType } from "convex/server";
import { CalendarCheck, CalendarClock, CalendarX, CheckCircle2, Clock, Globe, Lock, ShieldCheck, TriangleAlert } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { LogoMark } from "@/components/site/logo";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent } from "@/components/ui/dialog";
import { Field, Input, Textarea } from "@/components/ui/input";
import { Card, Skeleton } from "@/components/ui/misc";
import { api } from "@/convex/_generated/api";
import { t, type Locale, type MessageKey } from "@/convex/lib/i18n";
import { TEXT_LIMITS } from "@/convex/lib/meetings/limits";
import { addDays, formatMeetingTime, HOUR, localDateString, zonedTimeToUtc } from "@/convex/lib/meetings/time";
import { siteConfig } from "@/lib/site";
import { cn } from "@/lib/utils";

type OpenResult = FunctionReturnType<typeof api.meetingOwner.open>;
type View = Extract<OpenResult, { view: unknown }>["view"];
type LinkState = "invalid" | "expired" | "revoked" | "responded" | "closed" | "rate_limited" | "unavailable" | "slot_taken" | "error";

const STORAGE_KEY = "mh-meeting-link";
const TOKEN_RE = /^[A-Za-z0-9_-]{43}$/;

/**
 * Reads the private token from /meeting/respond/<token> (or, after a reload,
 * from this tab's session storage), then removes it from the address bar and
 * history. It is only ever sent to the backend in the body of a mutation.
 */
function takeToken(): string | null {
  const m = /^\/meeting\/respond\/([^/?#]+)\/?$/.exec(window.location.pathname);
  let token: string | null = m ? decodeURIComponent(m[1]) : null;
  try {
    if (token && TOKEN_RE.test(token)) sessionStorage.setItem(STORAGE_KEY, token);
    else if (!m) token = sessionStorage.getItem(STORAGE_KEY);
  } catch {
    // storage unavailable: a reload will need the original link again
  }
  if (window.location.pathname !== "/meeting/respond" || window.location.search || window.location.hash) {
    window.history.replaceState(null, "", "/meeting/respond");
  }
  return token;
}

const intlLocale = (l: Locale) => (l === "am" ? "am-ET" : "en-GB");

function monthYear(ym: string, l: Locale) {
  const [y, m] = ym.split("-").map(Number);
  try {
    return new Intl.DateTimeFormat(intlLocale(l), { month: "long", year: "numeric", timeZone: "UTC" }).format(Date.UTC(y, m - 1, 1));
  } catch {
    return ym;
  }
}

export function OwnerResponse() {
  const open = useMutation(api.meetingOwner.open);
  const respond = useMutation(api.meetingOwner.respond);
  const token = useRef<string | null>(null);
  const started = useRef(false);
  const [result, setResult] = useState<OpenResult | null>(null);
  const [failed, setFailed] = useState(false);
  const [lang, setLang] = useState<Locale | null>(null);
  const [mode, setMode] = useState<"view" | "propose">("view");
  const [confirm, setConfirm] = useState<"accept" | "decline" | null>(null);
  const [note, setNote] = useState("");
  const [date, setDate] = useState("");
  const [time, setTime] = useState("");
  const [formError, setFormError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState<"confirmed" | "declined" | "proposed" | null>(null);
  const [override, setOverride] = useState<LinkState | null>(null);

  useEffect(() => {
    if (started.current) return;
    started.current = true;
    token.current = takeToken();
    if (!token.current) {
      setResult({ state: "invalid" });
      return;
    }
    open({ token: token.current })
      .then(setResult)
      .catch(() => setFailed(true));
  }, [open]);

  const view: View | null = result && "view" in result ? (result.view ?? null) : null;
  const locale: Locale = lang ?? (view?.locale as Locale | undefined) ?? (result && "locale" in result ? (result.locale as Locale) : "en");
  const tr = (key: MessageKey, vars: Record<string, string | number> = {}) => t(locale, key, { site: siteConfig.name, ...vars });
  const fmt = (ts: number) => (view ? formatMeetingTime(ts, view.timezone, intlLocale(locale)) : "");

  const header = (
    <div className="mb-5 flex items-center justify-between gap-3">
      <span className="flex items-center gap-2.5">
        <LogoMark className="size-8" />
        <span className="font-display text-lg">{siteConfig.name}</span>
      </span>
      <div role="group" aria-label={tr("owner.page.language")} className="flex rounded-full bg-ivory/[0.05] p-0.5 ring-1 ring-line">
        {(["en", "am"] as const).map((l) => (
          <button
            key={l}
            type="button"
            aria-pressed={locale === l}
            onClick={() => setLang(l)}
            className={cn("min-h-9 rounded-full px-3 text-xs font-semibold transition", locale === l ? "bg-gold/20 text-gold" : "text-muted hover:text-ivory")}
          >
            {l === "en" ? "EN" : "አማ"}
          </button>
        ))}
      </div>
    </div>
  );

  const footer = (
    <div className="mt-5 space-y-2 text-xs leading-relaxed text-muted">
      <p className="flex items-start gap-2">
        <Lock className="mt-0.5 size-3.5 shrink-0 text-gold" aria-hidden /> {tr("owner.page.privacy")}
      </p>
      <p className="flex items-start gap-2">
        <ShieldCheck className="mt-0.5 size-3.5 shrink-0 text-success" aria-hidden /> {tr("owner.page.safety")}
      </p>
    </div>
  );

  // ---------- Loading and link problems ----------

  if (!result && !failed) {
    return (
      <>
        {header}
        <Card aria-busy="true">
          <p className="sr-only" role="status">
            {tr("owner.page.loading")}
          </p>
          <Skeleton className="h-8 w-2/3" />
          <Skeleton className="mt-4 h-4 w-full" />
          <Skeleton className="mt-2 h-4 w-5/6" />
          <Skeleton className="mt-6 h-24 w-full" />
          <Skeleton className="mt-6 h-12 w-full rounded-full" />
        </Card>
      </>
    );
  }

  const state: LinkState | "ok" = override ?? (failed ? "error" : (result!.state as LinkState | "ok"));
  if (done) {
    const key: MessageKey = done === "confirmed" ? "owner.done.confirmed" : done === "declined" ? "owner.done.declined" : "owner.done.proposed";
    const Icon = done === "declined" ? CalendarX : done === "confirmed" ? CalendarCheck : CalendarClock;
    return (
      <>
        {header}
        <StateCard icon={<Icon />} tone={done === "declined" ? "neutral" : "success"} title={tr(key)} />
        {footer}
      </>
    );
  }
  if (state !== "ok" && state !== "responded" && state !== "slot_taken") {
    const key = `owner.state.${state}` as MessageKey;
    return (
      <>
        {header}
        <StateCard icon={state === "closed" ? <CalendarX /> : <TriangleAlert />} tone={state === "closed" ? "neutral" : "warning"} title={tr(key)} />
        {footer}
      </>
    );
  }
  if (!view) return null;

  // ---------- The request ----------

  const send = async (action: "accept" | "decline" | "propose", startAt?: number) => {
    if (!token.current) return;
    setBusy(true);
    setFormError(null);
    try {
      const r = await respond({ token: token.current, action, startAt, note: note.trim() || undefined });
      setConfirm(null);
      if (r.ok) {
        setDone(r.status === "confirmed" ? "confirmed" : r.status === "declined" ? "declined" : "proposed");
        window.scrollTo({ top: 0, behavior: "smooth" });
      } else if (r.state === "invalid_input") {
        setFormError(r.code === "CONTACT_DETAILS_NOT_ALLOWED" ? tr("owner.page.noteHint") : (r.message ?? tr("owner.state.error")));
      } else if (r.state === "slot_taken") {
        setNotice(tr("owner.state.slot_taken"));
        setMode("propose");
      } else {
        setOverride(r.state as LinkState);
      }
    } catch {
      setFormError(tr("owner.state.error"));
    } finally {
      setBusy(false);
    }
  };

  const propose = () => {
    setFormError(null);
    const d = /^(\d{4})-(\d{2})-(\d{2})$/.exec(date);
    const tm = /^(\d{2}):(\d{2})$/.exec(time);
    if (!d || !tm) return setFormError(`${tr("owner.page.date")} / ${tr("owner.page.time")}`);
    const startAt = zonedTimeToUtc({ year: +d[1], month: +d[2], day: +d[3], hour: +tm[1], minute: +tm[2] }, view.timezone);
    if (startAt === null || startAt < Date.now() + 2 * HOUR) return setFormError(locale === "am" ? "እባክዎ ከአሁን ቢያንስ 2 ሰዓት በኋላ ያለ ሰዓት ይምረጡ።" : "Choose a time at least 2 hours from now.");
    if (+tm[2] % 15 !== 0) return setFormError(locale === "am" ? "እባክዎ በሩብ ሰዓት (00፣ 15፣ 30፣ 45) ይምረጡ።" : "Choose a time on the quarter hour (00, 15, 30 or 45).");
    void send("propose", startAt);
  };

  const now = Date.now();
  const minDate = localDateString(now, view.timezone);
  const maxDate = addDays(minDate, view.maxAdvanceDays);
  const shownAt = view.confirmedStartAt ?? view.proposedStartAt ?? view.requestedStartAt;

  return (
    <>
      {header}
      <Card>
        <p className="eyebrow">{tr("owner.page.title")}</p>
        <h1 className="mt-2 font-display text-[1.7rem] leading-tight sm:text-3xl">{view.profileName ?? siteConfig.name}</h1>
        <p className="mt-2 text-sm leading-relaxed text-muted">{tr("owner.page.intro")}</p>

        {state === "responded" && (
          <p className="mt-4 flex items-start gap-2 rounded-xl bg-success/[0.08] p-3 text-sm text-ivory/90 ring-1 ring-success/25" role="status">
            <CheckCircle2 className="mt-0.5 size-4 shrink-0 text-success" aria-hidden />
            <span>
              {tr("owner.state.responded")}
              {view.status === "confirmed" && view.confirmedStartAt && <span className="block text-xs text-muted">{tr("owner.status.confirmed", { time: fmt(view.confirmedStartAt) })}</span>}
              {view.status === "pending_subscriber_confirmation" && view.proposedStartAt && (
                <span className="block text-xs text-muted">{tr("owner.status.pending_subscriber_confirmation", { time: fmt(view.proposedStartAt) })}</span>
              )}
            </span>
          </p>
        )}

        <dl className="mt-5 divide-y divide-line text-sm">
          <Row label={tr("owner.page.from")}>
            <span className="font-medium">{view.requester.firstName ?? tr("owner.page.aMember")}</span>
            {view.requester.memberSince && <span className="block text-xs text-muted">{tr("owner.page.memberSince", { month: monthYear(view.requester.memberSince, locale) })}</span>}
          </Row>
          <Row label={tr("owner.page.when")}>
            <span className="font-medium">{fmt(view.status === "pending_owner_response" ? view.requestedStartAt : shownAt)}</span>
            <span className="mt-0.5 flex items-center gap-1 text-xs text-muted">
              <Globe className="size-3" aria-hidden /> {tr("owner.page.timezone", { zone: view.zoneLabel })}
            </span>
          </Row>
          <Row label={tr("owner.page.type")}>{tr(`owner.type.${view.meetingType}` as MessageKey)}</Row>
          {view.venueNote && <Row label={tr("owner.page.venue")}>{view.venueNote}</Row>}
          {view.message && (
            <Row label={tr("owner.page.message")}>
              <span className="whitespace-pre-line break-words text-ivory/85">{view.message}</span>
            </Row>
          )}
          {view.ownerNote && state === "responded" && <Row label={tr("owner.page.yourNote")}>{view.ownerNote}</Row>}
        </dl>

        {view.canRespond && state !== "responded" && (
          <>
            {view.respondBy && (
              <p className="mt-4 flex items-center gap-1.5 text-xs text-gold">
                <Clock className="size-3.5" aria-hidden /> {tr("owner.page.respondBy", { time: fmt(view.respondBy) })}
              </p>
            )}
            {notice && (
              <p className="mt-4 rounded-xl bg-warning/10 p-3 text-sm text-warning ring-1 ring-warning/30" role="alert">
                {notice}
              </p>
            )}

            <Field className="mt-5" label={tr("owner.page.note")} htmlFor="owner-note" hint={tr("owner.page.noteHint")}>
              <Textarea id="owner-note" rows={3} maxLength={TEXT_LIMITS.ownerNote} value={note} onChange={(e) => setNote(e.target.value)} className="min-h-20" />
            </Field>

            {mode === "propose" ? (
              <div className="mt-5 rounded-2xl bg-ivory/[0.03] p-4 ring-1 ring-line">
                <div className="grid gap-3 sm:grid-cols-2">
                  <Field label={tr("owner.page.date")} htmlFor="owner-date">
                    <Input id="owner-date" type="date" min={minDate} max={maxDate} value={date} onChange={(e) => setDate(e.target.value)} required />
                  </Field>
                  <Field label={tr("owner.page.time")} htmlFor="owner-time">
                    <Input id="owner-time" type="time" step={900} value={time} onChange={(e) => setTime(e.target.value)} required />
                  </Field>
                </div>
                <p className="mt-2 text-xs text-muted">{tr("owner.page.timezone", { zone: view.zoneLabel })}</p>
                <p className="mt-1 text-xs text-muted">{tr("owner.page.proposalHint")}</p>
                {formError && (
                  <p className="mt-3 text-sm text-error" role="alert">
                    {formError}
                  </p>
                )}
                <div className="mt-4 flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
                  <Button variant="ghost" onClick={() => setMode("view")} disabled={busy}>
                    {tr("owner.page.back")}
                  </Button>
                  <Button onClick={propose} loading={busy}>
                    {tr("owner.page.sendProposal")}
                  </Button>
                </div>
              </div>
            ) : (
              <>
                {formError && (
                  <p className="mt-3 text-sm text-error" role="alert">
                    {formError}
                  </p>
                )}
                <div className="mt-5 grid gap-2">
                  <Button size="lg" onClick={() => setConfirm("accept")}>
                    <CalendarCheck /> {tr("owner.page.accept")}
                  </Button>
                  <Button size="lg" variant="outline" onClick={() => setMode("propose")}>
                    <CalendarClock /> {tr("owner.page.propose")}
                  </Button>
                  <Button size="lg" variant="ghost" onClick={() => setConfirm("decline")}>
                    {tr("owner.page.decline")}
                  </Button>
                </div>
              </>
            )}
          </>
        )}
      </Card>
      {footer}

      <Dialog open={confirm !== null} onOpenChange={(o) => !o && setConfirm(null)}>
        <DialogContent
          title={confirm === "decline" ? tr("owner.page.declineTitle") : tr("owner.page.acceptTitle")}
          description={confirm === "decline" ? tr("owner.page.declineBody") : tr("owner.page.acceptBody", { time: fmt(view.requestedStartAt) })}
        >
          <div className="mt-6 flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
            <Button variant="ghost" onClick={() => setConfirm(null)} disabled={busy}>
              {tr("owner.page.back")}
            </Button>
            <Button variant={confirm === "decline" ? "danger" : "primary"} loading={busy} onClick={() => confirm && send(confirm)}>
              {confirm === "decline" ? tr("owner.page.decline") : tr("owner.page.accept")}
            </Button>
          </div>
        </DialogContent>
      </Dialog>
    </>
  );
}

function Row({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="py-3">
      <dt className="text-[11px] font-semibold uppercase tracking-[0.14em] text-muted">{label}</dt>
      <dd className="mt-1 break-words">{children}</dd>
    </div>
  );
}

function StateCard({ icon, title, tone }: { icon: React.ReactNode; title: string; tone: "success" | "warning" | "neutral" }) {
  const ring = tone === "success" ? "bg-success/15 text-success ring-success/30" : tone === "warning" ? "bg-warning/15 text-warning ring-warning/30" : "bg-ivory/8 text-ivory/80 ring-line";
  return (
    <Card className="text-center" role="status">
      <div className={cn("mx-auto grid size-14 place-items-center rounded-2xl ring-1 [&_svg]:size-7", ring)}>{icon}</div>
      <p className="mx-auto mt-5 max-w-sm font-display text-xl leading-snug">{title}</p>
    </Card>
  );
}

