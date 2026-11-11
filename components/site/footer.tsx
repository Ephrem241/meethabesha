import { EyeOff, ShieldCheck } from "lucide-react";
import Link from "next/link";
import { siteConfig } from "@/lib/site";
import { cn } from "@/lib/utils";
import { Logo } from "./logo";

const COLS = [
  { title: "Explore", links: [{ href: "/profiles", label: "Discover profiles" }, { href: "/plans", label: "Subscription plans" }, { href: "/assistant", label: "AI matchmaker" }, { href: "/#how-it-works", label: "How it works" }, { href: "/#faq", label: "FAQ" }] },
  { title: "Account", links: [{ href: "/register", label: "Create account" }, { href: "/login", label: "Sign in" }, { href: "/dashboard/subscription", label: "My subscription" }] },
  // On phones this column spans the full width with its links in two columns.
  { title: "Trust", wide: true, links: [{ href: "/safety", label: "Safety & consent" }, { href: "/removal-request", label: "Correct or remove a profile" }, { href: "/privacy", label: "Privacy policy" }, { href: "/terms", label: "Terms of service" }] },
];

export function SiteFooter() {
  return (
    <footer className="relative overflow-hidden bg-midnight-2 pb-nav">
      <div className="h-px bg-gradient-to-r from-transparent via-gold/40 to-transparent" aria-hidden />
      <div className="pointer-events-none absolute -left-32 top-0 size-80 rounded-full bg-rose/10 blur-3xl" aria-hidden />
      {/* Phones: brand on top, then link groups side by side (2 columns); md+: brand + 3 columns in one row. */}
      <div className="relative mx-auto grid max-w-7xl grid-cols-2 gap-x-6 gap-y-9 px-4 py-12 sm:grid-cols-3 sm:px-6 md:grid-cols-[1.5fr_repeat(3,1fr)] md:gap-10 md:py-16">
        <div className="col-span-2 sm:col-span-3 md:col-span-1">
          <Logo />
          <p className="mt-4 max-w-sm text-sm leading-relaxed text-muted md:max-w-xs">
            Verified, consent-first profiles. Adults only (21+). Every profile is created by our team with the permission of the person shown.
          </p>
          <ul className="mt-5 flex flex-wrap gap-2 text-xs">
            <li className="inline-flex items-center gap-1.5 rounded-full bg-ivory/[0.05] px-3 py-1.5 text-ivory/80 ring-1 ring-line">
              <ShieldCheck className="size-3.5 text-success" /> Consent verified
            </li>
            <li className="inline-flex items-center gap-1.5 rounded-full bg-ivory/[0.05] px-3 py-1.5 text-ivory/80 ring-1 ring-line">
              <EyeOff className="size-3.5 text-gold" /> Faces blurred for visitors
            </li>
            <li className="inline-flex items-center rounded-full bg-rose/15 px-3 py-1.5 font-semibold text-[#ff8db6] ring-1 ring-rose/30">21+</li>
          </ul>
        </div>
        {COLS.map((c) => (
          <div key={c.title} className={cn(c.wide && "col-span-2 sm:col-span-1")}>
            <h2 className="eyebrow">{c.title}</h2>
            <ul className={cn("mt-3", c.wide ? "grid grid-cols-2 gap-x-6 sm:block sm:space-y-0.5" : "space-y-0.5")}>
              {c.links.map((l) => (
                <li key={l.href}>
                  <Link href={l.href} className="inline-flex min-h-10 items-center text-sm text-ivory/70 transition hover:translate-x-0.5 hover:text-ivory md:min-h-8">{l.label}</Link>
                </li>
              ))}
            </ul>
          </div>
        ))}
      </div>
      <div className="relative border-t border-line">
        <div className="mx-auto flex max-w-7xl flex-col items-center gap-1.5 px-4 py-5 text-center text-xs text-muted sm:flex-row sm:justify-between sm:px-6 sm:py-6 sm:text-left">
          <p>© {new Date().getFullYear()} {siteConfig.name}. All rights reserved.</p>
          <p>21+ only · Prices in Ethiopian Birr (ETB)</p>
        </div>
      </div>
    </footer>
  );
}
