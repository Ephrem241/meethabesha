"use client";

import { Field, Input, Select, Textarea } from "@/components/ui/input";
import { MIN_AGE } from "@/convex/lib/dates";
import { canAccessCategory, MEMBERSHIP_TIERS, TIER_LABEL, type MembershipTier } from "@/convex/lib/tiers";
import type { ListPlacement } from "@/convex/lib/validators";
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
  /** Membership category: members of this tier or higher can see the profile. */
  category: MembershipTier;
  /** Pin in Discover: before (top) or after (bottom) every unpinned profile. */
  placement: ListPlacement;
};

export const EMPTY_BASICS: ProfileBasics = { displayName: "", dateOfBirth: "", gender: "", city: "", approximateLocation: "", bio: "", interests: [], languages: [], datingIntentions: [], category: "VIP", placement: "none" };

const PIN_HINT: Record<ListPlacement, string> = {
  none: "Sorted with the other profiles, newest first.",
  top: "Shown before every unpinned profile in Discover.",
  bottom: "Shown after every unpinned profile in Discover.",
};

/** Which memberships include a profile of this category. */
function whoSees(category: MembershipTier) {
  return MEMBERSHIP_TIERS.filter((m) => canAccessCategory(m, category)).map((m) => TIER_LABEL[m]).join(", ");
}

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
  if (age < MIN_AGE) return `Profiles must belong to adults aged ${MIN_AGE} or over.`;
  if (v.city.trim().length < 2) return "City is required.";
  return null;
}

export function ProfileBasicsFields({ value, onChange }: { value: ProfileBasics; onChange: (v: ProfileBasics) => void }) {
  const set = <K extends keyof ProfileBasics>(k: K, v: ProfileBasics[K]) => onChange({ ...value, [k]: v });
  const age = ageOf(value.dateOfBirth);
  return (
    <div className="grid gap-4 sm:grid-cols-2">
      <Field label="Display name" htmlFor="pb-name"><Input id="pb-name" required maxLength={60} value={value.displayName} onChange={(e) => set("displayName", e.target.value)} /></Field>
      <Field label="Membership category" htmlFor="pb-category" hint={`Visible in full to ${whoSees(value.category)} members. Free samples are previewed (blurred) by everyone.`}>
        <Select id="pb-category" value={value.category} onChange={(e) => set("category", e.target.value as MembershipTier)}>
          {MEMBERSHIP_TIERS.map((t) => <option key={t} value={t}>{TIER_LABEL[t]}</option>)}
        </Select>
      </Field>
      <Field label="Date of birth" htmlFor="pb-dob" hint={age !== null ? `Age ${age}${age < MIN_AGE ? ` — must be ${MIN_AGE}+` : ""}` : "Private. Only the age is shown publicly."} error={age !== null && age < MIN_AGE ? `Must be ${MIN_AGE} or older` : undefined}>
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
      <Field label="Pin in Discover" htmlFor="pb-pin" hint={PIN_HINT[value.placement]}>
        <Select id="pb-pin" value={value.placement} onChange={(e) => set("placement", e.target.value as ListPlacement)}>
          <option value="none">No pin (newest first)</option>
          <option value="top">Pin to top</option>
          <option value="bottom">Pin to bottom</option>
        </Select>
      </Field>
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
