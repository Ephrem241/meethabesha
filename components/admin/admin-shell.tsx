"use client";

import * as D from "@radix-ui/react-dialog";
import { useQuery } from "@/lib/rpc/react";
import { BarChart3, CalendarHeart, CreditCard, Flag, Gem, House, LayoutDashboard, LifeBuoy, Menu, MessageCircleQuestion, Percent, ScrollText, Send, Settings, Ticket, Type, Unlock, UserRound, Users, X } from "lucide-react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { LogoMark } from "@/components/site/logo";
import { Skeleton } from "@/components/ui/misc";
import { api } from "@/convex/_generated/api";
import { useAdminInquiryNotifications } from "@/hooks/use-inquiry-notifications";
import { useViewer } from "@/hooks/use-viewer";
import { siteConfig } from "@/lib/site";
import { cn, humanize } from "@/lib/utils";

type Perm = string;
const NAV: { href: string; label: string; icon: typeof Users; perm: Perm }[] = [
  { href: "/admin", label: "Overview", icon: LayoutDashboard, perm: "dashboard.read" },
  { href: "/admin/profiles", label: "Profiles", icon: UserRound, perm: "profiles.read" },
  { href: "/admin/home", label: "Home page", icon: House, perm: "profiles.read" },
  { href: "/admin/texts", label: "Site texts", icon: Type, perm: "content.manage" },
  { href: "/admin/reports", label: "Moderation", icon: Flag, perm: "reports.manage" },
  { href: "/admin/support", label: "Customer support", icon: LifeBuoy, perm: "support.manage" },
  { href: "/admin/inquiries", label: "Profile inquiries", icon: MessageCircleQuestion, perm: "inquiries.manage" },
  { href: "/admin/meetings", label: "Meetings", icon: CalendarHeart, perm: "meetings.read" },
  { href: "/admin/customers", label: "Customers", icon: Users, perm: "customers.read" },
  { href: "/admin/subscriptions", label: "Subscriptions", icon: Ticket, perm: "subscriptions.read" },
  { href: "/admin/payments", label: "Payments", icon: CreditCard, perm: "payments.read" },
  { href: "/admin/credits", label: "Credits", icon: BarChart3, perm: "subscriptions.read" },
  { href: "/admin/unlocks", label: "Unlocks", icon: Unlock, perm: "unlocks.read" },
  { href: "/admin/telegram", label: "Telegram", icon: Send, perm: "telegram.read" },
  { href: "/admin/plans", label: "Plans", icon: Gem, perm: "dashboard.read" },
  { href: "/admin/discounts", label: "Discounts", icon: Percent, perm: "discounts.manage" },
  { href: "/admin/audit-logs", label: "Audit logs", icon: ScrollText, perm: "audit.read" },
  { href: "/admin/settings", label: "Settings", icon: Settings, perm: "settings.manage" },
];

function NavList({ perms, onNavigate }: { perms: string[]; onNavigate?: () => void }) {
  const pathname = usePathname();
  // Payment proofs waiting for a decision, shown as a badge on "Payments".
  const toReview = useQuery(api.payments.reviewCount, perms.includes("payments.review") ? {} : "skip");
  // Super VVIP inquiries with unread member messages.
  const unreadInquiries = useQuery(api.profileInquiries.adminProfileInquiryUnreadCount, perms.includes("inquiries.manage") ? {} : "skip");
  // Support chats with unread user messages.
  const unreadSupport = useQuery(api.support.adminUnreadCount, perms.includes("support.manage") ? {} : "skip");
  // Meeting requests whose owner couldn't be notified automatically.
  const meetingAssist = useQuery(api.meetingAdmin.counts, perms.includes("meetings.read") ? {} : "skip")?.needsAssist;
  return (
    <ul className="space-y-0.5">
      {NAV.filter((n) => perms.includes(n.perm)).map(({ href, label, icon: Icon }) => {
        const active = href === "/admin" ? pathname === "/admin" : pathname.startsWith(href);
        return (
          <li key={href}>
            <Link
              href={href}
              onClick={onNavigate}
              aria-current={active ? "page" : undefined}
              className={cn(
                "relative flex min-h-11 items-center gap-3 rounded-xl px-3 py-2 text-sm transition lg:min-h-0 lg:py-2.5",
                active ? "bg-ivory/[0.07] text-ivory ring-1 ring-gold/25" : "text-ivory/65 hover:bg-ivory/[0.04] hover:text-ivory",
              )}
            >
              {active && <span className="absolute inset-y-2 left-0 w-0.5 rounded-full bg-gradient-to-b from-gold-soft to-gold" aria-hidden />}
              <Icon className={cn("size-4", active ? "text-gold" : "text-muted")} /> {label}
              {href === "/admin/inquiries" && !!unreadInquiries && (
                <span className="ml-auto rounded-full bg-rose px-2 py-0.5 text-[11px] font-semibold text-ivory" aria-label={`${unreadInquiries} inquiries with unread messages`}>{unreadInquiries}</span>
              )}
              {href === "/admin/support" && !!unreadSupport && (
                <span className="ml-auto rounded-full bg-rose px-2 py-0.5 text-[11px] font-semibold text-ivory" aria-label={`${unreadSupport} support chats with unread messages`}>{unreadSupport}</span>
              )}
              {href === "/admin/meetings" && !!meetingAssist && (
                <span className="ml-auto rounded-full bg-gold px-2 py-0.5 text-[11px] font-semibold text-midnight" aria-label={`${meetingAssist} meeting requests need help reaching the owner`}>{meetingAssist}</span>
              )}
              {href === "/admin/payments" && !!toReview && (
                <span className="ml-auto rounded-full bg-rose px-2 py-0.5 text-[11px] font-semibold text-ivory" aria-label={`${toReview} payments awaiting review`}>{toReview}</span>
              )}
            </Link>
          </li>
        );
      })}
    </ul>
  );
}

