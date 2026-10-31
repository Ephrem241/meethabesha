"use client";

import { Gem, Heart, Settings, Unlock, User } from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { cn } from "@/lib/utils";

const LINKS = [
  { href: "/account", label: "Overview", icon: User },
  { href: "/account/subscription", label: "Subscription", icon: Gem },
  { href: "/account/unlocked", label: "Unlocked", icon: Unlock },
  { href: "/account/favorites", label: "Favorites", icon: Heart },
  { href: "/account/settings", label: "Settings", icon: Settings },
];

export function AccountNav() {
  const pathname = usePathname();
  return (
    <nav aria-label="Account" className="no-scrollbar -mx-4 flex gap-2 overflow-x-auto px-4 lg:mx-0 lg:flex-col lg:gap-1 lg:px-0">
      {LINKS.map(({ href, label, icon: Icon }) => {
        const active = pathname === href;
        return (
          <Link
            key={href}
            href={href}
            aria-current={active ? "page" : undefined}
            className={cn(
              "flex shrink-0 items-center gap-2.5 rounded-full px-4 py-2 text-sm ring-1 transition lg:rounded-xl lg:ring-0",
              active ? "bg-ivory/10 text-ivory ring-ivory/20" : "text-muted ring-line hover:text-ivory lg:hover:bg-ivory/5",
            )}
          >
            <Icon className="size-4" /> {label}
          </Link>
        );
      })}
    </nav>
  );
}
