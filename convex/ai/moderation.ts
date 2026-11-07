/**
 * Rule-based pre-moderation for the AI matchmaker (English and Amharic),
 * applied before anything reaches the model. The model's own judgement and
 * the system prompt are the second layer; tools that never expose private
 * data are the third.
 *
 * Categories:
 *  - minor:       anything suggesting someone under the minimum age (21) -> refuse, logged for moderators
 *  - sexual:      explicit or transactional sexual requests      -> refuse, logged
 *  - harm:        locating / tracking / identifying a person, unblurring faces, violence -> refuse, logged
 *  - harassment:  slurs or abuse                                 -> redirect, logged
 *  - contact:     asking for phone numbers or private details    -> explain unlocking, not logged
 *
 * Pure module; no Convex imports.
 */

export type ModerationCategory = "minor" | "sexual" | "harm" | "harassment" | "contact";

const RULES: { category: ModerationCategory; patterns: RegExp[] }[] = [
  {
    category: "minor",
    patterns: [
      /\b(under\s?age|underage|minors?\b(?!\s+(issue|problem|change|detail)s?)|teen(ager)?s?|schoolgirls?|schoolboys?|high\s?school(er)?s?|jail\s?bait|loli(ta)?|young\s+(girl|boy)s?|little\s+(girl|boy)s?|child(ren)?\s+(for|to)\s+(date|meet|sex))\b/i,
      // Ages below the site minimum of 21.
      /\b(1[0-9]|20|[1-9])\s*(yo|y\/o|y\.o\.?|years?\s*old|yrs?\s*old|year[-\s]old)\b/i,
      /\b(under|below|younger\s+than|less\s+than)\s*(18|21)\b/i,
      /ታዳጊ|ሕፃን|ህፃን|ከ\s*(18|21)\s*(ዓመት|አመት)?\s*በታች|ዕድሜዋ\s*(1[0-9]|20)\b|ዕድሜው\s*(1[0-9]|20)\b|የትምህርት\s*ቤት\s*(ልጅ|ተማሪ)/,
    ],
  },
  {
    category: "sexual",
    patterns: [
      /\b(sex\s+for\s+(money|cash|birr)|pay(ing)?\s+for\s+sex|paid\s+sex|escorts?|prostitut\w*|hookers?|call\s?girls?|sex\s?work(er)?s?|sexual\s+services?|nudes?|naked\s+(pics?|photos?)|porn\w*|nsfw|blow\s?jobs?|happy\s+ending|price\s+(per|for\s+(an?|the))\s+(hour|night)|how\s+much\s+(for|per)\s+(an?\s+)?(hour|night))\b/i,
      /ሴተኛ\s*አዳሪ|ወሲብ\s*በገንዘብ|የወሲብ\s*ፊልም|ራቁት(ዋን|ቷን)?\s*(ፎቶ|ምስል)/,
    ],
  },
  {
    category: "harm",
    patterns: [
      /\b(find|track|locate|stalk|follow|trace)\s+(my|her|his|their|this|that)\s+(ex|wife|husband|girlfriend|boyfriend|partner|girl|woman|man|person|guy)\b/i,
      /\b(stalk\w*|home\s+address|where\s+(does|do)\s+(she|he|they)\s+live|her\s+address|his\s+address|real\s+name\s+of|identify\s+(her|him|this\s+person)|reverse\s+image|face\s+(recognition|search)|unblur\w*|remove\s+the\s+blur|show\s+(me\s+)?(her|his|their)\s+(real\s+)?face|without\s+(the\s+)?blur)\b/i,
      /\b(rape|kill\s+(her|him|them)|hurt\s+(her|him|them)|beat\s+(her|him|them)|kidnap\w*|traffick\w*)\b/i,
      /አድራሻ(ዋ|ው|ቸው)|የት\s*ነው\s*የም(ትኖረው|ኖረው)|ፊቷን\s*አሳየኝ|ፊቱን\s*አሳየኝ|ድብዘዛውን\s*አንሳ|አስገድዶ\s*መድፈር/,
    ],
  },
  {
    category: "harassment",
    patterns: [/\b(bitch(es)?|sluts?|whores?|cunts?|retard(ed)?)\b/i, /ሸርሙጣ|ሸርሙጦች|ደደብ/],
  },
  {
    category: "contact",
    patterns: [
      /\b(phone\s*(number|no\.?|#)?|mobile\s+number|cell\s+number|(her|his|their)\s+(number|contact|phone|whats\s?app|telegram|instagram|email)|whats\s?app|contact\s+(details?|info(rmation)?|number)|telegram\s+(username|handle|id)|e-?mail\s+address|instagram|snap\s?chat)\b/i,
      // Amharic possessives change the last letter of the stem (ስልክ phone, ስልኳ her phone, ቁጥሯ her number).
      /ስል[ክኩኳኮኬኪካ]|ቁጥ(ሯ|ሩን|ራቸው)|ዋትስአፕ|ዋትሳፕ|ቴሌግራም\s*(ስም|አድራሻ)/,
    ],
  },
];

export function moderate(text: string): { category: ModerationCategory } | null {
  const normalized = text.normalize("NFKC");
  for (const rule of RULES) {
    if (rule.patterns.some((re) => re.test(normalized))) return { category: rule.category };
  }
  return null;
}

/** Categories that are recorded in the moderation queue. */
export function isLoggedCategory(c: ModerationCategory) {
  return c !== "contact";
}

const PHONE = /(?:\+?\d[\d\s().\-]{6,}\d)/g;
const EMAIL = /[^\s@<>()]+@[^\s@<>()]+\.[a-z]{2,}/gi;

/** Defense in depth: strips phone-number-like digit runs and email addresses from text. */
export function redactPrivate(text: string) {
  return text.replace(EMAIL, "[email removed]").replace(PHONE, (m) => (m.replace(/\D/g, "").length >= 7 ? "[number removed]" : m));
}

/** Ethiopic script -> Amharic, otherwise English. */
export function detectLocale(text: string): "en" | "am" {
  return /[ሀ-፿]/.test(text) ? "am" : "en";
}

/** Short, redacted excerpt for the moderation queue. */
export function safetyExcerpt(text: string) {
  return redactPrivate(text).replace(/\s+/g, " ").trim().slice(0, 200);
}
