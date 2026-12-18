"use client";

import { useMutation, useQuery } from "@/lib/rpc/react";
import type { FunctionReturnType } from "convex/server";
import { CalendarHeart, CheckCircle2, Copy, Plus, Send, Trash2, XCircle } from "lucide-react";
import { useEffect, useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent } from "@/components/ui/dialog";
import { Field, Input, Select, Textarea } from "@/components/ui/input";
import { Badge, Card, Skeleton, Switch } from "@/components/ui/misc";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { MAX_ADVANCE_DAYS, MEETING_TYPES, MIN_NOTICE_HOURS, SLOT_DURATIONS, type WeeklyWindow } from "@/convex/lib/meetings/availability";
import { clockToMinutes, DEFAULT_TIMEZONE, isValidDateString, isValidTimeZone, minutesToClock } from "@/convex/lib/meetings/time";
import type { MeetingType } from "@/convex/lib/validators";
import { useViewer } from "@/hooks/use-viewer";
import { errorMessage } from "@/lib/errors";
import { formatDateTime } from "@/lib/utils";
import { MEETING_TYPE_LABEL } from "../meetings/meeting-status";

const WEEKDAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
const ZONES = [DEFAULT_TIMEZONE, "Africa/Nairobi", "Europe/London", "Europe/Berlin", "Europe/Stockholm", "Asia/Dubai", "America/New_York", "America/Chicago", "America/Los_Angeles", "America/Toronto", "Australia/Melbourne"];
const REASON: Record<string, string> = {
  not_set_up: "No number saved",
  no_opt_in: "Opt-in not recorded",
  opted_out: "Owner opted out",
  not_configured: "Not configured on the server",
  not_linked: "Not linked",
  blocked: "Owner blocked the bot",
};

type Form = {
  enabled: boolean;
  timezone: string;
  windows: { weekday: number; start: string; end: string }[];
  blockedDates: string[];
  slotDuration: number;
  bufferDuration: number;
  minNoticeHours: string;
  maxAdvanceDays: string;
  allowedTypes: MeetingType[];
};

/** Meeting availability and owner notification setup for one profile (admin profile page). */
export function MeetingSetupCard({ profileId }: { profileId: Id<"profiles"> }) {
  const { viewer } = useViewer();
  const allowed = !!viewer?.permissions.includes("meetings.read");
  const data = useQuery(api.meetingAdmin.profileSetup, allowed ? { profileId } : "skip");
  if (!allowed) return null;
  return (
    <Card className="mt-5" id="meetings">
      <h2 className="flex items-center gap-2 font-display text-xl">
        <CalendarHeart className="size-5 text-gold" aria-hidden /> Meeting requests
      </h2>
      <p className="mt-1 text-sm text-muted">
        When on, members whose plan covers this profile can request a meeting at the times below. The owner answers through a private link sent by WhatsApp and/or Telegram.
      </p>
      {data === undefined ? <Skeleton className="mt-4 h-72" /> : <SetupBody profileId={profileId} data={data} />}
    </Card>
  );
}

type SetupData = FunctionReturnType<typeof api.meetingAdmin.profileSetup>;

