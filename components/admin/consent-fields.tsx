"use client";

import { Field, Input, Select, Textarea } from "@/components/ui/input";
import { Switch } from "@/components/ui/misc";

export type ConsentValue = {
  consentStatus: "not_requested" | "pending" | "granted" | "revoked";
  consentSource: string;
  consentDate: string;
  consentNotes: string;
  photoConsent: boolean;
};

export const EMPTY_CONSENT: ConsentValue = { consentStatus: "pending", consentSource: "", consentDate: "", consentNotes: "", photoConsent: false };

export function ConsentFields({ value, onChange }: { value: ConsentValue; onChange: (v: ConsentValue) => void }) {
  const set = <K extends keyof ConsentValue>(k: K, v: ConsentValue[K]) => onChange({ ...value, [k]: v });
  const needsDocs = value.consentStatus === "granted";
  return (
    <div className="grid gap-4 sm:grid-cols-2">
      <Field label="Contact-sharing consent" htmlFor="c-status">
        <Select id="c-status" value={value.consentStatus} onChange={(e) => set("consentStatus", e.target.value as ConsentValue["consentStatus"])}>
          <option value="not_requested">Not requested</option>
          <option value="pending">Pending</option>
          <option value="granted">Granted</option>
          <option value="revoked">Revoked</option>
        </Select>
      </Field>
      <Field label="Consent date" htmlFor="c-date" error={needsDocs && !value.consentDate ? "Required when granted" : undefined}>
        <Input id="c-date" type="date" value={value.consentDate} max={new Date().toISOString().slice(0, 10)} onChange={(e) => set("consentDate", e.target.value)} />
      </Field>
      <Field label="Consent source" htmlFor="c-source" hint="e.g. Signed form #123, recorded call on 3 May" error={needsDocs && !value.consentSource.trim() ? "Required when granted" : undefined} className="sm:col-span-2">
        <Input id="c-source" maxLength={200} value={value.consentSource} onChange={(e) => set("consentSource", e.target.value)} />
      </Field>
      <Field label="Notes (internal)" htmlFor="c-notes" className="sm:col-span-2"><Textarea id="c-notes" maxLength={1000} className="min-h-20" value={value.consentNotes} onChange={(e) => set("consentNotes", e.target.value)} /></Field>
      <div className="rounded-xl bg-midnight/40 p-4 ring-1 ring-line sm:col-span-2">
        <Switch id="c-photo" checked={value.photoConsent} onCheckedChange={(v) => set("photoConsent", v)} label="Photo publication consent" description="The person has agreed to publish the uploaded photographs." />
      </div>
    </div>
  );
}
