import type { Metadata } from "next";
import { ArrowRight, BadgeCheck, Compass, EyeOff, FileCheck2, Gem, HeartHandshake, Lock, MessageCircle, ShieldCheck, UserCheck } from "lucide-react";
import Link from "next/link";
import { Faq, FAQ_ITEMS } from "@/components/home/faq";
import { FeaturedProfiles } from "@/components/home/featured";
import { HeroStats } from "@/components/home/hero-stats";
import { HeroCollage, HeroVisual } from "@/components/home/hero-visual";
import { PlansPreview } from "@/components/home/plans-preview";
import { Button } from "@/components/ui/button";
import { SectionErrorBoundary } from "@/components/ui/error-boundary";
import { Reveal } from "@/components/ui/reveal";
import { SectionHeading } from "@/components/ui/section-heading";
import { pageMetadata } from "@/lib/seo";
import { siteConfig } from "@/lib/site";

export const metadata: Metadata = pageMetadata({
  title: `${siteConfig.name} — Habesha & Ethiopian Online Dating`,
  description:
    "Ethiopian online dating for Habesha singles in Addis Ababa and abroad. Verified profiles, faces blurred, adults 21+. Preview free, then unlock contacts.",
  path: "/",
  absoluteTitle: true,
});

const STEPS = [
  { icon: Compass, title: "Preview for free", body: "Look through four hand-picked sample profiles — no account needed. Faces are blurred in previews." },
  { icon: Gem, title: "Choose a membership", body: "VIP opens VIP profiles, VVIP adds VVIP, and Super VVIP opens them all — each with a set number of contact unlocks." },
  { icon: Lock, title: "Unlock a contact", body: "Found someone worth knowing? Use one unlock to reveal the contact details they chose to share." },
  { icon: MessageCircle, title: "Connect directly", body: "Call or message on WhatsApp straight away. Reopening an unlocked profile is always free." },
];

const WHY = [
  { icon: UserCheck, title: "Curated, not crowded", body: "Every profile is created and reviewed by our team. No bots, no fake accounts, no spam." },
  { icon: BadgeCheck, title: "Clear verification", body: "A verified badge means our moderators checked the person's identity and details." },
  { icon: HeartHandshake, title: "Respect built in", body: "People choose what to share and can ask for changes or removal at any time." },
  { icon: Gem, title: "Simple pricing", body: "Transparent memberships in Birr. You always see your remaining unlocks and expiry date." },
];

const CONSENT = [
  { icon: FileCheck2, t: "Documented consent for every profile", d: "Source and date recorded before publication." },
  { icon: EyeOff, t: "Faces blurred for visitors", d: "Faces are blurred automatically in public previews. Members see full photos of the profiles their membership includes." },
  { icon: Lock, t: "Contact details stay private", d: "Never shown publicly — only revealed after a member unlocks." },
  { icon: ShieldCheck, t: "Adults only", d: "Every profile subject is age-checked as 21 or older." },
  { icon: HeartHandshake, t: "Correction & removal on request", d: "Anyone featured can ask us to update or remove their profile." },
];

