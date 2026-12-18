"use client";

import { useMutation, useQuery } from "@/lib/rpc/react";
import { ArrowLeft, CalendarHeart, Check, CheckCircle2, HandHeart, Info, MapPin, ShieldCheck, Video, type LucideIcon } from "lucide-react";
import Link from "next/link";
import { useMemo, useState } from "react";
import { toast } from "sonner";
import { MeetingCalendar, TimeSlotPicker } from "@/components/meetings/meeting-calendar";
import { MeetingStatusPill, MEETING_TYPE_HINT, MEETING_TYPE_LABEL } from "@/components/meetings/meeting-status";
import { MeetingTime } from "@/components/meetings/meeting-time";
import { ProfilePhoto } from "@/components/profile/profile-photo";
import { TierBadge } from "@/components/profile/tier-badge";
import { Button } from "@/components/ui/button";
import { Field, Input, Textarea } from "@/components/ui/input";
import { Card, EmptyState, Skeleton } from "@/components/ui/misc";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { TEXT_LIMITS } from "@/convex/lib/meetings/limits";
import { DAY, formatClock, formatMeetingDate, localDateString } from "@/convex/lib/meetings/time";
import type { MeetingType } from "@/convex/lib/validators";
import { useAuthorizedPhotos } from "@/hooks/use-authorized-photos";
import { useImageBucket } from "@/hooks/use-image-bucket";
import { parseError } from "@/lib/errors";
import { cn } from "@/lib/utils";

const TYPE_ICON: Record<MeetingType, LucideIcon> = { public_place: MapPin, video: Video, other: HandHeart };
const STEPS = ["Date & time", "Details", "Review"] as const;

