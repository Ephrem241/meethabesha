"use client";

import { useQuery } from "@/lib/rpc/react";
import { CalendarHeart, Crown } from "lucide-react";
import Link from "next/link";
import { Button } from "@/components/ui/button";
import { api } from "@/convex/_generated/api";
import { MeetingStatusPill } from "./meeting-status";

/**
 * "Request a meeting" on a profile page. Eligibility comes from the server:
 * visitors and profiles without meeting requests see nothing, members whose
 * plan doesn't qualify see a short note, and an existing request links to its page.
 */
export function RequestMeetingButton({ profileId }: { profileId: string }) {
  const status = useQuery(api.meetings.eligibility, { profileId });
  if (!status?.signedIn) return null;

  if (status.activeRequestId && status.activeStatus) {
    return (
      <Button asChild variant="outline" size="lg" className="h-auto min-h-12 w-full flex-wrap py-2">
        <Link href={`/dashboard/meetings/${status.activeRequestId}`}>
          <CalendarHeart /> Your meeting request <MeetingStatusPill status={status.activeStatus} />
        </Link>
      </Button>
    );
  }
  if (status.reason === "NO_SUBSCRIPTION" || status.reason === "TIER_REQUIRED") {
    return (
      <p className="flex items-start gap-2 rounded-2xl bg-gold/[0.06] px-4 py-3 text-xs leading-relaxed text-muted ring-1 ring-gold/15">
        <Crown className="mt-0.5 size-3.5 shrink-0 text-gold" aria-hidden />
        <span>
          Members whose plan includes this profile can request a meeting.{" "}
          <Link href="/plans" className="text-ivory underline-offset-2 hover:underline">
            View plans
          </Link>
        </span>
      </p>
    );
  }
  if (!status.eligible) return null;
  return (
    <Button asChild variant="outline" size="lg" className="w-full">
      <Link href={`/profiles/${profileId}/meeting`}>
        <CalendarHeart /> Request a meeting
      </Link>
    </Button>
  );
}
