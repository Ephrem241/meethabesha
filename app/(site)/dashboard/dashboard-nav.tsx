"use client";

import { useQuery } from "@/lib/rpc/react";
import { CalendarHeart, Gem, Heart, LifeBuoy, MessageCircleQuestion, Settings, Unlock, User } from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { UnreadBadge } from "@/components/inquiries/inquiry-status";
import { TierBadge } from "@/components/profile/tier-badge";
import { SantaHat } from "@/components/site/christmas";
import { api } from "@/convex/_generated/api";
import { useInquiryUnread } from "@/hooks/use-inquiry-notifications";
import { useMeetingUnread } from "@/hooks/use-meeting-notifications";
import { useViewer } from "@/hooks/use-viewer";
import { cn, initials } from "@/lib/utils";

const LINKS = [
  { href: "/dashboard", label: "Overview", icon: User },
  { href: "/dashboard/subscription", label: "Subscription", icon: Gem },
  { href: "/dashboard/unlocked-contacts", label: "Unlocked contacts", icon: Unlock },
  { href: "/dashboard/meetings", label: "Meetings", icon: CalendarHeart, meetings: true },
  { href: "/dashboard/inquiries", label: "Inquiries", icon: MessageCircleQuestion, inquiries: true },
  { href: "/dashboard/favorites", label: "Favorites", icon: Heart },
  { href: "/dashboard/settings", label: "Settings", icon: Settings },
  { href: "/dashboard/support", label: "Help & support", icon: LifeBuoy, support: true },
];

export function DashboardNav() {
  const pathname = usePathname();
  const { viewer } = useViewer();
  const name = viewer?.name ?? viewer?.email ?? "";
  const showInquiries = useQuery(api.profileInquiries.showMyProfileInquiries, viewer ? {} : "skip") ?? false;
  const unread = useInquiryUnread(!!viewer);
  const meetingUnread = useMeetingUnread(!!viewer);
  const supportUnread = useQuery(api.support.myUnreadCount, viewer ? {} : "skip") ?? 0;
  return (
    <div className="lg:sticky lg:top-28 lg:self-start">
      {/* Member card (desktop sidebar only). */}
      {viewer && (
        <div className="surface relative mb-4 hidden overflow-hidden p-5 lg:block">
          <div className="pointer-events-none absolute -right-10 -top-10 size-32 rounded-full bg-rose/20 blur-2xl" aria-hidden />
          <span className="relative grid size-12 place-items-center rounded-full bg-gradient-to-br from-rose to-plum-2 text-base font-semibold ring-2 ring-gold/40">
            {initials(name) || <User className="size-5" />}
            <SantaHat />
          </span>
          <p className="relative mt-3 truncate font-display text-lg">{viewer.name ?? "Member"}</p>
          {viewer.email && <p className="relative truncate text-xs text-muted">{viewer.email}</p>}
          <div className="relative mt-3">
            {viewer.subscription ? (
              <TierBadge tier={viewer.subscription.tier} size="md" />
            ) : (
              <span className="rounded-full bg-ivory/[0.05] px-2.5 py-1 text-xs text-muted ring-1 ring-line">No active membership</span>
            )}
          </div>
        </div>
      )}
      <nav
        aria-label="Account"
        className="no-scrollbar -mx-4 flex gap-2 overflow-x-auto px-4 lg:surface lg:mx-0 lg:flex-col lg:gap-0.5 lg:p-2"
      >
        {LINKS.filter((l) => !l.inquiries || showInquiries).map(({ href, label, icon: Icon, inquiries, meetings, support }) => {
          const active = pathname === href || ((!!inquiries || !!meetings) && pathname.startsWith(`${href}/`));
          return (
            <Link
              key={href}
              href={href}
              aria-current={active ? "page" : undefined}
              className={cn(
                "relative flex min-h-11 shrink-0 items-center gap-2.5 rounded-full px-4 text-sm ring-1 transition lg:min-h-0 lg:rounded-xl lg:px-3.5 lg:py-2.5 lg:ring-0",
                active
                  ? "bg-gold/10 text-ivory ring-gold/40 lg:bg-ivory/[0.07]"
                  : "text-muted ring-line hover:text-ivory lg:hover:bg-ivory/[0.04]",
              )}
            >
              {active && <span className="absolute inset-y-2 left-0 hidden w-0.5 rounded-full bg-gradient-to-b from-gold-soft to-gold lg:block" aria-hidden />}
              <Icon className={cn("size-4", active && "text-gold")} /> {label}
              {inquiries && <UnreadBadge count={unread} className="lg:ml-auto" />}
              {meetings && <UnreadBadge count={meetingUnread} className="lg:ml-auto" />}
              {support && <UnreadBadge count={supportUnread} className="lg:ml-auto" />}
            </Link>
          );
        })}
      </nav>
    </div>
  );
}
