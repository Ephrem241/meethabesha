import type { Metadata } from "next";
import { ArrowRight, BadgeCheck, Compass, FileCheck2, Gem, HeartHandshake, Lock, MessageCircle, ShieldCheck, UserCheck } from "lucide-react";
import Link from "next/link";
import { Faq, FAQ_ITEMS } from "@/components/home/faq";
import { FeaturedProfiles } from "@/components/home/featured";
import { HeroCollage, HeroVisual } from "@/components/home/hero-visual";
import { PlansPreview } from "@/components/home/plans-preview";
import { Button } from "@/components/ui/button";
import { SectionErrorBoundary } from "@/components/ui/error-boundary";
import { siteConfig } from "@/lib/site";

export const metadata: Metadata = { alternates: { canonical: "/" } };

const STEPS = [
  { icon: Compass, title: "Preview for free", body: "Look through four hand-picked sample profiles, faces blurred — no account needed." },
  { icon: Gem, title: "Choose a membership", body: "VIP opens VIP profiles, VVIP adds VVIP, and Super VVIP opens them all — with full photos and a set number of contact unlocks." },
  { icon: Lock, title: "Unlock a contact", body: "Found someone worth knowing? Use one unlock to reveal the contact details they chose to share." },
  { icon: MessageCircle, title: "Connect directly", body: "Call or message on WhatsApp straight away. Reopening an unlocked profile is always free." },
];

const WHY = [
  { icon: UserCheck, title: "Curated, not crowded", body: "Every profile is created and reviewed by our team. No bots, no fake accounts, no spam." },
  { icon: BadgeCheck, title: "Clear verification", body: "A verified badge means our moderators checked the person's identity and details." },
  { icon: HeartHandshake, title: "Respect built in", body: "People choose what to share and can ask for changes or removal at any time." },
  { icon: Gem, title: "Simple pricing", body: "Transparent memberships in Birr. You always see your remaining unlocks and expiry date." },
];

