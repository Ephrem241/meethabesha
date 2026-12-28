"use client";

import { useAuthActions, useQuery } from "@/lib/rpc/react";
import * as DM from "@radix-ui/react-dropdown-menu";
import { CalendarHeart, Download, Gem, Heart, LayoutDashboard, LogOut, MessageCircleQuestion, Settings, Shield, Unlock, User } from "lucide-react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { UnreadBadge } from "@/components/inquiries/inquiry-status";
import { useCanInstall } from "@/components/pwa/pwa-provider";
import { Button } from "@/components/ui/button";
import { api } from "@/convex/_generated/api";
import { useInquiryNotifications, useInquiryUnread } from "@/hooks/use-inquiry-notifications";
import { useMeetingNotifications, useMeetingUnread } from "@/hooks/use-meeting-notifications";
import { useForgetPushDevice } from "@/hooks/use-push";
import { useViewer } from "@/hooks/use-viewer";
import { promptInstall } from "@/lib/pwa";
import { cn, initials } from "@/lib/utils";
import { SantaHat } from "./christmas";
import { Logo } from "./logo";

const NAV = [
  { href: "/profiles", label: "Discover" },
  { href: "/plans", label: "Membership" },
  // Tablets: left out of the header (still in the footer and on the home page) so everything fits.
  { href: "/#how-it-works", label: "How it works", wide: true },
  { href: "/safety", label: "Safety" },
];

export function SiteHeader() {
  const pathname = usePathname();
  const { viewer, isLoading } = useViewer();
  useInquiryNotifications(!!viewer);
  useMeetingNotifications(!!viewer);
  return (
    <header className="glass sticky top-0 z-40 pt-[env(safe-area-inset-top)]">
      <div className="mx-auto flex h-16 max-w-7xl items-center justify-between gap-3 px-4 sm:gap-4 sm:px-6 lg:h-[4.5rem]">
        {/* Smaller wordmark on phones so it fits beside Sign in + Join now; on the narrowest screens it wraps to two lines. */}
        <Logo className="gap-2 max-sm:min-w-0 sm:gap-2.5 [&>span]:leading-tight [&>span]:text-[15px] sm:[&>span]:text-xl [&>svg]:size-7 [&>svg]:shrink-0 sm:[&>svg]:size-8" />
        <nav className="hidden items-center gap-1 md:flex" aria-label="Main">
          {NAV.map((n) => {
            const active = pathname.startsWith(n.href) && n.href !== "/#how-it-works";
            return (
              <Link
                key={n.href}
                href={n.href}
                aria-current={active ? "page" : undefined}
                className={cn(
                  "relative whitespace-nowrap px-2 py-2 text-[12px] font-medium uppercase tracking-[0.08em] transition lg:px-4 lg:text-[13px] lg:tracking-[0.12em]",
                  active ? "text-ivory" : "text-ivory/60 hover:text-ivory",
                  "wide" in n && n.wide && "max-lg:hidden",
                )}
              >
                {n.label}
                <span
                  aria-hidden
                  className={cn(
                    "absolute inset-x-2 -bottom-0.5 h-px origin-center bg-gradient-to-r from-transparent via-gold to-transparent transition-transform duration-300 lg:inset-x-4",
                    active ? "scale-x-100" : "scale-x-0",
                  )}
                />
              </Link>
            );
          })}
        </nav>
        <div className="flex shrink-0 items-center gap-1.5 sm:gap-2.5">
          {isLoading ? (
            <div className="size-10 rounded-full shimmer" />
          ) : viewer ? (
            <>
              {viewer.subscription && (
                <Link
                  href="/dashboard/subscription"
                  aria-label={`${viewer.subscription.remainingCredits} contact credits left`}
                  className="flex h-10 items-center gap-1.5 rounded-full bg-gold/10 px-3 text-xs font-medium text-gold ring-1 ring-gold/30 transition hover:bg-gold/15 sm:h-auto sm:px-3.5 sm:py-1.5"
                >
                  <Gem className="size-3.5" aria-hidden /> {viewer.subscription.remainingCredits}
                  <span className="hidden sm:inline">credits</span>
                </Link>
              )}
              <AccountMenu name={viewer.name ?? viewer.email ?? "Account"} isStaff={viewer.isStaff} />
            </>
          ) : (
            <>
              <Button asChild variant="ghost" size="sm" className="h-11 px-2.5 sm:h-9 sm:px-4">
                <Link href="/login">Sign in</Link>
              </Button>
              {/* Sign up first, then straight on to choosing a membership. */}
              <Button asChild size="sm" className="h-11 px-3.5 sm:h-9 sm:px-5">
                <Link href={`/register?next=${encodeURIComponent("/plans")}`}>Join now</Link>
              </Button>
            </>
          )}
        </div>
      </div>
      <div className="h-px bg-gradient-to-r from-transparent via-gold/25 to-transparent" aria-hidden />
    </header>
  );
}

