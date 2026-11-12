"use client";

import { Globe } from "lucide-react";
import { useEffect, useState } from "react";
import { formatClock, formatMeetingDate, formatMeetingTime, tzOffsetMs, zoneLabel } from "@/convex/lib/meetings/time";
import { cn } from "@/lib/utils";

/** The viewer's own IANA zone (after mount; null during server rendering). */
export function useLocalTimeZone() {
  const [tz, setTz] = useState<string | null>(null);
  useEffect(() => {
    try {
      setTz(Intl.DateTimeFormat().resolvedOptions().timeZone ?? null);
    } catch {
      setTz(null);
    }
  }, []);
  return tz;
}

function sameOffset(at: number, a: string, b: string) {
  try {
    return tzOffsetMs(at, a) === tzOffsetMs(at, b);
  } catch {
    return true;
  }
}

/**
 * A meeting time in the profile's zone, labelled, plus the viewer's local time
 * when their zone differs (e.g. members abroad).
 */
export function MeetingTime({ at, end, timeZone, className, size = "md" }: { at: number; end?: number | null; timeZone: string; className?: string; size?: "sm" | "md" }) {
  const local = useLocalTimeZone();
  const showLocal = local && !sameOffset(at, local, timeZone);
  return (
    <div className={className}>
      <p className={cn("font-medium text-ivory", size === "md" ? "text-base" : "text-sm")}>
        {formatMeetingDate(at, timeZone)}
        <span className="text-ivory/80"> · {formatClock(at, timeZone)}{end ? `–${formatClock(end, timeZone)}` : ""}</span>
      </p>
      <p className="mt-0.5 flex items-center gap-1 text-xs text-muted">
        <Globe className="size-3" aria-hidden /> {zoneLabel(at, timeZone)}
      </p>
      {showLocal && <p className="mt-0.5 text-xs text-muted">Your time: {formatMeetingTime(at, local!)}</p>}
    </div>
  );
}
