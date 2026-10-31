import Link from "next/link";
import { siteConfig } from "@/lib/site";
import { Logo } from "./logo";

const COLS = [
  { title: "Explore", links: [{ href: "/discover", label: "Discover profiles" }, { href: "/plans", label: "Subscription plans" }, { href: "/#how-it-works", label: "How it works" }, { href: "/#faq", label: "FAQ" }] },
  { title: "Account", links: [{ href: "/register", label: "Create account" }, { href: "/login", label: "Sign in" }, { href: "/account/subscription", label: "My subscription" }] },
  { title: "Trust", links: [{ href: "/safety", label: "Safety & consent" }, { href: "/removal-request", label: "Correct or remove a profile" }, { href: "/privacy", label: "Privacy policy" }, { href: "/terms", label: "Terms of service" }] },
];

export function SiteFooter() {
  return (
    <footer className="border-t border-line bg-midnight-2 pb-[calc(5.5rem+env(safe-area-inset-bottom))] md:pb-0">
      <div className="mx-auto grid max-w-7xl gap-10 px-4 py-14 sm:px-6 md:grid-cols-[1.4fr_repeat(3,1fr)]">
        <div>
          <Logo />
          <p className="mt-4 max-w-xs text-sm leading-relaxed text-muted">
            Verified, consent-first profiles. Adults only (18+). Every profile is created by our team with the permission of the person shown.
          </p>
        </div>
        {COLS.map((c) => (
          <div key={c.title}>
            <h2 className="text-xs font-semibold uppercase tracking-[0.16em] text-gold">{c.title}</h2>
            <ul className="mt-4 space-y-2.5">
              {c.links.map((l) => (
                <li key={l.href}>
                  <Link href={l.href} className="text-sm text-ivory/75 hover:text-ivory">{l.label}</Link>
                </li>
              ))}
            </ul>
          </div>
        ))}
      </div>
      <div className="border-t border-line">
        <div className="mx-auto flex max-w-7xl flex-col gap-2 px-4 py-6 text-xs text-muted sm:flex-row sm:justify-between sm:px-6">
          <p>© {new Date().getFullYear()} {siteConfig.name}. All rights reserved.</p>
          <p>18+ only · Prices in Ethiopian Birr (ETB)</p>
        </div>
      </div>
    </footer>
  );
}