export function MeetingRequestForm({ profileId }: { profileId: string }) {
  const bucket = useImageBucket();
  const info = useQuery(api.meetings.bookingInfo, { profileId, bucket });
  const originals = useAuthorizedPhotos([profileId]);
  const create = useMutation(api.meetings.create);

  const [step, setStep] = useState(0);
  const [date, setDate] = useState<string | null>(null);
  const [slot, setSlot] = useState<number | null>(null);
  const [type, setType] = useState<MeetingType | null>(null);
  const [venue, setVenue] = useState("");
  const [message, setMessage] = useState("");
  const [errors, setErrors] = useState<Partial<Record<"slot" | "type" | "message" | "venue" | "form", string>>>({});
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState<Id<"meetingRequests"> | null>(null);

  const ok = info?.ok ? info : null;
  const byDate = useMemo(() => {
    const m = new Map<string, number[]>();
    if (!ok) return m;
    for (const s of ok.slots) {
      const d = localDateString(s, ok.timezone);
      m.set(d, [...(m.get(d) ?? []), s]);
    }
    return m;
  }, [ok]);
  const counts = useMemo(() => new Map([...byDate].map(([d, s]) => [d, s.length])), [byDate]);
  const available = useMemo(() => new Set(byDate.keys()), [byDate]);

  if (info === undefined) return <FormSkeleton />;
  if (!info.ok) return <Unavailable code={info.code} profileId={profileId} />;
  const data = info;
  if (data.activeRequestId && !done) {
    return (
      <Shell profileId={profileId}>
        <EmptyState
          icon={<CalendarHeart />}
          title="You already have a request"
          description={`You can only have one meeting request with ${data.profile.displayName} at a time.`}
          action={
            <Button asChild>
              <Link href={`/dashboard/meetings/${data.activeRequestId}`}>View your request</Link>
            </Button>
          }
        />
      </Shell>
    );
  }

  const tz = data.timezone;
  const now = Date.now();
  const today = localDateString(now, tz);
  const lastDate = localDateString(now + data.maxAdvanceDays * DAY, tz);
  const chosenDate = date ?? [...available].sort()[0] ?? null;
  const daySlots = chosenDate ? (byDate.get(chosenDate) ?? []) : [];
  const photo = originals[profileId]?.[0] ?? data.profile.thumbnailUrl;
  const showVenue = type === "public_place" || type === "other";

  const next = () => {
    if (step === 0) {
      if (slot === null || !data.slots.includes(slot)) return setErrors({ slot: "Choose a date and time." });
    }
    if (step === 1) {
      const e: typeof errors = {};
      if (!type) e.type = "Choose how you'd like to meet.";
      if (message.length > TEXT_LIMITS.message) e.message = `At most ${TEXT_LIMITS.message} characters.`;
      if (venue.length > TEXT_LIMITS.venue) e.venue = `At most ${TEXT_LIMITS.venue} characters.`;
      if (Object.keys(e).length) return setErrors(e);
    }
    setErrors({});
    setStep((s) => Math.min(2, s + 1));
  };

  const submit = async () => {
    if (slot === null || !type) return;
    setBusy(true);
    setErrors({});
    try {
      const { requestId } = await create({ profileId, startAt: slot, meetingType: type, message: message.trim() || undefined, venueNote: showVenue ? venue.trim() || undefined : undefined });
      setDone(requestId);
      window.scrollTo({ top: 0, behavior: "smooth" });
    } catch (err) {
      const { code, message: msg } = parseError(err);
      const field = (err as { data?: { field?: string } }).data?.field;
      if (code === "SLOT_UNAVAILABLE" || code === "SUBSCRIBER_CONFLICT") {
        setSlot(null);
        setStep(0);
        setErrors({ slot: msg });
      } else if (code === "CONTACT_DETAILS_NOT_ALLOWED" || code === "TEXT_TOO_LONG") {
        setStep(1);
        setErrors(field === "venue" ? { venue: msg } : { message: msg });
      } else {
        setErrors({ form: msg });
        toast.error(msg);
      }
    } finally {
      setBusy(false);
    }
  };

  if (done) {
    return (
      <Shell profileId={profileId}>
        <Card className="relative overflow-hidden text-center">
          <div className="pointer-events-none absolute -top-24 left-1/2 size-56 -translate-x-1/2 rounded-full bg-success/15 blur-3xl" aria-hidden />
          <div className="relative mx-auto grid size-14 place-items-center rounded-2xl bg-success/15 text-success ring-1 ring-success/30">
            <CheckCircle2 className="size-7" />
          </div>
          <h1 className="relative mt-5 font-display text-3xl">Request sent</h1>
          <div className="relative mt-3 flex justify-center">
            <MeetingStatusPill status="pending_owner_response" />
          </div>
          <p className="relative mx-auto mt-4 max-w-md text-sm leading-relaxed text-muted" role="status">
            We’ve sent your request to {data.profile.displayName} privately. It is <strong className="text-ivory">not confirmed</strong> until they accept. We’ll let you know as soon as there’s an answer.
          </p>
          {slot !== null && <MeetingTime at={slot} end={slot + data.slotDuration * 60_000} timeZone={tz} className="relative mt-5" />}
          <div className="relative mt-7 flex flex-col gap-2 sm:flex-row sm:justify-center">
            <Button asChild>
              <Link href={`/dashboard/meetings/${done}`}>View request</Link>
            </Button>
            <Button asChild variant="secondary">
              <Link href="/dashboard/meetings">My meetings</Link>
            </Button>
          </div>
        </Card>
      </Shell>
    );
  }

  return (
    <Shell profileId={profileId}>
      <div className="mb-5 flex items-center gap-4">
        <div className="relative size-16 shrink-0 overflow-hidden rounded-2xl ring-1 ring-gold/25">
          <ProfilePhoto src={photo} name={data.profile.displayName} sizes="64px" className="size-full object-cover" unoptimized={!!originals[profileId]?.[0]} />
        </div>
        <div className="min-w-0">
          <p className="eyebrow">Request a meeting</p>
          <h1 className="truncate font-display text-[1.75rem] leading-tight sm:text-3xl">{data.profile.displayName}</h1>
          <div className="mt-1 flex flex-wrap items-center gap-2 text-xs text-muted">
            <TierBadge tier={data.profile.category} />
            <span className="inline-flex items-center gap-1">
              <MapPin className="size-3" aria-hidden /> {data.profile.city}
            </span>
          </div>
        </div>
      </div>

      <ol className="mb-5 grid grid-cols-3 gap-2" aria-label="Progress">
        {STEPS.map((label, i) => (
          <li key={label} aria-current={i === step ? "step" : undefined} className="min-w-0">
            <div className={cn("h-1 rounded-full transition-colors", i <= step ? "bg-gradient-to-r from-rose to-gold" : "bg-ivory/10")} />
            <p className={cn("mt-1.5 truncate text-[11px] font-semibold uppercase tracking-[0.12em]", i === step ? "text-ivory" : "text-muted")}>
              {i < step && <Check className="mr-1 inline size-3 text-gold" aria-hidden />}
              {label}
            </p>
          </li>
        ))}
      </ol>

      <p className="mb-5 flex items-start gap-2 rounded-2xl bg-gold/[0.06] px-4 py-3 text-xs leading-relaxed text-ivory/80 ring-1 ring-gold/20">
        <Info className="mt-0.5 size-3.5 shrink-0 text-gold" aria-hidden />
        <span>
          This is a request, not a booking. Nothing is confirmed until {data.profile.displayName} accepts. Requests are free: they don’t use a contact unlock, and your phone number and email are never shared.
        </span>
      </p>

      {step === 0 && (
        <Card>
          <h2 className="font-display text-xl">Pick a day</h2>
          <p className="mt-1 text-xs text-muted">Times are shown in {data.zoneLabel}.</p>
          {data.slots.length === 0 ? (
            <p className="mt-6 rounded-xl bg-ivory/[0.04] p-4 text-sm text-muted ring-1 ring-line">There are no open times in the next {data.maxAdvanceDays} days. Please check back later.</p>
          ) : (
            <>
              <div className="mt-4">
                <MeetingCalendar
                  available={available}
                  counts={counts}
                  value={chosenDate}
                  onChange={(d) => {
                    setDate(d);
                    setSlot(null);
                  }}
                  today={today}
                  lastDate={lastDate}
                />
              </div>
              {chosenDate && (
                <div className="mt-5">
                  <h3 className="text-sm font-medium" id="slot-label">
                    {formatMeetingDate(daySlots[0] ?? now, tz)}
                  </h3>
                  <p className="mb-3 text-xs text-muted">{data.slotDuration}-minute meetings</p>
                  <TimeSlotPicker
                    slots={daySlots}
                    value={slot}
                    onChange={(s) => {
                      setSlot(s);
                      setErrors({});
                    }}
                    format={(s) => formatClock(s, tz)}
                    label={`Available times on ${formatMeetingDate(daySlots[0] ?? now, tz)}`}
                  />
                </div>
              )}
              {slot !== null && <MeetingTime at={slot} end={slot + data.slotDuration * 60_000} timeZone={tz} size="sm" className="mt-4 rounded-xl bg-ivory/[0.04] p-3 ring-1 ring-line" />}
            </>
          )}
          {errors.slot && (
            <p className="mt-3 text-sm text-error" role="alert">
              {errors.slot}
            </p>
          )}
        </Card>
      )}

      {step === 1 && (
        <Card>
          <h2 className="font-display text-xl">How would you like to meet?</h2>
          <div role="radiogroup" aria-label="Meeting type" aria-describedby={errors.type ? "type-error" : undefined} className="mt-4 grid gap-2">
            {data.allowedTypes.map((t) => {
              const Icon = TYPE_ICON[t];
              const checked = type === t;
              return (
                <button
                  key={t}
                  type="button"
                  role="radio"
                  aria-checked={checked}
                  onClick={() => setType(t)}
                  className={cn(
                    "flex min-h-14 items-start gap-3 rounded-2xl p-4 text-left ring-1 ring-inset transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-gold/70",
                    checked ? "bg-gold/10 ring-gold/60" : "bg-ivory/[0.03] ring-line hover:ring-gold/30",
                  )}
                >
                  <span className={cn("grid size-9 shrink-0 place-items-center rounded-xl ring-1", checked ? "bg-gold/20 text-gold ring-gold/40" : "bg-ivory/5 text-ivory/70 ring-line")}>
                    <Icon className="size-4" aria-hidden />
                  </span>
                  <span>
                    <span className="block text-sm font-medium">{MEETING_TYPE_LABEL[t]}</span>
                    <span className="mt-0.5 block text-xs text-muted">{MEETING_TYPE_HINT[t]}</span>
                  </span>
                </button>
              );
            })}
          </div>
          {errors.type && (
            <p id="type-error" className="mt-2 text-xs text-error" role="alert">
              {errors.type}
            </p>
          )}
          {showVenue && (
            <Field className="mt-5" label="Suggest a public place (optional)" htmlFor="venue" hint="A café, restaurant or hotel lobby. Never a home address." error={errors.venue}>
              <Input id="venue" value={venue} maxLength={TEXT_LIMITS.venue} onChange={(e) => setVenue(e.target.value)} placeholder="e.g. Tomoca, Piassa" aria-invalid={!!errors.venue} autoComplete="off" />
            </Field>
          )}
          <Field className="mt-5" label="Introduce yourself (optional)" htmlFor="intro" error={errors.message} hint="Don't include phone numbers, emails or social media handles.">
            <Textarea id="intro" rows={4} maxLength={TEXT_LIMITS.message} value={message} onChange={(e) => setMessage(e.target.value)} placeholder="A short, friendly hello…" aria-invalid={!!errors.message} />
          </Field>
          <p className="mt-1 text-right text-[11px] tabular-nums text-muted" aria-live="polite">
            {message.length}/{TEXT_LIMITS.message}
          </p>
        </Card>
      )}

      {step === 2 && slot !== null && type && (
        <Card>
          <h2 className="font-display text-xl">Review your request</h2>
          <dl className="mt-4 divide-y divide-line text-sm">
            <div className="py-3">
              <dt className="text-[11px] font-semibold uppercase tracking-[0.14em] text-muted">When</dt>
              <dd className="mt-1">
                <MeetingTime at={slot} end={slot + data.slotDuration * 60_000} timeZone={tz} />
              </dd>
            </div>
            <div className="py-3">
              <dt className="text-[11px] font-semibold uppercase tracking-[0.14em] text-muted">Meeting type</dt>
              <dd className="mt-1">{MEETING_TYPE_LABEL[type]}</dd>
            </div>
            {showVenue && venue.trim() && (
              <div className="py-3">
                <dt className="text-[11px] font-semibold uppercase tracking-[0.14em] text-muted">Suggested place</dt>
                <dd className="mt-1 break-words">{venue.trim()}</dd>
              </div>
            )}
            {message.trim() && (
              <div className="py-3">
                <dt className="text-[11px] font-semibold uppercase tracking-[0.14em] text-muted">Your message</dt>
                <dd className="mt-1 whitespace-pre-line break-words text-ivory/85">{message.trim()}</dd>
              </div>
            )}
          </dl>
          <p className="mt-4 flex items-start gap-2 text-xs leading-relaxed text-muted">
            <ShieldCheck className="mt-0.5 size-3.5 shrink-0 text-success" aria-hidden />
            Meet in a busy public place or by video, tell someone you trust where you’ll be, and never send money.
          </p>
          {errors.form && (
            <p className="mt-3 text-sm text-error" role="alert">
              {errors.form}
            </p>
          )}
        </Card>
      )}

      <div className="mt-5 flex flex-col-reverse gap-2 sm:flex-row sm:justify-between">
        {step === 0 ? (
          <Button asChild variant="ghost">
            <Link href={`/profiles/${profileId}`}>Cancel</Link>
          </Button>
        ) : (
          <Button variant="ghost" onClick={() => setStep((s) => s - 1)} disabled={busy}>
            <ArrowLeft /> Back
          </Button>
        )}
        {step < 2 ? (
          <Button size="lg" onClick={next} disabled={step === 0 && data.slots.length === 0}>
            Continue
          </Button>
        ) : (
          <Button size="lg" onClick={submit} loading={busy}>
            <CalendarHeart /> Send request
          </Button>
        )}
      </div>
    </Shell>
  );
}

