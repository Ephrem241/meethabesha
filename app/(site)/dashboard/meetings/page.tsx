"use client";

import { useQuery } from "@/lib/rpc/react";
import { CalendarHeart, ChevronRight } from "lucide-react";
import Link from "next/link";
import { MeetingStatusPill } from "@/components/meetings/meeting-status";
import { ProfilePhoto } from "@/components/profile/profile-photo";
import { Button } from "@/components/ui/button";
import { EmptyState, PageHeader, Skeleton } from "@/components/ui/misc";
import { api } from "@/convex/_generated/api";
import { formatMeetingTime } from "@/convex/lib/meetings/time";
import { cn } from "@/lib/utils";

export default function MeetingsPage() {
  const items = useQuery(api.meetings.mine, {});
  return (
    <div>
      <PageHeader
        eyebrow="Meetings"
        title="Your meeting requests"
        description="Requests are private and free. A meeting is only confirmed once both of you have agreed on a time."
      />
      {items === undefined ? (
        <div className="space-y-3" aria-busy="true" aria-label="Loading meetings">
          {[0, 1, 2].map((i) => (
            <Skeleton key={i} className="h-24 w-full rounded-[var(--radius-card)]" />
          ))}
        </div>
      ) : !items || items.length === 0 ? (
        <EmptyState
          icon={<CalendarHeart />}
          title="No meeting requests yet"
          description="Open a profile your membership includes and choose “Request a meeting” to suggest a time."
          action={
            <Button asChild>
              <Link href="/profiles">Discover profiles</Link>
            </Button>
          }
        />
      ) : (
        <ul className="space-y-3">
          {items.map((m) => {
            const at = m.confirmedStartAt ?? m.proposedStartAt ?? m.requestedStartAt;
            return (
              <li key={m._id}>
                <Link
                  href={`/dashboard/meetings/${m._id}`}
                  className={cn("surface group flex items-center gap-3 p-3 transition hover:border-gold/30 sm:gap-4 sm:p-4", m.unread && "border-rose/40 bg-rose/[0.04]")}
                >
                  <div className="relative size-14 shrink-0 overflow-hidden rounded-2xl ring-1 ring-line">
                    <ProfilePhoto src={m.profile.thumbnailUrl} name={m.profile.displayName} sizes="56px" className="size-full object-cover" />
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2">
                      <p className="truncate font-medium">{m.profile.displayName}</p>
                      {m.unread && (
                        <span className="size-2 shrink-0 rounded-full bg-rose" aria-hidden>
                          <span className="sr-only">New update</span>
                        </span>
                      )}
                    </div>
                    <p className="mt-0.5 truncate text-xs text-muted">{formatMeetingTime(at, m.timezone)}</p>
                    <MeetingStatusPill status={m.status} className="mt-1.5" />
                  </div>
                  <ChevronRight className="size-4 shrink-0 text-muted transition group-hover:translate-x-0.5 group-hover:text-ivory" aria-hidden />
                </Link>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
