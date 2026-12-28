import { PRIVACY_TEXT, SAFETY_TEXT, TERMS_TEXT } from "./siteTextPages";

/**
 * Every website text an admin can change in /admin/texts, with its original
 * wording. Only changed texts are stored (one `settings` row per text, see
 * convex/siteTexts.ts); anything else shows the wording here. To make another
 * text editable, add it here and read it with `getSiteTexts` (lib/site-texts.ts).
 *
 * {site} stands for the site name. In headings, *stars* mark the gold words.
 */
export type TextItem = { title: string; body: string };

type Common = { group: TextGroup; label: string; hint?: string };
/** `line`: one line. `text`: a paragraph. `page`: a long page (lib/rich-text.ts format). */
export type StringField = Common & { kind: "line" | "text" | "page"; value: string };
/** A list whose entries can be added, edited, reordered and deleted. */
export type ListField = Common & { kind: "list"; itemLabel: string; titleLabel: string; bodyLabel: string; value: TextItem[] };
export type TextField = StringField | ListField;

export const TEXT_GROUPS = {
  hero: { label: "Home: top", path: "/" },
  sections: { label: "Home: sections", path: "/" },
  faq: { label: "FAQ", path: "/#faq" },
  plans: { label: "Plans page", path: "/plans" },
  footer: { label: "Footer", path: "/" },
  safety: { label: "Safety", path: "/safety" },
  privacy: { label: "Privacy", path: "/privacy" },
  terms: { label: "Terms", path: "/terms" },
} as const;
export type TextGroup = keyof typeof TEXT_GROUPS;

const GOLD = "Put *stars* around the words to show in gold.";

const text = (group: TextGroup, kind: StringField["kind"], label: string, value: string, hint?: string): StringField => ({ group, kind, label, value, hint });
const list = (group: TextGroup, label: string, itemLabel: string, value: TextItem[], titleLabel = "Title", bodyLabel = "Text"): ListField => ({
  group, kind: "list", label, itemLabel, titleLabel, bodyLabel, value,
});