/** Staff-only shell. The backend enforces every permission independently. */
export function AdminShell({ children }: { children: React.ReactNode }) {
  const { viewer, isLoading, isAuthenticated } = useViewer();
  const router = useRouter();
  const [open, setOpen] = useState(false);
  useAdminInquiryNotifications(!!viewer?.isStaff && viewer.status === "active" && viewer.permissions.includes("inquiries.manage"));
  useEffect(() => {
    if (!isLoading && !isAuthenticated) router.replace("/login?next=/admin");
  }, [isLoading, isAuthenticated, router]);

  if (isLoading || !viewer) {
    return <div className="mx-auto max-w-5xl space-y-4 p-8"><Skeleton className="h-10 w-1/3" /><Skeleton className="h-64" /></div>;
  }
  if (!viewer.isStaff || viewer.status !== "active") {
    return (
      <div className="grid min-h-dvh place-items-center px-4 text-center">
        <div>
          <h1 className="font-display text-3xl">Staff access only</h1>
          <p className="mt-3 text-muted">Your account doesn&apos;t have access to the admin dashboard.</p>
          <Link href="/" className="mt-6 inline-block text-gold hover:underline">Back to {siteConfig.name}</Link>
        </div>
      </div>
    );
  }

  const header = (
    <div className="flex items-center gap-2.5 px-2">
      <LogoMark className="size-7" />
      <div className="leading-tight">
        <div className="font-display text-base">{siteConfig.name}</div>
        <div className="text-[11px] uppercase tracking-widest text-gold">Admin</div>
      </div>
    </div>
  );
  const footer = (
    <div className="rounded-2xl bg-ivory/[0.03] p-3.5 text-xs ring-1 ring-gold/15">
      <div className="truncate font-medium">{viewer.email}</div>
      <div className="text-muted">{humanize(viewer.role)}</div>
      <Link href="/" className="mt-2 inline-block text-gold hover:underline">View site →</Link>
    </div>
  );

  return (
    <div className="min-h-dvh lg:grid lg:grid-cols-[248px_1fr]">
      <aside className="sticky top-0 hidden h-dvh flex-col gap-6 border-r border-line bg-gradient-to-b from-midnight-2 to-midnight p-4 lg:flex">
        {header}
        <nav className="flex-1 overflow-y-auto" aria-label="Admin"><NavList perms={viewer.permissions} /></nav>
        {footer}
      </aside>
      {/* Phones: clears the status bar / notch in the installed app (viewport-fit=cover). */}
      <div className="glass sticky top-0 z-30 flex min-h-14 items-center justify-between border-b border-line pl-[max(1rem,env(safe-area-inset-left))] pr-[max(0.5rem,env(safe-area-inset-right))] pt-[env(safe-area-inset-top)] lg:hidden">
        {header}
        <D.Root open={open} onOpenChange={setOpen}>
          <D.Trigger className="grid size-11 place-items-center rounded-full hover:bg-ivory/8" aria-label="Open menu"><Menu className="size-5" /></D.Trigger>
          <D.Portal>
            <D.Overlay className="fixed inset-0 z-40 bg-black/70 backdrop-blur-sm data-[state=open]:animate-fade-in" />
            <D.Content className="fixed inset-y-0 left-0 z-50 flex w-72 max-w-[85vw] flex-col gap-5 border-r border-line bg-midnight-2 px-4 pb-[max(1rem,env(safe-area-inset-bottom))] pl-[max(1rem,env(safe-area-inset-left))] pt-[max(1rem,env(safe-area-inset-top))] shadow-2xl data-[state=open]:animate-drawer-in">
              <D.Title className="sr-only">Admin navigation</D.Title>
              <D.Description className="sr-only">Navigate admin sections</D.Description>
              <div className="flex items-center justify-between">{header}<D.Close className="grid size-11 place-items-center rounded-full hover:bg-ivory/8" aria-label="Close menu"><X className="size-5" /></D.Close></div>
              <nav className="flex-1 overflow-y-auto" aria-label="Admin"><NavList perms={viewer.permissions} onNavigate={() => setOpen(false)} /></nav>
              {footer}
            </D.Content>
          </D.Portal>
        </D.Root>
      </div>
      <main className="min-w-0 overflow-x-clip px-4 pb-[max(1.5rem,env(safe-area-inset-bottom))] pt-5 sm:px-6 sm:py-6 lg:px-10 lg:py-10">{children}</main>
    </div>
  );
}
