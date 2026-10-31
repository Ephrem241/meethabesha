"use client";

import { Compass, Gem, Heart, Home, User } from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { cn } from "@/lib/utils";

const ITEMS = [
  { href: "/", label: "Home", icon: Home, match: (p: string) => p === "/" },
  { href: "/discover", label: "Discover", icon: Compass, match: (p: string) => p.startsWith("/discover") || p.startsWith("/profiles") },
  { href: "/account/favorites", label: "Saved", icon: Heart, match: (p: string) => p.startsWith("/account/favorites") },
  { href: "/plans", label: "Plans", icon: Gem, match: (p: string) => p.startsWith("/plans") || p.startsWith("/checkout") },
  { href: "/account", label: "Account", icon: User, match: (p: string) => p === "/account" || (p.startsWith("/account/") && !p.startsWith("/account/favorites")) },
];

/** Customer bottom navigation for phones. */
export function BottomNav() {
  const pathname = usePathname();
  return (
    <nav
      aria-label="Primary"
      className="fixed inset-x-0 bottom-0 z-40 border-t border-line bg-midnight/90 pb-[env(safe-area-inset-bottom)] backdrop-blur-xl md:hidden"
    >
      <ul className="mx-auto grid max-w-md grid-cols-5">
        {ITEMS.map(({ href, label, icon: Icon, match }) => {
          const active = match(pathname);
          return (
            <li key={href}>
              <Link
                href={href}
                aria-current={active ? "page" : undefined}
                className={cn("flex flex-col items-center gap-1 py-2.5 text-[11px] font-medium transition", active ? "text-ivory" : "text-muted")}
              >
                <span className={cn("grid h-7 w-12 place-items-center rounded-full transition", active && "bg-rose/20 text-rose")}>
                  <Icon className="size-5" strokeWidth={active ? 2.4 : 1.8} />
                </span>
                {label}
              </Link>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}
