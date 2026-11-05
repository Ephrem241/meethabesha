import Link from "next/link";
import { siteConfig } from "@/lib/site";
import { cn } from "@/lib/utils";

export function LogoMark({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 32 32" className={cn("size-8", className)} aria-hidden>
      <defs>
        <linearGradient id="lg-rose" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#E33D7B" />
          <stop offset="1" stopColor="#C82D69" />
        </linearGradient>
        <linearGradient id="lg-gold" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#F6D8A6" />
          <stop offset="1" stopColor="#E8B76A" />
        </linearGradient>
      </defs>
      <circle cx="12" cy="16" r="9" fill="url(#lg-rose)" />
      <circle cx="20" cy="16" r="9" fill="none" stroke="url(#lg-gold)" strokeWidth="2.5" />
    </svg>
  );
}

export function Logo({ href = "/", className }: { href?: string; className?: string }) {
  return (
    <Link href={href} className={cn("group flex items-center gap-2.5", className)} aria-label={`${siteConfig.name} home`}>
      <LogoMark className="transition duration-500 group-hover:rotate-[-8deg]" />
      <span className="font-display text-lg font-semibold tracking-tight">{siteConfig.name}</span>
    </Link>
  );
}