function Shell({ profileId, children }: { profileId: string; children: React.ReactNode }) {
  return (
    <div className="mx-auto max-w-xl px-4 py-4 sm:px-6 sm:py-8">
      <Link href={`/profiles/${profileId}`} className="-ml-2 mb-3 inline-flex min-h-11 items-center gap-2 rounded-full px-3 text-sm text-muted transition hover:bg-ivory/6 hover:text-ivory">
        <ArrowLeft className="size-4" /> Back to profile
      </Link>
      {children}
    </div>
  );
}

function FormSkeleton() {
  return (
    <div className="mx-auto max-w-xl space-y-4 px-4 py-8 sm:px-6" aria-busy="true" aria-label="Loading">
      <div className="flex items-center gap-4">
        <Skeleton className="size-16 rounded-2xl" />
        <div className="flex-1 space-y-2">
          <Skeleton className="h-3 w-24" />
          <Skeleton className="h-7 w-40" />
        </div>
      </div>
      <Skeleton className="h-2 w-full" />
      <Skeleton className="h-96 w-full rounded-[var(--radius-card)]" />
    </div>
  );
}

const UNAVAILABLE: Record<string, { title: string; description: string; plans?: boolean }> = {
  NO_SUBSCRIPTION: { title: "Membership needed", description: "Meeting requests are for members with an active membership that includes this profile.", plans: true },
  TIER_REQUIRED: { title: "Upgrade to request a meeting", description: "Your current membership doesn't include this profile's category.", plans: true },
  MEETINGS_DISABLED: { title: "Not accepting requests", description: "This profile isn't accepting meeting requests right now." },
  MEETINGS_NOT_CONFIGURED: { title: "Coming soon", description: "Meeting requests aren't available yet. Please try again later." },
  NOT_AVAILABLE: { title: "Profile not available", description: "This profile is no longer available." },
};

function Unavailable({ code, profileId }: { code: string; profileId: string }) {
  const c = UNAVAILABLE[code] ?? UNAVAILABLE.NOT_AVAILABLE;
  return (
    <Shell profileId={profileId}>
      <EmptyState
        icon={<CalendarHeart />}
        title={c.title}
        description={c.description}
        action={
          c.plans ? (
            <Button asChild>
              <Link href="/plans">View plans</Link>
            </Button>
          ) : (
            <Button asChild variant="secondary">
              <Link href="/profiles">Discover profiles</Link>
            </Button>
          )
        }
      />
    </Shell>
  );
}