export default function HomePage() {
  const faqJsonLd = {
    "@context": "https://schema.org",
    "@type": "FAQPage",
    mainEntity: FAQ_ITEMS.map((f) => ({ "@type": "Question", name: f.q, acceptedAnswer: { "@type": "Answer", text: f.a } })),
  };
  const siteJsonLd = [
    {
      "@context": "https://schema.org",
      "@type": "WebSite",
      name: siteConfig.name,
      alternateName: ["Meet Habesha", "MeetHabesha", "meethabesha.com"],
      url: siteConfig.url,
      description: siteConfig.description,
      inLanguage: "en",
    },
    { "@context": "https://schema.org", "@type": "Organization", name: siteConfig.name, url: siteConfig.url, logo: `${siteConfig.url}/icon.svg` },
  ];
  return (
    <>
      {/* Hero */}
      <section className="relative overflow-hidden">
        <div className="pointer-events-none absolute inset-0 bg-[radial-gradient(ellipse_70%_60%_at_75%_0%,rgba(200,45,105,0.24),transparent_60%),radial-gradient(ellipse_55%_50%_at_0%_100%,rgba(232,183,106,0.10),transparent_60%)]" />
        <div className="pointer-events-none absolute inset-0 bg-[linear-gradient(rgba(255,248,247,0.025)_1px,transparent_1px),linear-gradient(90deg,rgba(255,248,247,0.025)_1px,transparent_1px)] bg-[size:64px_64px] [mask-image:radial-gradient(ellipse_80%_70%_at_50%_0%,#000_30%,transparent_75%)]" />
        <div className="relative mx-auto grid max-w-7xl items-center gap-12 px-4 pb-16 pt-10 sm:px-6 md:pt-16 lg:grid-cols-[1.05fr_1fr] lg:gap-8 lg:pb-24 lg:pt-20">
          <div className="max-w-xl animate-fade-up">
            <p className="inline-flex items-center gap-2 rounded-full bg-ivory/[0.05] px-3.5 py-1.5 text-xs font-medium text-ivory/85 ring-1 ring-gold/25">
              <ShieldCheck className="size-3.5 shrink-0 text-success" /> <span lang="am">ከመረጧቸው ሞዴሎች ጋር, በመረጡት ቦታ እና ሰዓት</span>
            </p>
            <h1 className="mt-6 font-display text-[2.75rem] leading-[1.02] sm:text-6xl lg:text-[4.5rem]">
              Find Your Perfect <span className="text-gradient-gold block italic">Habesha Companion</span>
            </h1>
            <p className="mt-6 max-w-lg text-lg leading-relaxed text-ivory/70">
              Discover an exclusive collection of refined Models. Each meeting is private, personal, and crafted for those who value discretion and true quality.
            </p>
            <div className="mt-8 flex flex-col gap-3 sm:flex-row">
              <Button asChild size="lg">
                <Link href="/profiles">Explore profiles <ArrowRight /></Link>
              </Button>
              <Button asChild size="lg" variant="outline">
                <Link href="/plans"><Gem /> View memberships</Link>
              </Button>
            </div>
            <div className="mt-10">
              <SectionErrorBoundary fallback={null}><HeroStats /></SectionErrorBoundary>
            </div>
          </div>
          <SectionErrorBoundary fallback={<HeroCollage cards={null} />}><HeroVisual /></SectionErrorBoundary>
        </div>
      </section>

      {/* Free sample profiles */}
      <section className="relative border-t border-line bg-midnight-2">
        <div className="mx-auto max-w-7xl px-4 py-16 sm:px-6 lg:py-24">
          <Reveal>
            <SectionHeading
              align="left"
              eyebrow="Free preview"
              title={<>Sample <span className="text-gradient-gold italic">profiles</span></>}
              description="Hand-picked by our team and free to view. Choose a plan to see everyone."
              action={
                <Button asChild variant="link" className="text-sm">
                  <Link href="/plans">See all profiles <ArrowRight /></Link>
                </Button>
              }
            />
          </Reveal>
          <div className="mt-10"><SectionErrorBoundary what="profiles"><FeaturedProfiles /></SectionErrorBoundary></div>
        </div>
      </section>

      {/* How it works */}
      <section id="how-it-works" className="relative scroll-mt-20 overflow-hidden">
        <div className="pointer-events-none absolute -right-40 top-10 size-96 rounded-full bg-rose/10 blur-3xl" aria-hidden />
        <div className="relative mx-auto max-w-7xl px-4 py-16 sm:px-6 lg:py-24">
          <Reveal><SectionHeading eyebrow="How it works" title="From hello to a real conversation" /></Reveal>
          <ol className="mt-12 grid gap-4 sm:grid-cols-2 lg:grid-cols-4 lg:gap-5">
            {STEPS.map((s, i) => (
              <li key={s.title}>
                <Reveal delay={i * 0.08} className="surface relative h-full p-6 transition duration-300 hover:-translate-y-1 hover:border-gold/25">
                  <div className="flex items-center justify-between">
                    <span className="relative grid size-11 place-items-center rounded-2xl bg-gradient-to-br from-rose/30 to-gold/10 text-gold ring-1 ring-gold/25"><s.icon className="size-5" /></span>
                    <span className="text-gradient-gold font-display text-4xl italic opacity-80">{String(i + 1).padStart(2, "0")}</span>
                  </div>
                  <h3 className="mt-6 font-display text-xl">{s.title}</h3>
                  <p className="mt-2 text-sm leading-relaxed text-muted">{s.body}</p>
                </Reveal>
              </li>
            ))}
          </ol>
        </div>
      </section>

      {/* Membership */}
      <section className="relative overflow-hidden border-y border-line bg-midnight-2">
        <div className="pointer-events-none absolute left-1/2 top-0 h-px w-2/3 -translate-x-1/2 bg-gradient-to-r from-transparent via-gold/40 to-transparent" aria-hidden />
        <div className="pointer-events-none absolute -left-32 bottom-0 size-96 rounded-full bg-gold/[0.06] blur-3xl" aria-hidden />
        <div className="relative mx-auto max-w-7xl px-4 py-16 sm:px-6 lg:py-24">
          <Reveal>
            <SectionHeading
              eyebrow="Membership"
              title={<>Plans that fit <span className="text-gradient-gold italic">how you connect</span></>}
              description="Each level opens its own profiles and every level below it. Prices in Ethiopian Birr."
            />
          </Reveal>
          <div className="mt-14"><SectionErrorBoundary what="plans"><PlansPreview /></SectionErrorBoundary></div>
        </div>
      </section>

      {/* Trust: verification, privacy and why */}
      <section className="mx-auto max-w-7xl px-4 py-16 sm:px-6 lg:py-24">
        <Reveal>
          <div className="hairline-gold relative overflow-hidden rounded-[2rem] bg-gradient-to-br from-plum-2 via-plum to-midnight-2 p-7 sm:p-12">
            <div className="pointer-events-none absolute -right-24 -top-24 size-80 rounded-full bg-rose/20 blur-3xl" />
            <div className="pointer-events-none absolute -bottom-32 left-10 size-72 rounded-full bg-gold/10 blur-3xl" />
            <div className="relative grid gap-10 lg:grid-cols-[1fr_1.1fr] lg:gap-14">
              <div>
                <p className="eyebrow">Verification & privacy</p>
                <h2 className="mt-3 font-display text-3xl leading-tight sm:text-[2.6rem]">
                  Consent isn&apos;t a checkbox. <span className="text-gradient-gold italic">It&apos;s the foundation.</span>
                </h2>
                <p className="mt-5 leading-relaxed text-ivory/70">
                  Before any profile goes live, our team records the person&apos;s documented permission to publish their photos and share their contact details. They can withdraw it at any time, and their details disappear from the platform.
                </p>
                <Button asChild variant="outline" className="mt-7">
                  <Link href="/safety">Read our safety commitments</Link>
                </Button>
              </div>
              <ul className="grid gap-2.5 self-center">
                {CONSENT.map((x) => (
                  <li key={x.t} className="flex gap-4 rounded-2xl bg-midnight/50 p-4 ring-1 ring-line backdrop-blur transition hover:ring-gold/25">
                    <span className="grid size-9 shrink-0 place-items-center rounded-xl bg-success/10 text-success ring-1 ring-success/25"><x.icon className="size-4" /></span>
                    <div>
                      <div className="font-medium">{x.t}</div>
                      <div className="text-sm text-muted">{x.d}</div>
                    </div>
                  </li>
                ))}
              </ul>
            </div>
          </div>
        </Reveal>

        <div className="mt-16 lg:mt-20">
          <Reveal><SectionHeading eyebrow={`Why ${siteConfig.name}`} title="Designed for meaningful connections" /></Reveal>
          <div className="mt-10 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            {WHY.map((w, i) => (
              <Reveal key={w.title} delay={i * 0.08} className="group h-full rounded-[1.4rem] bg-ivory/[0.02] p-6 ring-1 ring-line transition hover:bg-ivory/[0.04] hover:ring-gold/25">
                <w.icon className="size-6 text-gold transition group-hover:scale-110" />
                <h3 className="mt-5 font-display text-lg">{w.title}</h3>
                <p className="mt-2 text-sm leading-relaxed text-muted">{w.body}</p>
              </Reveal>
            ))}
          </div>
        </div>
      </section>

      {/* FAQ */}
      <section id="faq" className="scroll-mt-20 border-t border-line bg-midnight-2">
        <div className="mx-auto max-w-3xl px-4 py-16 sm:px-6 lg:py-24">
          <Reveal><SectionHeading eyebrow="FAQ" title="Questions, answered" /></Reveal>
          <div className="mt-10"><Faq /></div>
        </div>
      </section>
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(faqJsonLd) }} />
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(siteJsonLd) }} />
    </>
  );
}