export const SITE_TEXTS = {
  "hero.badge": text("hero", "line", "Small line above the heading", "ከመረጧቸው ሞዴሎች ጋር, በመረጡት ቦታ እና ሰዓት"),
  "hero.title": text("hero", "line", "Main heading", "Find Your Perfect *Habesha Companion*", GOLD),
  "hero.body": text("hero", "text", "Introduction", "Discover an exclusive collection of refined Models. Each meeting is private, personal, and crafted for those who value discretion and true quality."),
  "hero.primaryButton": text("hero", "line", "First button", "Explore profiles"),
  "hero.secondaryButton": text("hero", "line", "Second button", "View memberships"),

  "samples.eyebrow": text("sections", "line", "Sample profiles: small title", "Free preview"),
  "samples.title": text("sections", "line", "Sample profiles: heading", "Sample *profiles*", GOLD),
  "samples.body": text("sections", "text", "Sample profiles: description", "Hand-picked by our team and free to view. Choose a plan to see everyone."),
  "steps.eyebrow": text("sections", "line", "How it works: small title", "How it works"),
  "steps.title": text("sections", "line", "How it works: heading", "From hello to a real conversation", GOLD),
  "steps.items": list("sections", "How it works: steps", "step", [
    { title: "Preview for free", body: "Look through hand-picked sample profiles — no account needed. Faces are blurred in previews." },
    { title: "Choose a membership", body: "VIP opens VIP profiles, VVIP adds VVIP, and Super VVIP opens them all — each with a set number of contact unlocks." },
    { title: "Unlock a contact", body: "Found someone worth knowing? Use one unlock to reveal the contact details they chose to share." },
    { title: "Connect directly", body: "Call or message on WhatsApp straight away. Reopening an unlocked profile is always free." },
  ]),
  "membership.eyebrow": text("sections", "line", "Membership: small title", "Membership"),
  "membership.title": text("sections", "line", "Membership: heading", "Plans that fit *how you connect*", GOLD),
  "membership.body": text("sections", "text", "Membership: description", "Each level opens its own profiles and every level below it. Prices in Ethiopian Birr."),
  "trust.eyebrow": text("sections", "line", "Verification & privacy: small title", "Verification & privacy"),
  "trust.title": text("sections", "line", "Verification & privacy: heading", "Consent isn't a checkbox. *It's the foundation.*", GOLD),
  "trust.body": text("sections", "text", "Verification & privacy: description", "Before any profile goes live, our team records the person's documented permission to publish their photos and share their contact details. They can withdraw it at any time, and their details disappear from the platform."),
  "trust.button": text("sections", "line", "Verification & privacy: button", "Read our safety commitments"),
  "trust.items": list("sections", "Verification & privacy: points", "point", [
    { title: "Documented consent for every profile", body: "Source and date recorded before publication." },
    { title: "Faces blurred for visitors", body: "Faces are blurred automatically in public previews. Members see full photos of the profiles their membership includes." },
    { title: "Contact details stay private", body: "Never shown publicly — only revealed after a member unlocks." },
    { title: "Adults only", body: "Every profile subject is age-checked as 21 or older." },
    { title: "Correction & removal on request", body: "Anyone featured can ask us to update or remove their profile." },
  ]),
  "why.eyebrow": text("sections", "line", "Why us: small title", "Why {site}"),
  "why.title": text("sections", "line", "Why us: heading", "Designed for meaningful connections", GOLD),
  "why.items": list("sections", "Why us: reasons", "reason", [
    { title: "Curated, not crowded", body: "Every profile is created and reviewed by our team. No bots, no fake accounts, no spam." },
    { title: "Clear verification", body: "A verified badge means our moderators checked the person's identity and details." },
    { title: "Respect built in", body: "People choose what to share and can ask for changes or removal at any time." },
    { title: "Simple pricing", body: "Transparent memberships in Birr. You always see your remaining unlocks and expiry date." },
  ]),

  "faq.eyebrow": text("faq", "line", "Small title", "FAQ"),
  "faq.title": text("faq", "line", "Heading", "Questions, answered", GOLD),
  "faq.items": list("faq", "Questions", "question", [
    { title: "Is Meethabesha an Ethiopian dating website?", body: "Yes. Meethabesha is a private online dating site for Habesha and Ethiopian singles. Every profile is verified and published with the person's consent, faces are blurred for visitors, and everyone featured is 21 or older." },
    { title: "Can I use it in Addis Ababa and outside Ethiopia?", body: "Yes. Members use Meethabesha in Addis Ababa, across Ethiopia and in the diaspora. Memberships are priced in Ethiopian Birr, and you can also use our Telegram bot." },
    { title: "Who creates the profiles?", body: "Only our team. Every profile is created by an administrator after the person shown has given documented permission. Members cannot create or edit profiles." },
    { title: "What do VIP, VVIP and Super VVIP include?", body: "Every profile belongs to one category. VIP membership opens VIP profiles; VVIP opens VIP and VVIP profiles; Super VVIP opens all three. Each membership comes with a set number of contact unlocks shown on the plans page." },
    { title: "Will I ever see someone's face?", body: "Yes, with a membership. Faces are blurred in public previews to protect everyone's privacy. Once you subscribe, you see the full, unblurred photos of every profile your membership includes: VIP opens VIP profiles, VVIP adds VVIP, and Super VVIP opens them all." },
    { title: "How does unlocking a contact work?", body: "With an active membership that includes the profile's category, each new profile you unlock uses one contact unlock and reveals the phone or WhatsApp details the person agreed to share. Reopening a profile you already unlocked never costs another. Unlocked contacts stay in your history; their details are shown while your membership includes that profile." },
    { title: "What happens to unused credits?", body: "Credits belong to your current billing period. When you renew or change plan you receive that plan's full allowance; unused credits from the previous period do not carry over unless stated on the plans page." },
    { title: "How do I pay?", body: "Choose a plan and we'll show you our bank and Telebirr account details. Transfer the exact amount from your own bank or wallet app, then upload the receipt and transaction ID. Your plan activates as soon as our team confirms the payment. We never ask for your PIN or password." },
    { title: "Can I cancel?", body: "Yes. You can cancel from your subscription page at any time. Cancellation takes effect immediately and remaining credits for that period are forfeited, so most members simply let a plan run until its end date." },
    { title: "I'm featured on a profile and want it changed or removed.", body: "Use the correction & removal form. You don't need an account. We review every request and act on consent withdrawals as a priority." },
  ], "Question", "Answer"),

  "plans.eyebrow": text("plans", "line", "Small title", "Membership"),
  "plans.title": text("plans", "line", "Heading", "Choose your *membership*", GOLD),
  "plans.body": text("plans", "text", "Introduction", "Each membership opens its own profiles and every level below it. Unlocks are counted per unique profile — reopening someone you've unlocked is always free.", "Plan names, prices and features are edited under Plans."),

  "footer.about": text("footer", "text", "About", "Verified, consent-first profiles. Adults only (21+). Every profile is created by our team with the permission of the person shown."),
  "footer.badgeConsent": text("footer", "line", "First badge", "Consent verified"),
  "footer.badgeBlur": text("footer", "line", "Second badge", "Faces blurred for visitors"),
  "footer.note": text("footer", "line", "Bottom line", "21+ only · Prices in Ethiopian Birr (ETB)"),

  "safety.eyebrow": text("safety", "line", "Small title", "Trust"),
  "safety.title": text("safety", "line", "Heading", "Safety & consent"),
  "safety.body": text("safety", "page", "Page text", SAFETY_TEXT),
  "privacy.eyebrow": text("privacy", "line", "Small title", "Legal"),
  "privacy.title": text("privacy", "line", "Heading", "Privacy policy"),
  "privacy.updated": text("privacy", "line", "Last updated", "12 November 2026", "Change this when you change the policy."),
  "privacy.body": text("privacy", "page", "Page text", PRIVACY_TEXT),
  "terms.eyebrow": text("terms", "line", "Small title", "Legal"),
  "terms.title": text("terms", "line", "Heading", "Terms of service"),
  "terms.updated": text("terms", "line", "Last updated", "12 November 2026", "Change this when you change the terms."),
  "terms.body": text("terms", "page", "Page text", TERMS_TEXT),
} satisfies Record<string, TextField>;

