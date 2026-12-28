import Link from "next/link";
import { useId } from "react";
import { siteConfig } from "@/lib/site";
import { cn } from "@/lib/utils";
import { SantaHatShape } from "./christmas";

export function LogoMark({ className }: { className?: string }) {
  // Gradient ids are per instance: with a shared id, every copy paints with the
  // first one's gradient, and nothing shows when that copy is display:none
  // (e.g. the admin sidebar on phones).
  const id = useId().replace(/[^a-zA-Z0-9_-]/g, "");
  const rose = `lg-rose-${id}`;
  const gold = `lg-gold-${id}`;
  return (
    <svg viewBox="0 0 32 32" className={cn("size-8 overflow-visible", className)} aria-hidden>
      <defs>
        <linearGradient id={rose} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#E33D7B" />
          <stop offset="1" stopColor="#C82D69" />
        </linearGradient>
        <linearGradient id={gold} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#F6D8A6" />
          <stop offset="1" stopColor="#E8B76A" />
        </linearGradient>
      </defs>
      <circle cx="12" cy="16" r="9" fill={`url(#${rose})`} />
      <circle cx="20" cy="16" r="9" fill="none" stroke={`url(#${gold})`} strokeWidth="2.5" />
      <g data-festive transform="translate(9.2 7.9) rotate(-18) scale(0.8) translate(-11 -16.5)">
        <SantaHatShape />
      </g>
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
