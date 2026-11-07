"use client";

import { useQuery } from "convex/react";
import { motion } from "framer-motion";
import { ChevronRight, Crown, MessageCircleQuestion } from "lucide-react";
import Link from "next/link";
import { InquiryStatusPill, UnreadBadge } from "@/components/inquiries/inquiry-status";
import { CONCIERGE_NAME } from "@/components/inquiries/inquiry-conversation";
import { ProfilePhoto } from "@/components/profile/profile-photo";
import { Button } from "@/components/ui/button";
import { EmptyState, PageHeader, Skeleton } from "@/components/ui/misc";
import { api } from "@/convex/_generated/api";
import { cn, formatDate } from "@/lib/utils";

function when(ts: number) {
  const d = new Date(ts);
  return d.toDateString() === new Date().toDateString() ? d.toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" }) : formatDate(ts);
}

export default function InquiriesPage() {
  const data = useQuery(api.profileInquiries.getMyProfileInquiries, {});
  return (
    <>
      <PageHeader
        eyebrow="Super VVIP concierge"
        title="My Profile Inquiries"
        description="Private conversations with our admin team about profiles you are interested in."
        actions={
          data?.eligible ? (
            <Button asChild variant="outline" size="sm">
              <Link href="/profiles">Browse profiles</Link>
            </Button>
          ) : undefined
        }
      />
      {data === undefined ? (
        <div className="space-y-3">{[0, 1, 2].map((i) => <Skeleton key={i} className="h-24" />)}</div>
      ) : data.items.length === 0 ? (
        <EmptyState
          icon={<MessageCircleQuestion />}
          title={data.eligible ? "No inquiries yet" : "A Super VVIP privilege"}
          description={
            data.eligible
              ? "Open any profile and tap “Ask Admin About This Profile” to start a private conversation with our concierge."
              : "Super VVIP members can privately ask our admin team about any profile they can view."
          }
          action={
            <Button asChild variant={data.eligible ? "primary" : "gold"}>
              <Link href={data.eligible ? "/profiles" : "/plans"}>{data.eligible ? "Discover profiles" : "Explore Super VVIP"}</Link>
            </Button>
          }
        />
      ) : (
        <>
          {!data.eligible && (
            <p className="mb-4 flex items-center gap-2 rounded-2xl bg-gold/[0.06] px-4 py-3 text-sm text-muted ring-1 ring-gold/15">
              <Crown className="size-4 shrink-0 text-gold" aria-hidden />
              Your history stays available. Sending new messages needs an active Super VVIP membership.{" "}
              <Link href="/plans" className="text-gold hover:underline">
                Renew
              </Link>
            </p>
          )}
          <ul className="space-y-3">
            {data.items.map((c, i) => (
              <motion.li key={c._id} initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: Math.min(i, 8) * 0.03 }}>
                <Link
                  href={`/dashboard/inquiries/${c._id}`}
                  className={cn(
                    "surface group flex items-center gap-3 p-3.5 transition hover:border-gold/30 sm:gap-4 sm:p-4",
                    c.unread > 0 && "border-rose/40 bg-rose/[0.04]",
                  )}
                >
                  <ProfilePhoto
                    src={c.profile.thumbnailUrl}
                    name={c.profile.displayName}
                    sizes="56px"
                    className="size-14 shrink-0 rounded-2xl ring-1 ring-gold/20"
                    monogramClassName="text-xl"
                  />
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2">
                      <p className={cn("truncate font-display text-lg leading-tight", c.unread > 0 && "text-ivory")}>{c.profile.displayName}</p>
                      <span className="shrink-0 font-mono text-[11px] tracking-wide text-muted">{c.profile.ref}</span>
                    </div>
                    <p className={cn("mt-0.5 truncate text-sm", c.unread > 0 ? "text-ivory/90" : "text-muted")}>
                      {c.lastMessage ? (
                        <>
                          <span className="text-muted">{c.lastSenderRole === "admin" ? `${CONCIERGE_NAME}: ` : "You: "}</span>
                          {c.lastMessage}
                        </>
                      ) : (
                        "No messages yet"
                      )}
                    </p>
                    <div className="mt-1.5 flex items-center gap-2">
                      <InquiryStatusPill status={c.status} />
                      <span className="text-[11px] text-muted">{when(c.lastMessageAt)}</span>
                    </div>
                  </div>
                  <UnreadBadge count={c.unread} />
                  <ChevronRight className="size-4 shrink-0 text-muted transition group-hover:translate-x-0.5 group-hover:text-gold" aria-hidden />
                </Link>
              </motion.li>
            ))}
          </ul>
        </>
      )}
    </>
  );
}