export default function HomePage() {
  const faqJsonLd = {
    "@context": "https://schema.org",
    "@type": "FAQPage",
    mainEntity: FAQ_ITEMS.map((f) => ({ "@type": "Question", name: f.q, acceptedAnswer: { "@type": "Answer", text: f.a } })),
  };
  const siteJsonLd = [
    { "@context": "https://schema.org", "@type": "WebSite", name: siteConfig.name, url: siteConfig.url, description: siteConfig.description },
    { "@context": "https://schema.org", "@type": "Organization", name: siteConfig.name, url: siteConfig.url, logo: `${siteConfig.url}/icon.svg` },
  ];
  return (
    <>
      {/* Hero */}
      <section className="relative overflow-hidden">
        <div className="pointer-events-none absolute inset-0 bg-[radial-gradient(ellipse_80%_60%_at_70%_0%,rgba(200,45,105,0.22),transparent_60%),radial-gradient(ellipse_60%_50%_at_0%_100%,rgba(232,183,106,0.10),transparent_60%)]" />
        <div className="relative mx-auto grid max-w-7xl items-center gap-10 px-4 pb-16 pt-10 sm:px-6 md:pt-16 lg:grid-cols-[1.05fr_1fr] lg:pb-24">
          <div className="max-w-xl">
            <p className="inline-flex items-center gap-2 rounded-full bg-ivory/6 px-3 py-1.5 text-xs font-medium text-ivory/85 ring-1 ring-line">
              <ShieldCheck className="size-3.5 text-success" /> Verified profiles · Consent first · 18+
            </p>
            <h1 className="mt-5 font-display text-[2.6rem] leading-[1.05] sm:text-6xl lg:text-[4.2rem]">
              Meet someone <span className="text-gradient-gold italic">worth knowing</span>
            </h1>
            <p className="mt-5 text-lg leading-relaxed text-ivory/75">
              Discover interesting people, explore verified profiles, and connect directly through {siteConfig.name}.
            </p>
            <div className="mt-8 flex flex-col gap-3 sm:flex-row">
              <Button asChild size="lg">
                <Link href="/profiles">Explore profiles <ArrowRight /></Link>
              </Button>
              <Button asChild size="lg" variant="secondary">
                <Link href="/plans">View plans</Link>
              </Button>
            </div>
          </div>
          <SectionErrorBoundary fallback={<HeroCollage cards={null} />}><HeroVisual /></SectionErrorBoundary>
        </div>
      </section>

      {/* How it works */}
      <section id="how-it-works" className="scroll-mt-20 border-y border-line bg-midnight-2">
        <div className="mx-auto max-w-7xl px-4 py-16 sm:px-6 lg:py-24">
          <SectionTitle eyebrow="How it works" title="From hello to a real conversation" />
          <ol className="mt-10 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            {STEPS.map((s, i) => (
              <li key={s.title} className="surface relative p-6">
                <span className="absolute right-5 top-4 font-display text-5xl text-ivory/[0.06]">{i + 1}</span>
                <span className="grid size-11 place-items-center rounded-2xl bg-rose/15 text-rose"><s.icon className="size-5" /></span>
                <h3 className="mt-5 font-display text-xl">{s.title}</h3>
                <p className="mt-2 text-sm leading-relaxed text-muted">{s.body}</p>
              </li>
            ))}
          </ol>
        </div>
      </section>

      {/* Featured */}
      <section className="mx-auto max-w-7xl px-4 py-16 sm:px-6 lg:py-24">
        <SectionTitle eyebrow="Free preview" title="Sample profiles" description="Hand-picked by our team and free to view. Choose a plan to see everyone." />
        <div className="mt-10"><SectionErrorBoundary what="profiles"><FeaturedProfiles /></SectionErrorBoundary></div>
      </section>

      {/* Why */}
      <section className="mx-auto max-w-7xl px-4 pb-16 sm:px-6 lg:pb-24">
        <SectionTitle eyebrow={`Why ${siteConfig.name}`} title="Designed for meaningful connections" />
        <div className="mt-10 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {WHY.map((w) => (
            <div key={w.title} className="rounded-[1.4rem] p-6 ring-1 ring-line">
              <w.icon className="size-6 text-gold" />
              <h3 className="mt-4 font-semibold">{w.title}</h3>
              <p className="mt-2 text-sm leading-relaxed text-muted">{w.body}</p>
            </div>
          ))}
        </div>
      </section>

      {/* Verification & privacy */}
      <section className="mx-auto max-w-7xl px-4 pb-16 sm:px-6 lg:pb-24">
        <div className="relative overflow-hidden rounded-[2rem] bg-gradient-to-br from-plum-2 via-plum to-midnight-2 p-8 ring-1 ring-line sm:p-12">
          <div className="pointer-events-none absolute -right-20 -top-20 size-72 rounded-full bg-rose/20 blur-3xl" />
          <div className="relative grid gap-10 lg:grid-cols-2">
            <div>
              <p className="text-xs font-semibold uppercase tracking-[0.18em] text-gold">Verification & privacy</p>
              <h2 className="mt-3 font-display text-3xl sm:text-4xl">Consent isn&apos;t a checkbox. It&apos;s the foundation.</h2>
              <p className="mt-4 leading-relaxed text-ivory/75">
                Before any profile goes live, our team records the person&apos;s documented permission to publish their photos and share their contact details. They can withdraw it at any time, and their details disappear from the platform.
              </p>
              <Button asChild variant="outline" className="mt-6">
                <Link href="/safety">Read our safety commitments</Link>
              </Button>
            </div>
            <ul className="grid gap-3 self-center">
              {[
                { icon: FileCheck2, t: "Documented consent for every profile", d: "Source and date recorded before publication." },
                { icon: Lock, t: "Contact details stay private", d: "Never shown publicly — only revealed after a member unlocks." },
                { icon: ShieldCheck, t: "Adults only", d: "Every profile subject is age-checked as 18 or older." },
                { icon: HeartHandshake, t: "Correction & removal on request", d: "Anyone featured can ask us to update or remove their profile." },
              ].map((x) => (
                <li key={x.t} className="flex gap-4 rounded-2xl bg-midnight/40 p-4 ring-1 ring-line">
                  <x.icon className="mt-0.5 size-5 shrink-0 text-success" />
                  <div>
                    <div className="font-medium">{x.t}</div>
                    <div className="text-sm text-muted">{x.d}</div>
                  </div>
                </li>
              ))}
            </ul>
          </div>
        </div>
      </section>

      {/* Plans */}
      <section className="border-t border-line bg-midnight-2">
        <div className="mx-auto max-w-7xl px-4 py-16 sm:px-6 lg:py-24">
          <SectionTitle eyebrow="Membership" title="Plans that fit how you connect" description="Monthly subscriptions. Prices in Ethiopian Birr." />
          <div className="mt-12"><SectionErrorBoundary what="plans"><PlansPreview /></SectionErrorBoundary></div>
        </div>
      </section>

      {/* FAQ */}
      <section id="faq" className="mx-auto max-w-3xl scroll-mt-20 px-4 py-16 sm:px-6 lg:py-24">
        <SectionTitle eyebrow="FAQ" title="Questions, answered" />
        <div className="mt-10"><Faq /></div>
      </section>
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(faqJsonLd) }} />
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(siteJsonLd) }} />
    </>
  );
}

function SectionTitle({ eyebrow, title, description }: { eyebrow: string; title: string; description?: string }) {
  return (
    <div className="mx-auto max-w-2xl text-center">
      <p className="text-xs font-semibold uppercase tracking-[0.18em] text-gold">{eyebrow}</p>
      <h2 className="mt-3 font-display text-3xl sm:text-[2.6rem] sm:leading-tight">{title}</h2>
      {description && <p className="mt-3 text-muted">{description}</p>}
    </div>
  );
}
