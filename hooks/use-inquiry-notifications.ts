"use client";

import { useQuery } from "convex/react";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useRef } from "react";
import { toast } from "sonner";
import { api } from "@/convex/_generated/api";

const PREF_KEY = "inquiry-browser-notifications";

export function browserNotificationsEnabled() {
  try {
    return typeof Notification !== "undefined" && Notification.permission === "granted" && localStorage.getItem(PREF_KEY) === "on";
  } catch {
    return false;
  }
}

export function setBrowserNotificationsPref(on: boolean) {
  try {
    localStorage.setItem(PREF_KEY, on ? "on" : "off");
  } catch {
    // storage unavailable (private mode): the preference just isn't remembered
  }
}

/** Live count of unread concierge replies for the signed-in member (0 when signed out). */
export function useInquiryUnread(enabled = true) {
  return useQuery(api.profileInquiries.getMyProfileInquiryUnreadCount, enabled ? {} : "skip") ?? 0;
}

/**
 * Announces new concierge replies: an in-app toast when the member is not
 * already looking at the inquiries, and an optional browser notification
 * (only with permission and the user's opt-in) when the tab is hidden.
 * Notifications never include message text.
 */
export function useInquiryNotifications(enabled: boolean) {
  const unread = useQuery(api.profileInquiries.getMyProfileInquiryUnreadCount, enabled ? {} : "skip");
  const prev = useRef<number | undefined>(undefined);
  const pathname = usePathname();
  const router = useRouter();

  useEffect(() => {
    if (unread === undefined) return;
    const before = prev.current;
    prev.current = unread;
    if (before === undefined || unread <= before) return;
    if (document.visibilityState === "hidden" && browserNotificationsEnabled()) {
      const n = new Notification("New concierge reply", { body: "You have a new reply to your profile inquiry.", tag: "profile-inquiry" });
      n.onclick = () => {
        window.focus();
        router.push("/dashboard/inquiries");
        n.close();
      };
    }
    if (!pathname.startsWith("/dashboard/inquiries/")) {
      toast("New concierge reply", {
        description: "Our admin team replied to your profile inquiry.",
        action: { label: "View", onClick: () => router.push("/dashboard/inquiries") },
      });
    }
  }, [unread, pathname, router]);
}

/**
 * Staff side: announces new Super VVIP messages in the admin dashboard with
 * a toast, plus a browser notification when the tab is hidden and the browser
 * already allows notifications. Never includes message text.
 */
export function useAdminInquiryNotifications(enabled: boolean) {
  const unread = useQuery(api.profileInquiries.adminProfileInquiryUnreadCount, enabled ? {} : "skip");
  const prev = useRef<number | undefined>(undefined);
  const pathname = usePathname();
  const router = useRouter();

  useEffect(() => {
    if (unread === undefined) return;
    const before = prev.current;
    prev.current = unread;
    if (before === undefined || unread <= before) return;
    if (document.visibilityState === "hidden" && typeof Notification !== "undefined" && Notification.permission === "granted") {
      const n = new Notification("New Super VVIP message", { body: "A member is waiting for a reply.", tag: "admin-profile-inquiry" });
      n.onclick = () => {
        window.focus();
        router.push("/admin/inquiries");
        n.close();
      };
    }
    if (!pathname.startsWith("/admin/inquiries/")) {
      toast("New Super VVIP message", {
        description: "A member is waiting for a reply.",
        action: { label: "View", onClick: () => router.push("/admin/inquiries") },
      });
    }
  }, [unread, pathname, router]);
}