export type SiteTextKey = keyof typeof SITE_TEXTS;
export type SiteTexts = { [K in SiteTextKey]: (typeof SITE_TEXTS)[K]["value"] };
export type TextValue = string | TextItem[];

export const SITE_TEXT_KEYS = Object.keys(SITE_TEXTS) as SiteTextKey[];
export const isSiteTextKey = (key: string): key is SiteTextKey => SITE_TEXT_KEYS.includes(key as SiteTextKey);
export const siteTextField = (key: SiteTextKey): TextField => SITE_TEXTS[key];

/** Texts are stored in the `settings` table under this prefix. It sorts after the keys getSettings reads. */
export const TEXT_ROW_PREFIX = "text:";
/** The first string after every key with the prefix (";" follows ":"). */
export const TEXT_ROW_END = "text;";

export const TEXT_LIMITS = { line: 160, text: 1000, page: 30_000, itemTitle: 200, itemBody: 2000, items: 40 } as const;

/** Trims a value and checks it fits its field. Returns the clean value, or the problem in words. */
export function checkText(field: TextField, value: TextValue): { value: TextValue } | { problem: string } {
  if (field.kind === "list") {
    if (!Array.isArray(value)) return { problem: `${field.label} must be a list.` };
    if (value.length > TEXT_LIMITS.items) return { problem: `${field.label} can have at most ${TEXT_LIMITS.items} entries.` };
    const items = value.map((i) => ({ title: i.title.trim(), body: i.body.trim() }));
    for (const [n, i] of items.entries()) {
      if (!i.title || !i.body) return { problem: `Fill in the ${field.titleLabel.toLowerCase()} and ${field.bodyLabel.toLowerCase()} of ${field.itemLabel} ${n + 1}, or delete it.` };
      if (i.title.length > TEXT_LIMITS.itemTitle) return { problem: `${field.titleLabel} ${n + 1} is too long (at most ${TEXT_LIMITS.itemTitle} characters).` };
      if (i.body.length > TEXT_LIMITS.itemBody) return { problem: `${field.bodyLabel} ${n + 1} is too long (at most ${TEXT_LIMITS.itemBody} characters).` };
    }
    return { value: items };
  }
  if (typeof value !== "string") return { problem: `${field.label} must be text.` };
  const clean = field.kind === "line" ? value.replace(/\s+/g, " ").trim() : value.replace(/\r\n?/g, "\n").trim();
  if (!clean) return { problem: `${field.label} can't be empty. Reset it to go back to the original text.` };
  if (clean.length > TEXT_LIMITS[field.kind]) return { problem: `${field.label} is too long (at most ${TEXT_LIMITS[field.kind]} characters).` };
  return { value: clean };
}

export function sameText(a: TextValue, b: TextValue) {
  if (typeof a === "string" || typeof b === "string") return a === b;
  return a.length === b.length && a.every((x, i) => x.title === b[i].title && x.body === b[i].body);
}

/** All texts ready to show: the original wording with the saved changes on top, and {site} filled in. */
export function resolveSiteTexts(saved: { key: string; value: TextValue }[], siteName: string): SiteTexts {
  const name = (s: string) => s.replaceAll("{site}", siteName);
  const changes = new Map(saved.map((s) => [s.key, s.value]));
  const out: Record<string, TextValue> = {};
  for (const key of SITE_TEXT_KEYS) {
    const field = siteTextField(key);
    const change = changes.get(key);
    const value = change !== undefined && Array.isArray(change) === (field.kind === "list") ? change : field.value;
    out[key] = typeof value === "string" ? name(value) : value.map((i) => ({ title: name(i.title), body: name(i.body) }));
  }
  return out as SiteTexts;
}