function AccountMenu({ name, isStaff }: { name: string; isStaff: boolean }) {
  const { signOut } = useAuthActions();
  const forgetPushDevice = useForgetPushDevice();
  const router = useRouter();
  const inquiryUnread = useInquiryUnread();
  const meetingUnread = useMeetingUnread();
  const unread = inquiryUnread + meetingUnread;
  const showInquiries = useQuery(api.profileInquiries.showMyProfileInquiries, {}) ?? false;
  const installable = useCanInstall();
  const item = "flex cursor-pointer items-center gap-3 rounded-xl px-3 py-2.5 text-sm outline-none transition data-[highlighted]:bg-ivory/8 [&_svg]:size-4 [&_svg]:text-muted data-[highlighted]:[&_svg]:text-gold";
  return (
    <DM.Root>
      <DM.Trigger
        className="relative grid size-11 place-items-center rounded-full bg-gradient-to-br sm:size-10 from-rose to-plum-2 text-sm font-semibold ring-2 ring-gold/30 transition hover:ring-gold/60"
        aria-label="Account menu"
      >
        {initials(name) || <User className="size-4" />}
        <SantaHat />
        {unread > 0 && <span className="absolute -right-0.5 -top-0.5 size-3 rounded-full bg-rose ring-2 ring-midnight" aria-label={`${unread} unread updates`} />}
      </DM.Trigger>
      <DM.Portal>
        <DM.Content
          align="end"
          sideOffset={10}
          className="z-50 w-64 rounded-2xl border border-ivory/10 bg-plum/95 p-1.5 shadow-[0_30px_60px_-20px_rgb(0_0_0/0.9)] backdrop-blur-xl data-[state=open]:animate-fade-in"
        >
          <div className="mb-1 flex items-center gap-3 rounded-xl bg-ivory/[0.04] px-3 py-2.5">
            <span className="relative grid size-8 shrink-0 place-items-center rounded-full bg-gradient-to-br from-rose to-plum-2 text-xs font-semibold">{initials(name) || <User className="size-3.5" />}<SantaHat /></span>
            <span className="truncate text-sm text-ivory/85">{name}</span>
          </div>
          <DM.Item className={item} onSelect={() => router.push("/dashboard")}><User /> My account</DM.Item>
          <DM.Item className={item} onSelect={() => router.push("/dashboard/subscription")}><Gem /> Subscription</DM.Item>
          <DM.Item className={item} onSelect={() => router.push("/dashboard/unlocked-contacts")}><Unlock /> Unlocked contacts</DM.Item>
          <DM.Item className={item} onSelect={() => router.push("/dashboard/meetings")}>
            <CalendarHeart /> Meetings <UnreadBadge count={meetingUnread} className="ml-auto" />
          </DM.Item>
          {showInquiries && (
            <DM.Item className={item} onSelect={() => router.push("/dashboard/inquiries")}>
              <MessageCircleQuestion /> Inquiries <UnreadBadge count={inquiryUnread} className="ml-auto" />
            </DM.Item>
          )}
          <DM.Item className={item} onSelect={() => router.push("/dashboard/favorites")}><Heart /> Favorites</DM.Item>
          <DM.Item className={item} onSelect={() => router.push("/dashboard/settings")}><Settings /> Settings</DM.Item>
          {installable && (
            <DM.Item className={item} onSelect={() => void promptInstall()}><Download /> Install app</DM.Item>
          )}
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
              await forgetPushDevice();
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
