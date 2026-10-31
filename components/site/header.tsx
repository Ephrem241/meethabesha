"use client";

import { useAuthActions } from "@convex-dev/auth/react";
import * as DM from "@radix-ui/react-dropdown-menu";
import { Gem, Heart, LayoutDashboard, LogOut, Settings, Shield, Unlock, User } from "lucide-react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import { useViewer } from "@/hooks/use-viewer";
import { cn, initials } from "@/lib/utils";
import { Logo } from "./logo";

const NAV = [
  { href: "/discover", label: "Discover" },
  { href: "/plans", label: "Plans" },
  { href: "/#how-it-works", label: "How it works" },
  { href: "/safety", label: "Safety" },
];

export function SiteHeader() {
  const pathname = usePathname();
  const { viewer, isLoading } = useViewer();
  return (
    <header className="sticky top-0 z-40 border-b border-line bg-midnight/80 backdrop-blur-xl pt-[env(safe-area-inset-top)]">
      <div className="mx-auto flex h-16 max-w-7xl items-center justify-between gap-4 px-4 sm:px-6">
        {/* On narrow phones show only the mark so Sign in + Join free fit beside it. */}
        <Logo className="min-w-0 [&>span]:max-[399px]:sr-only" />
        <nav className="hidden items-center gap-1 md:flex" aria-label="Main">
          {NAV.map((n) => (
            <Link
              key={n.href}
              href={n.href}
              className={cn(
                "rounded-full px-4 py-2 text-sm text-ivory/75 transition hover:text-ivory",
                pathname.startsWith(n.href) && n.href !== "/#how-it-works" && "bg-ivory/8 text-ivory",
              )}
            >
              {n.label}
            </Link>
          ))}
        </nav>
        <div className="flex items-center gap-2">
          {isLoading ? (
            <div className="size-10 animate-pulse rounded-full bg-ivory/8" />
          ) : viewer ? (
            <>
              {viewer.subscription && (
                <Link href="/account/subscription" className="hidden items-center gap-1.5 rounded-full bg-gold/12 px-3 py-1.5 text-xs font-medium text-gold ring-1 ring-gold/25 sm:flex">
                  <Gem className="size-3.5" /> {viewer.subscription.remainingCredits} credits
                </Link>
              )}
              <AccountMenu name={viewer.name ?? viewer.email ?? "Account"} isStaff={viewer.isStaff} />
            </>
          ) : (
            <>
              <Button asChild variant="ghost" size="sm" className="px-3 sm:px-3.5">
                <Link href="/login">Sign in</Link>
              </Button>
              <Button asChild size="sm">
                <Link href="/register">Join free</Link>
              </Button>
            </>
          )}
        </div>
      </div>
    </header>
  );
}

function AccountMenu({ name, isStaff }: { name: string; isStaff: boolean }) {
  const { signOut } = useAuthActions();
  const router = useRouter();
  const item = "flex cursor-pointer items-center gap-3 rounded-xl px-3 py-2.5 text-sm outline-none data-[highlighted]:bg-ivory/8 [&_svg]:size-4 [&_svg]:text-muted";
  return (
    <DM.Root>
      <DM.Trigger className="grid size-10 place-items-center rounded-full bg-gradient-to-br from-rose to-plum-2 text-sm font-semibold ring-2 ring-line" aria-label="Account menu">
        {initials(name) || <User className="size-4" />}
      </DM.Trigger>
      <DM.Portal>
        <DM.Content align="end" sideOffset={8} className="z-50 w-60 rounded-2xl border border-line bg-plum p-1.5 shadow-2xl">
          <div className="truncate px-3 py-2 text-xs text-muted">{name}</div>
          <DM.Item className={item} onSelect={() => router.push("/account")}><User /> My account</DM.Item>
          <DM.Item className={item} onSelect={() => router.push("/account/subscription")}><Gem /> Subscription</DM.Item>
          <DM.Item className={item} onSelect={() => router.push("/account/unlocked")}><Unlock /> Unlocked contacts</DM.Item>
          <DM.Item className={item} onSelect={() => router.push("/account/favorites")}><Heart /> Favorites</DM.Item>
          <DM.Item className={item} onSelect={() => router.push("/account/settings")}><Settings /> Settings</DM.Item>
          {isStaff && (
            <>
              <DM.Separator className="my-1 h-px bg-line" />
              <DM.Item className={item} onSelect={() => router.push("/admin")}><LayoutDashboard /> Admin dashboard</DM.Item>
            </>
          )}
          <DM.Separator className="my-1 h-px bg-line" />
          <DM.Item className={item} onSelect={() => router.push("/safety")}><Shield /> Safety & privacy</DM.Item>
          <DM.Item
            className={item}
            onSelect={async () => {
              await signOut();
              router.push("/");
            }}
          >
            <LogOut /> Sign out
          </DM.Item>
        </DM.Content>
      </DM.Portal>
    </DM.Root>
  );
}
