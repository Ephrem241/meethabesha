import { BadgeCheck, EyeOff, Lock, ShieldCheck } from "lucide-react";
import { LogoMark } from "@/components/site/logo";
import { siteConfig } from "@/lib/site";

const TRUST = [
  { icon: BadgeCheck, t: "Verified, consent-first profiles", d: "Every profile is created by our team with the person's permission." },
  { icon: EyeOff, t: "Private by default", d: "Faces are blurred for visitors. Members see full photos of the profiles their membership includes." },
  { icon: Lock, t: "Contact details stay private", d: "Revealed only when a member unlocks a profile." },
];

export function AuthShell({ title, subtitle, children, footer }: { title: string; subtitle?: string; children: React.ReactNode; footer?: React.ReactNode }) {
  return (
    <div className="relative overflow-hidden px-4 py-10 sm:py-16">
      <div className="pointer-events-none absolute inset-x-0 top-0 h-96 bg-[radial-gradient(ellipse_60%_80%_at_50%_0%,rgba(200,45,105,0.2),transparent_70%)]" />
      <div className="pointer-events-none absolute -bottom-40 -left-40 size-96 rounded-full bg-gold/[0.06] blur-3xl" />
      <div className="relative mx-auto grid w-full max-w-md items-center gap-12 lg:max-w-5xl lg:grid-cols-[1fr_minmax(0,440px)]">
        {/* Brand panel (large screens). */}
        <aside className="hairline-gold relative hidden overflow-hidden rounded-[2rem] bg-gradient-to-br from-plum-2 via-plum to-midnight-2 p-10 lg:block">
          <div className="pointer-events-none absolute -right-20 -top-20 size-72 rounded-full bg-rose/20 blur-3xl" />
          <div className="relative">
            <LogoMark className="size-12" />
            <p className="eyebrow mt-8">{siteConfig.name}</p>
            <h2 className="mt-3 font-display text-4xl leading-tight">
              Meet someone <span className="text-gradient-gold italic">worth knowing</span>
            </h2>
            <ul className="mt-8 space-y-3">
              {TRUST.map((x) => (
                <li key={x.t} className="flex gap-4 rounded-2xl bg-midnight/40 p-4 ring-1 ring-line">
                  <span className="grid size-9 shrink-0 place-items-center rounded-xl bg-gold/10 text-gold ring-1 ring-gold/25"><x.icon className="size-4" /></span>
                  <div>
                    <div className="text-sm font-medium">{x.t}</div>
                    <div className="mt-0.5 text-xs leading-relaxed text-muted">{x.d}</div>
                  </div>
                </li>
              ))}
            </ul>
          </div>
        </aside>

        <div className="animate-fade-up">
          <div className="mb-7 flex flex-col items-center text-center">
            <LogoMark className="size-11 lg:hidden" />
            <h1 className="mt-4 font-display text-3xl sm:text-4xl lg:mt-0">{title}</h1>
            {subtitle && <p className="mt-2 text-sm text-muted">{subtitle}</p>}
          </div>
          <div className="surface relative p-6 sm:p-8">
            <div className="pointer-events-none absolute inset-x-10 top-0 h-px bg-gradient-to-r from-transparent via-gold/50 to-transparent" aria-hidden />
            {children}
          </div>
          {footer && <div className="mt-6 text-center text-sm text-muted">{footer}</div>}
          <p className="mt-6 flex items-center justify-center gap-1.5 text-xs text-muted"><ShieldCheck className="size-3.5" /> Adults 21+ only. Your details are never shown publicly.</p>
        </div>
      </div>
    </div>
  );
}

/** Only allow same-site relative redirects. */
export function safeNext(next: string | null) {
  if (!next || !next.startsWith("/") || next.startsWith("//")) return "/dashboard";
  return next;
}
