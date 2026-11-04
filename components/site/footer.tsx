import Link from "next/link";
import { siteConfig } from "@/lib/site";
import { Logo } from "./logo";

import { cn } from "@/lib/utils";

const COLS = [
  { title: "Explore", links: [{ href: "/profiles", label: "Discover profiles" }, { href: "/plans", label: "Subscription plans" }, { href: "/#how-it-works", label: "How it works" }, { href: "/#faq", label: "FAQ" }] },
  { title: "Account", links: [{ href: "/register", label: "Create account" }, { href: "/login", label: "Sign in" }, { href: "/dashboard/subscription", label: "My subscription" }] },
  // On phones this column spans the full width with its links in two columns.
  { title: "Trust", wide: true, links: [{ href: "/safety", label: "Safety & consent" }, { href: "/removal-request", label: "Correct or remove a profile" }, { href: "/privacy", label: "Privacy policy" }, { href: "/terms", label: "Terms of service" }] },
];

export function SiteFooter() {
  return (
    <footer className="border-t border-line bg-midnight-2 pb-[calc(5.5rem+env(safe-area-inset-bottom))] md:pb-0">
      {/* Phones: brand on top, then link groups side by side (2 columns); md+: brand + 3 columns in one row. */}
      <div className="mx-auto grid max-w-7xl grid-cols-2 gap-x-6 gap-y-8 px-4 py-10 sm:grid-cols-3 sm:px-6 md:grid-cols-[1.4fr_repeat(3,1fr)] md:gap-10 md:py-14">
        <div className="col-span-2 sm:col-span-3 md:col-span-1">
          <Logo />
          <p className="mt-3 max-w-sm text-sm leading-relaxed text-muted md:mt-4 md:max-w-xs">
            Verified, consent-first profiles. Adults only (18+). Every profile is created by our team with the permission of the person shown.
          </p>
        </div>
        {COLS.map((c) => (
          <div key={c.title} className={cn(c.wide && "col-span-2 sm:col-span-1")}>
            <h2 className="text-xs font-semibold uppercase tracking-[0.16em] text-gold">{c.title}</h2>
            <ul className={cn("mt-3 md:mt-4", c.wide ? "grid grid-cols-2 gap-x-6 gap-y-1.5 sm:block sm:space-y-1.5" : "space-y-1.5")}>
              {c.links.map((l) => (
                <li key={l.href}>
                  <Link href={l.href} className="inline-block py-0.5 text-sm text-ivory/75 hover:text-ivory">{l.label}</Link>
                </li>
              ))}
            </ul>
          </div>
        ))}
      </div>
      <div className="border-t border-line">
        <div className="mx-auto flex max-w-7xl flex-col items-center gap-1.5 px-4 py-5 text-center text-xs text-muted sm:flex-row sm:justify-between sm:px-6 sm:py-6 sm:text-left">
          <p>© {new Date().getFullYear()} {siteConfig.name}. All rights reserved.</p>
          <p>18+ only · Prices in Ethiopian Birr (ETB)</p>
        </div>
      </div>
    </footer>
  );
}
