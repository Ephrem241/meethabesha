"use client";

import { useQuery } from "@/lib/rpc/react";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useRef } from "react";
import { toast } from "sonner";
import { api } from "@/convex/_generated/api";
import { browserNotificationsEnabled } from "./use-inquiry-notifications";

/** Live count of meeting updates the member hasn't opened (0 when signed out). */
export function useMeetingUnread(enabled = true) {
  return useQuery(api.meetings.unreadCount, enabled ? {} : "skip") ?? 0;
}

/**
 * Announces meeting updates (accepted, declined, new time suggested, cancelled,
 * expired) with a toast, and a browser notification when the tab is hidden and
 * the member opted in. Never includes names or details.
 */
export function useMeetingNotifications(enabled: boolean) {
  const unread = useQuery(api.meetings.unreadCount, enabled ? {} : "skip");
  const prev = useRef<number | undefined>(undefined);
  const pathname = usePathname();
  const router = useRouter();

  useEffect(() => {
    if (unread === undefined) return;
    const before = prev.current;
    prev.current = unread;
    if (before === undefined || unread <= before) return;
    if (document.visibilityState === "hidden" && browserNotificationsEnabled()) {
      const n = new Notification("Meeting request update", { body: "There's an update on your meeting request.", tag: "meeting-update" });
      n.onclick = () => {
        window.focus();
        router.push("/dashboard/meetings");
        n.close();
      };
    }
    if (!pathname.startsWith("/dashboard/meetings")) {
      toast("Meeting request update", {
        description: "There's an update on your meeting request.",
        action: { label: "View", onClick: () => router.push("/dashboard/meetings") },
      });
    }
  }, [unread, pathname, router]);
}
