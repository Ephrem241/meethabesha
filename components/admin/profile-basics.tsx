"use client";

import { useQuery } from "convex/react";
import { Field, Input, Select, Textarea } from "@/components/ui/input";
import { api } from "@/convex/_generated/api";
import { TagInput } from "./tag-input";

export type ProfileBasics = {
  displayName: string;
  dateOfBirth: string;
  gender: string;
  city: string;
  approximateLocation: string;
  bio: string;
  interests: string[];
  languages: string[];
  datingIntentions: string[];
  /** Plan code whose members can see the profile. */
  tier: string;
};

export const EMPTY_BASICS: ProfileBasics = { displayName: "", dateOfBirth: "", gender: "", city: "", approximateLocation: "", bio: "", interests: [], languages: [], datingIntentions: [], tier: "vip" };

export function ageOf(dob: string) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dob)) return null;
  const [y, m, d] = dob.split("-").map(Number);
  const now = new Date();
  let a = now.getUTCFullYear() - y;
  if (now.getUTCMonth() + 1 < m || (now.getUTCMonth() + 1 === m && now.getUTCDate() < d)) a--;
  return a;
}

export function validateBasics(v: ProfileBasics): string | null {
  if (v.displayName.trim().length < 2) return "Display name must be at least 2 characters.";
  const age = ageOf(v.dateOfBirth);
  if (age === null) return "Enter a valid date of birth.";
  if (age < 18) return "Profiles must belong to adults aged 18 or over.";
  if (v.city.trim().length < 2) return "City is required.";
  return null;
}

export function ProfileBasicsFields({ value, onChange }: { value: ProfileBasics; onChange: (v: ProfileBasics) => void }) {
  const set = <K extends keyof ProfileBasics>(k: K, v: ProfileBasics[K]) => onChange({ ...value, [k]: v });
  const age = ageOf(value.dateOfBirth);
  const plans = useQuery(api.plans.listActive, {});
  return (
    <div className="grid gap-4 sm:grid-cols-2">
      <Field label="Display name" htmlFor="pb-name"><Input id="pb-name" required maxLength={60} value={value.displayName} onChange={(e) => set("displayName", e.target.value)} /></Field>
      <Field label="Tier" htmlFor="pb-tier" hint="Only members of this plan can see the profile (Super VVIP sees all). Free samples are visible to everyone.">
        <Select id="pb-tier" value={value.tier} onChange={(e) => set("tier", e.target.value)}>
          {/* Keep the current value selectable even if its plan is inactive or still loading. */}
          {!plans?.some((p) => p.code === value.tier) && <option value={value.tier}>{value.tier.toUpperCase()}</option>}
          {plans?.map((p) => <option key={p.code} value={p.code}>{p.name}</option>)}
        </Select>
      </Field>
      <Field label="Date of birth" htmlFor="pb-dob" hint={age !== null ? `Age ${age}${age < 18 ? " — must be 18+" : ""}` : "Private. Only the age is shown publicly."} error={age !== null && age < 18 ? "Must be 18 or older" : undefined}>
        <Input id="pb-dob" type="date" required value={value.dateOfBirth} onChange={(e) => set("dateOfBirth", e.target.value)} max={new Date().toISOString().slice(0, 10)} />
      </Field>
      <Field label="Gender (optional)" htmlFor="pb-gender">
        <Select id="pb-gender" value={value.gender} onChange={(e) => set("gender", e.target.value)}>
          <option value="">Not specified</option>
          <option>Woman</option>
          <option>Man</option>
          <option>Non-binary</option>
        </Select>
      </Field>
      <Field label="City" htmlFor="pb-city"><Input id="pb-city" required maxLength={60} value={value.city} onChange={(e) => set("city", e.target.value)} placeholder="Addis Ababa" /></Field>
      <Field label="Approximate location (optional)" htmlFor="pb-loc" hint="Neighbourhood only — never an exact address" className="sm:col-span-2">
        <Input id="pb-loc" maxLength={80} value={value.approximateLocation} onChange={(e) => set("approximateLocation", e.target.value)} placeholder="Bole" />
      </Field>
      <Field label="Biography" htmlFor="pb-bio" hint={`${value.bio.length}/1500`} className="sm:col-span-2">
        <Textarea id="pb-bio" maxLength={1500} value={value.bio} onChange={(e) => set("bio", e.target.value)} />
      </Field>
      <Field label="Interests" htmlFor="pb-int" hint="Press Enter or comma to add" className="sm:col-span-2"><TagInput id="pb-int" value={value.interests} onChange={(v) => set("interests", v)} placeholder="Music, Hiking, Coffee" /></Field>
      <Field label="Languages" htmlFor="pb-lang"><TagInput id="pb-lang" value={value.languages} onChange={(v) => set("languages", v)} placeholder="Amharic, English" max={10} /></Field>
      <Field label="Dating intentions (optional)" htmlFor="pb-intent"><TagInput id="pb-intent" value={value.datingIntentions} onChange={(v) => set("datingIntentions", v)} placeholder="Long-term relationship" max={6} /></Field>
    </div>
  );
}
