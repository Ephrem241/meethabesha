import type { Metadata } from "next";
import { ArrowRight, BadgeCheck, Compass, EyeOff, FileCheck2, Gem, HeartHandshake, Lock, MessageCircle, ShieldCheck, UserCheck, type LucideIcon } from "lucide-react";
import Link from "next/link";
import { Faq } from "@/components/home/faq";
import { FeaturedProfiles } from "@/components/home/featured";
import { HeroStats } from "@/components/home/hero-stats";
import { PlansPreview } from "@/components/home/plans-preview";
import { GoldText } from "@/components/site/rich-text";
import { Button } from "@/components/ui/button";
import { SectionErrorBoundary } from "@/components/ui/error-boundary";
import { Reveal } from "@/components/ui/reveal";
import { SectionHeading } from "@/components/ui/section-heading";
import type { TextItem } from "@/convex/lib/siteTexts";
import { pageMetadata } from "@/lib/seo";
import { siteConfig } from "@/lib/site";
import { getSiteTexts } from "@/lib/site-texts";

export const metadata: Metadata = pageMetadata({
  title: `${siteConfig.name} — Habesha & Ethiopian Online Dating`,
  description:
    "Ethiopian online dating for Habesha singles in Addis Ababa and abroad. Verified profiles, faces blurred, adults 21+. Preview free, then unlock contacts.",
  path: "/",
  absoluteTitle: true,
});

// Icons of the editable lists (texts: convex/lib/siteTexts.ts). Extra entries go round again.
const STEP_ICONS = [Compass, Gem, Lock, MessageCircle];
const WHY_ICONS = [UserCheck, BadgeCheck, HeartHandshake, Gem];
const TRUST_ICONS = [FileCheck2, EyeOff, Lock, ShieldCheck, HeartHandshake];

const withIcons = (items: TextItem[], icons: LucideIcon[]) => items.map((item, i) => ({ ...item, icon: icons[i % icons.length] }));

/** JSON-LD for a script tag. "<" is escaped so a text can't close the tag. */
const jsonLd = (data: unknown) => ({ __html: JSON.stringify(data).replace(/</g, "\\u003c") });