function SetupBody({ profileId, data }: { profileId: Id<"profiles">; data: SetupData }) {
  const save = useMutation(api.meetingAdmin.saveAvailability);
  const [form, setForm] = useState<Form | null>(null);
  const [newDate, setNewDate] = useState("");
  const [busy, setBusy] = useState<string | null>(null);
  const can = data.permissions;

  useEffect(() => {
    if (form) return;
    const a = data.availability;
    setForm({
      enabled: a.enabled,
      timezone: a.timezone,
      windows: a.weeklyAvailability.map((w) => ({ weekday: w.weekday, start: minutesToClock(w.startMin), end: minutesToClock(w.endMin) })),
      blockedDates: a.blockedDates,
      slotDuration: a.slotDuration,
      bufferDuration: a.bufferDuration,
      minNoticeHours: String(a.minNoticeHours),
      maxAdvanceDays: String(a.maxAdvanceDays),
      allowedTypes: a.allowedTypes,
    });
  }, [data, form]);

  if (!form) return <Skeleton className="mt-4 h-72" />;
  const set = <K extends keyof Form>(k: K, v: Form[K]) => setForm({ ...form, [k]: v });

  const submit = async () => {
    if (!isValidTimeZone(form.timezone)) return toast.error("Choose a valid time zone, e.g. Africa/Addis_Ababa.");
    const windows: WeeklyWindow[] = [];
    for (const w of form.windows) {
      const startMin = clockToMinutes(w.start);
      const endMin = w.end === "00:00" ? 24 * 60 : clockToMinutes(w.end);
      if (startMin === null || endMin === null || endMin <= startMin) return toast.error(`${WEEKDAYS[w.weekday]}: the end time must be after the start time.`);
      windows.push({ weekday: w.weekday, startMin, endMin });
    }
    setBusy("save");
    try {
      await save({
        profileId,
        enabled: form.enabled,
        timezone: form.timezone.trim(),
        weeklyAvailability: windows,
        blockedDates: form.blockedDates,
        slotDuration: form.slotDuration,
        bufferDuration: form.bufferDuration,
        minNoticeHours: Number(form.minNoticeHours),
        maxAdvanceDays: Number(form.maxAdvanceDays),
        allowedTypes: form.allowedTypes,
      });
      toast.success("Meeting settings saved");
    } catch (err) {
      toast.error(errorMessage(err));
    } finally {
      setBusy(null);
    }
  };

  const disabled = !can.canManage;
  return (
    <div className="mt-4 space-y-6">
      <ConfigNotice config={data.config} />
      <fieldset disabled={disabled} className="space-y-5">
        <legend className="sr-only">Availability</legend>
        <div className="rounded-xl bg-midnight/40 p-4 ring-1 ring-line">
          <Switch checked={form.enabled} onCheckedChange={(v) => set("enabled", v)} label="Accept meeting requests" description="Turning this off stops new requests. Requests already in progress continue." disabled={disabled} />
        </div>

        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Time zone" htmlFor="mt-tz" hint="The owner's local zone. All times below are in this zone.">
            <Input id="mt-tz" list="mt-tz-list" value={form.timezone} onChange={(e) => set("timezone", e.target.value)} aria-invalid={!isValidTimeZone(form.timezone)} />
            <datalist id="mt-tz-list">
              {ZONES.map((z) => (
                <option key={z} value={z} />
              ))}
            </datalist>
          </Field>
          <Field label="Meeting length" htmlFor="mt-len">
            <Select id="mt-len" value={form.slotDuration} onChange={(e) => set("slotDuration", Number(e.target.value))}>
              {SLOT_DURATIONS.map((d) => (
                <option key={d} value={d}>
                  {d} minutes
                </option>
              ))}
            </Select>
          </Field>
          <Field label="Free time between meetings" htmlFor="mt-buf">
            <Select id="mt-buf" value={form.bufferDuration} onChange={(e) => set("bufferDuration", Number(e.target.value))}>
              {[0, 15, 30, 45, 60, 90, 120].map((d) => (
                <option key={d} value={d}>
                  {d} minutes
                </option>
              ))}
            </Select>
          </Field>
          <Field label="Minimum notice (hours)" htmlFor="mt-notice">
            <Input id="mt-notice" type="number" min={MIN_NOTICE_HOURS.min} max={MIN_NOTICE_HOURS.max} value={form.minNoticeHours} onChange={(e) => set("minNoticeHours", e.target.value)} />
          </Field>
          <Field label="Bookable up to (days ahead)" htmlFor="mt-adv">
            <Input id="mt-adv" type="number" min={MAX_ADVANCE_DAYS.min} max={MAX_ADVANCE_DAYS.max} value={form.maxAdvanceDays} onChange={(e) => set("maxAdvanceDays", e.target.value)} />
          </Field>
        </div>

        <div>
          <p className="mb-2 text-[13px] font-medium text-ivory/85">Meeting types</p>
          <div className="flex flex-wrap gap-2">
            {MEETING_TYPES.map((t) => {
              const on = form.allowedTypes.includes(t);
              return (
                <button
                  key={t}
                  type="button"
                  aria-pressed={on}
                  onClick={() => set("allowedTypes", on ? form.allowedTypes.filter((x) => x !== t) : [...form.allowedTypes, t])}
                  className={on ? "min-h-11 rounded-full bg-gold/15 px-4 text-sm text-gold ring-1 ring-gold/40" : "min-h-11 rounded-full px-4 text-sm text-muted ring-1 ring-line hover:text-ivory"}
                >
                  {MEETING_TYPE_LABEL[t]}
                </button>
              );
            })}
          </div>
        </div>

        <div>
          <p className="mb-2 text-[13px] font-medium text-ivory/85">Weekly times</p>
          {form.windows.length === 0 && <p className="mb-2 text-xs text-muted">No times yet. Add at least one before turning meeting requests on.</p>}
          <ul className="space-y-2">
            {form.windows.map((w, i) => (
              <li key={i} className="grid grid-cols-[1fr_auto] gap-2 rounded-xl bg-midnight/40 p-2 ring-1 ring-line sm:grid-cols-[10rem_1fr_1fr_auto] sm:items-center">
                <Select aria-label="Day" value={w.weekday} onChange={(e) => set("windows", form.windows.map((x, j) => (j === i ? { ...x, weekday: Number(e.target.value) } : x)))} className="col-span-2 sm:col-span-1">
                  {WEEKDAYS.map((d, n) => (
                    <option key={d} value={n}>
                      {d}
                    </option>
                  ))}
                </Select>
                <Input aria-label="From" type="time" step={900} value={w.start} onChange={(e) => set("windows", form.windows.map((x, j) => (j === i ? { ...x, start: e.target.value } : x)))} />
                <Input aria-label="Until" type="time" step={900} value={w.end} onChange={(e) => set("windows", form.windows.map((x, j) => (j === i ? { ...x, end: e.target.value } : x)))} />
                <Button type="button" variant="ghost" size="icon" aria-label={`Remove ${WEEKDAYS[w.weekday]} ${w.start}–${w.end}`} onClick={() => set("windows", form.windows.filter((_, j) => j !== i))}>
                  <Trash2 />
                </Button>
              </li>
            ))}
          </ul>
          <Button type="button" variant="secondary" size="sm" className="mt-2" onClick={() => set("windows", [...form.windows, { weekday: 6, start: "14:00", end: "18:00" }])}>
            <Plus /> Add time window
          </Button>
        </div>

        <div>
          <p className="mb-2 text-[13px] font-medium text-ivory/85">Blocked dates</p>
          <div className="flex flex-wrap gap-2">
            {form.blockedDates.map((d) => (
              <span key={d} className="inline-flex items-center gap-1 rounded-full bg-ivory/[0.06] py-1 pl-3 pr-1 text-xs ring-1 ring-line">
                {d}
                <button type="button" onClick={() => set("blockedDates", form.blockedDates.filter((x) => x !== d))} className="grid size-7 place-items-center rounded-full hover:bg-ivory/10" aria-label={`Unblock ${d}`}>
                  <XCircle className="size-3.5" />
                </button>
              </span>
            ))}
          </div>
          <div className="mt-2 flex gap-2">
            <Input aria-label="Date to block" type="date" value={newDate} onChange={(e) => setNewDate(e.target.value)} className="sm:w-48" />
            <Button
              type="button"
              variant="secondary"
              onClick={() => {
                if (!isValidDateString(newDate)) return;
                set("blockedDates", [...new Set([...form.blockedDates, newDate])].sort());
                setNewDate("");
              }}
            >
              Block date
            </Button>
          </div>
        </div>

        {can.canManage && (
          <Button onClick={submit} loading={busy === "save"}>
            Save meeting settings
          </Button>
        )}
      </fieldset>

      <OwnerChannels profileId={profileId} data={data} />
    </div>
  );
}

