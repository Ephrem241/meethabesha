"use client";

import { Compass, Gem, Heart, Home, User } from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { cn } from "@/lib/utils";

const ITEMS = [
  { href: "/", label: "Home", icon: Home, match: (p: string) => p === "/" },
  { href: "/profiles", label: "Discover", icon: Compass, match: (p: string) => p.startsWith("/profiles") },
  { href: "/dashboard/favorites", label: "Saved", icon: Heart, match: (p: string) => p.startsWith("/dashboard/favorites") },
  { href: "/plans", label: "Plans", icon: Gem, match: (p: string) => p.startsWith("/plans") || p.startsWith("/checkout") },
  { href: "/dashboard", label: "Account", icon: User, match: (p: string) => p === "/dashboard" || (p.startsWith("/dashboard/") && !p.startsWith("/dashboard/favorites")) },
];

/** Customer bottom navigation for phones: a floating glass bar above the safe area. */
export function BottomNav() {
  const pathname = usePathname();
  return (
    <nav aria-label="Primary" className="fixed inset-x-3 bottom-[max(0.75rem,env(safe-area-inset-bottom))] z-40 md:hidden">
      <ul className="glass mx-auto grid max-w-md grid-cols-5 rounded-[1.4rem] p-1 shadow-[0_20px_50px_-15px_rgb(0_0_0/0.9)] ring-1 ring-ivory/10">
        {ITEMS.map(({ href, label, icon: Icon, match }) => {
          const active = match(pathname);
          return (
            <li key={href}>
              <Link
                href={href}
                aria-current={active ? "page" : undefined}
                className={cn(
                  "relative flex flex-col items-center gap-0.5 rounded-2xl py-2 text-[10.5px] font-medium tracking-wide transition",
                  active ? "bg-ivory/[0.07] text-ivory" : "text-muted active:bg-ivory/5",
                )}
              >
                <Icon className={cn("size-[22px] transition", active && "text-gold")} strokeWidth={active ? 2.2 : 1.7} />
                {label}
                {active && <span className="absolute top-0 h-0.5 w-6 rounded-full bg-gradient-to-r from-gold-soft to-gold" aria-hidden />}
              </Link>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}