export default async function HomePage() {
  const t = await getSiteTexts();
  const steps = withIcons(t["steps.items"], STEP_ICONS);
  const why = withIcons(t["why.items"], WHY_ICONS);
  const trust = withIcons(t["trust.items"], TRUST_ICONS);
  const faq = t["faq.items"];
  const faqJsonLd = {
    "@context": "https://schema.org",
    "@type": "FAQPage",
    mainEntity: faq.map((f) => ({ "@type": "Question", name: f.title, acceptedAnswer: { "@type": "Answer", text: f.body } })),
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
        <div className="relative mx-auto max-w-7xl px-4 pb-16 pt-10 sm:px-6 md:pt-16 lg:pb-24 lg:pt-20">
          <div className="mx-auto flex max-w-3xl animate-fade-up flex-col items-center text-center">
            <p className="inline-flex items-center gap-2 rounded-full bg-ivory/[0.05] px-3.5 py-1.5 text-xs font-medium text-ivory/85 ring-1 ring-gold/25">
              <ShieldCheck className="size-3.5 shrink-0 text-success" /> <span lang={/[\u1200-\u137f]/.test(t["hero.badge"]) ? "am" : undefined}>{t["hero.badge"]}</span>
            </p>
            <h1 className="mt-6 font-display text-[2.75rem] leading-[1.02] sm:text-6xl lg:text-[4.5rem]">
              <GoldText text={t["hero.title"]} className="block" />
            </h1>
            <p className="mt-6 max-w-xl text-lg leading-relaxed text-ivory/70">
              {t["hero.body"]}
            </p>
            <div className="mt-8 flex w-full flex-col justify-center gap-3 sm:w-auto sm:flex-row">
              <Button asChild size="lg">
                <Link href="/profiles">{t["hero.primaryButton"]} <ArrowRight /></Link>
              </Button>
              <Button asChild size="lg" variant="outline">
                <Link href="/plans"><Gem /> {t["hero.secondaryButton"]}</Link>
              </Button>
            </div>
            <div className="mt-10 w-full">
              <SectionErrorBoundary fallback={null}><HeroStats /></SectionErrorBoundary>
            </div>
          </div>
        </div>
      </section>

      {/* Free sample profiles */}
      <section className="relative border-t border-line bg-midnight-2">
        <div className="mx-auto max-w-7xl px-4 py-16 sm:px-6 lg:py-24">
          <Reveal>
            <SectionHeading
              align="left"
              eyebrow={t["samples.eyebrow"]}
              title={<GoldText text={t["samples.title"]} />}
              description={t["samples.body"]}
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
      {steps.length > 0 && <section id="how-it-works" className="relative scroll-mt-20 overflow-hidden">
        <div className="pointer-events-none absolute -right-40 top-10 size-96 rounded-full bg-rose/10 blur-3xl" aria-hidden />
        <div className="relative mx-auto max-w-7xl px-4 py-16 sm:px-6 lg:py-24">
          <Reveal><SectionHeading eyebrow={t["steps.eyebrow"]} title={<GoldText text={t["steps.title"]} />} /></Reveal>
          <ol className="mt-12 grid gap-4 sm:grid-cols-2 lg:grid-cols-4 lg:gap-5">
            {steps.map((s, i) => (
              <li key={i}>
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
      </section>}

      {/* Membership */}
      <section className="relative overflow-hidden border-y border-line bg-midnight-2">
        <div className="pointer-events-none absolute left-1/2 top-0 h-px w-2/3 -translate-x-1/2 bg-gradient-to-r from-transparent via-gold/40 to-transparent" aria-hidden />
        <div className="pointer-events-none absolute -left-32 bottom-0 size-96 rounded-full bg-gold/[0.06] blur-3xl" aria-hidden />
        <div className="relative mx-auto max-w-7xl px-4 py-16 sm:px-6 lg:py-24">
          <Reveal>
            <SectionHeading
              eyebrow={t["membership.eyebrow"]}
              title={<GoldText text={t["membership.title"]} />}
              description={t["membership.body"]}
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
                <p className="eyebrow">{t["trust.eyebrow"]}</p>
                <h2 className="mt-3 font-display text-3xl leading-tight sm:text-[2.6rem]">
                  <GoldText text={t["trust.title"]} />
                </h2>
                <p className="mt-5 leading-relaxed text-ivory/70">
                  {t["trust.body"]}
                </p>
                <Button asChild variant="outline" className="mt-7">
                  <Link href="/safety">{t["trust.button"]}</Link>
                </Button>
              </div>
              <ul className="grid gap-2.5 self-center">
                {trust.map((x, i) => (
                  <li key={i} className="flex gap-4 rounded-2xl bg-midnight/50 p-4 ring-1 ring-line backdrop-blur transition hover:ring-gold/25">
                    <span className="grid size-9 shrink-0 place-items-center rounded-xl bg-success/10 text-success ring-1 ring-success/25"><x.icon className="size-4" /></span>
                    <div>
                      <div className="font-medium">{x.title}</div>
                      <div className="text-sm text-muted">{x.body}</div>
                    </div>
                  </li>
                ))}
              </ul>
            </div>
          </div>
        </Reveal>

        {why.length > 0 && <div className="mt-16 lg:mt-20">
          <Reveal><SectionHeading eyebrow={t["why.eyebrow"]} title={<GoldText text={t["why.title"]} />} /></Reveal>
          <div className="mt-10 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            {why.map((w, i) => (
              <Reveal key={i} delay={i * 0.08} className="group h-full rounded-[1.4rem] bg-ivory/[0.02] p-6 ring-1 ring-line transition hover:bg-ivory/[0.04] hover:ring-gold/25">
                <w.icon className="size-6 text-gold transition group-hover:scale-110" />
                <h3 className="mt-5 font-display text-lg">{w.title}</h3>
                <p className="mt-2 text-sm leading-relaxed text-muted">{w.body}</p>
              </Reveal>
            ))}
          </div>
        </div>}
      </section>

      {/* FAQ */}
      {faq.length > 0 && <section id="faq" className="scroll-mt-20 border-t border-line bg-midnight-2">
        <div className="mx-auto max-w-3xl px-4 py-16 sm:px-6 lg:py-24">
          <Reveal><SectionHeading eyebrow={t["faq.eyebrow"]} title={<GoldText text={t["faq.title"]} />} /></Reveal>
          <div className="mt-10"><Faq items={faq} /></div>
        </div>
      </section>}
      {faq.length > 0 && <script type="application/ld+json" dangerouslySetInnerHTML={jsonLd(faqJsonLd)} />}
      <script type="application/ld+json" dangerouslySetInnerHTML={jsonLd(siteJsonLd)} />
    </>
  );
}