function ConfigNotice({ config }: { config: SetupData["config"] }) {
  if (config.tokenSecret && config.responseBaseUrl) return null;
  return (
    <p className="rounded-xl bg-warning/10 p-3 text-sm text-warning ring-1 ring-warning/30">
      Meeting requests can’t be sent yet: the server is missing {!config.tokenSecret ? "MEETING_RESPONSE_TOKEN_SECRET" : "a valid https response-link address"}. See Meetings → Setup.
    </p>
  );
}

function ChannelBadge({ state }: { state: { deliverable: boolean; reason: string | null } }) {
  return state.deliverable ? (
    <Badge tone="success">
      <CheckCircle2 /> Ready
    </Badge>
  ) : (
    <Badge tone="warning">{REASON[state.reason ?? ""] ?? state.reason}</Badge>
  );
}

function OwnerChannels({ profileId, data }: { profileId: Id<"profiles">; data: SetupData }) {
  const setNumber = useMutation(api.meetingAdmin.setOwnerWhatsApp);
  const optIn = useMutation(api.meetingAdmin.recordWhatsAppOptIn);
  const optOut = useMutation(api.meetingAdmin.recordWhatsAppOptOut);
  const setLocale = useMutation(api.meetingAdmin.setOwnerLocale);
  const createLink = useMutation(api.meetingAdmin.createOwnerTelegramLink);
  const unlink = useMutation(api.meetingAdmin.unlinkOwnerTelegram);
  const o = data.owner;
  const can = data.permissions;
  const [number, setNumberValue] = useState(can.canSeeNumber ? (o.whatsapp ?? "") : "");
  const [source, setSource] = useState("");
  const [busy, setBusy] = useState<string | null>(null);
  const [link, setLink] = useState<{ deepLink: string; expiresAt: number } | null>(null);

  const run = async (key: string, fn: () => Promise<unknown>, ok: string) => {
    setBusy(key);
    try {
      await fn();
      toast.success(ok);
      return true;
    } catch (err) {
      toast.error(errorMessage(err));
      return false;
    } finally {
      setBusy(null);
    }
  };

  return (
    <div className="border-t border-line pt-5">
      <h3 className="font-display text-lg">Owner notifications</h3>
      <p className="mt-1 text-xs text-muted">Separate from the contact details members unlock. Only ever used to send this owner their private meeting links.</p>

      <div className="mt-4 grid gap-4 sm:grid-cols-[12rem_1fr] sm:items-end">
        <Field label="Owner’s language" htmlFor="owner-locale">
          <Select id="owner-locale" value={o.locale} disabled={!can.canManage} onChange={(e) => run("locale", () => setLocale({ profileId, locale: e.target.value as "en" | "am" }), "Language saved")}>
            <option value="en">English</option>
            <option value="am">Amharic (አማርኛ)</option>
          </Select>
        </Field>
      </div>

      <div className="mt-5 rounded-xl bg-midnight/40 p-4 ring-1 ring-line">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p className="font-medium">WhatsApp</p>
          <ChannelBadge state={o.whatsappState} />
        </div>
        {can.canEditNumber ? (
          <div className="mt-3 flex flex-col gap-2 sm:flex-row sm:items-end">
            <Field label="WhatsApp number" htmlFor="owner-wa" hint="International format, e.g. +251 911 234 567. Changing it clears the opt-in." className="flex-1">
              <Input id="owner-wa" inputMode="tel" autoComplete="off" value={number} onChange={(e) => setNumberValue(e.target.value)} />
            </Field>
            <Button variant="secondary" loading={busy === "number"} onClick={() => run("number", () => setNumber({ profileId, number: number.trim() || null }), "Number saved")}>
              Save number
            </Button>
          </div>
        ) : (
          o.whatsapp && <p className="mt-2 font-mono text-sm">{o.whatsapp}</p>
        )}
        {o.whatsapp && (
          <div className="mt-3 text-sm">
            {o.whatsappOptInAt && !o.whatsappOptOutAt ? (
              <>
                <p className="text-xs text-muted">
                  Opt-in recorded {formatDateTime(o.whatsappOptInAt)}: <span className="text-ivory/85">{o.whatsappOptInSource}</span>
                </p>
                {can.canManage && (
                  <Button size="sm" variant="ghost" className="mt-2" loading={busy === "optout"} onClick={() => run("optout", () => optOut({ profileId }), "Opt-out recorded")}>
                    Record opt-out
                  </Button>
                )}
              </>
            ) : (
              can.canManage && (
                <>
                  {o.whatsappOptOutAt && <p className="mb-2 text-xs text-warning">The owner opted out on {formatDateTime(o.whatsappOptOutAt)}. Only record a new opt-in if they asked to receive messages again.</p>}
                  <Field label="How and when did the owner agree to WhatsApp messages from us?" htmlFor="owner-optin" hint="Required by WhatsApp. E.g. “Agreed by phone with Hana on 12 Nov 2026”.">
                    <Textarea id="owner-optin" rows={2} maxLength={300} value={source} onChange={(e) => setSource(e.target.value)} className="min-h-16" />
                  </Field>
                  <Button size="sm" className="mt-2" loading={busy === "optin"} onClick={async () => (await run("optin", () => optIn({ profileId, source }), "Opt-in recorded")) && setSource("")}>
                    Record opt-in
                  </Button>
                </>
              )
            )}
          </div>
        )}
      </div>

      <div className="mt-3 rounded-xl bg-midnight/40 p-4 ring-1 ring-line">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p className="font-medium">Telegram</p>
          <ChannelBadge state={o.telegramState} />
        </div>
        <p className="mt-2 text-xs text-muted">
          {o.telegramLinked ? `Linked ${o.telegramLinkedAt ? formatDateTime(o.telegramLinkedAt) : ""}.` : "Send the owner a one-time setup link. Opening it in Telegram connects their chat to this profile."}
          {o.pendingTelegramLink && ` A setup link is waiting to be used (until ${formatDateTime(o.pendingTelegramLink.expiresAt)}).`}
        </p>
        {can.canManage && (
          <div className="mt-3 flex flex-wrap gap-2">
            <Button size="sm" variant="secondary" loading={busy === "tglink"} onClick={async () => {
              setBusy("tglink");
              try {
                setLink(await createLink({ profileId }));
              } catch (err) {
                toast.error(errorMessage(err));
              } finally {
                setBusy(null);
              }
            }}>
              <Send /> {o.telegramLinked ? "New setup link" : "Create setup link"}
            </Button>
            {o.telegramLinked && (
              <Button size="sm" variant="ghost" loading={busy === "unlink"} onClick={() => run("unlink", () => unlink({ profileId }), "Telegram unlinked")}>
                Unlink
              </Button>
            )}
          </div>
        )}
      </div>

      <Dialog open={!!link} onOpenChange={(v) => !v && setLink(null)}>
        <DialogContent title="Telegram setup link" description="Shown once. Send it only to the profile owner (for example by SMS or WhatsApp). It works once and expires in 72 hours.">
          {link && (
            <>
              <p className="break-all rounded-xl bg-midnight/60 p-3 font-mono text-xs ring-1 ring-line">{link.deepLink}</p>
              <p className="mt-2 text-xs text-muted">Expires {formatDateTime(link.expiresAt)}.</p>
              <Button
                className="mt-4 w-full"
                onClick={async () => {
                  try {
                    await navigator.clipboard.writeText(link.deepLink);
                    toast.success("Link copied");
                  } catch {
                    toast.error("Couldn’t copy. Select the link and copy it manually.");
                  }
                }}
              >
                <Copy /> Copy link
              </Button>
            </>
          )}
        </DialogContent>
      </Dialog>
    </div>
  );
}
