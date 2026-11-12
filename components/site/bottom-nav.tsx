"use client";

import { Compass, Gem, Heart, Home, User } from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useState } from "react";
import { useInquiryUnread } from "@/hooks/use-inquiry-notifications";
import { useMeetingUnread } from "@/hooks/use-meeting-notifications";
import { useViewer } from "@/hooks/use-viewer";
import { cn } from "@/lib/utils";

const ITEMS = [
  { href: "/", label: "Home", icon: Home, auth: false, match: (p: string) => p === "/" },
  { href: "/profiles", label: "Discover", icon: Compass, auth: false, match: (p: string) => p.startsWith("/profiles") },
  { href: "/dashboard/favorites", label: "Saved", icon: Heart, auth: true, match: (p: string) => p.startsWith("/dashboard/favorites") },
  { href: "/plans", label: "Plans", icon: Gem, auth: false, match: (p: string) => p.startsWith("/plans") || p.startsWith("/checkout") },
  {
    href: "/dashboard",
    label: "Account",
    icon: User,
    auth: true,
    match: (p: string) => p === "/dashboard" || (p.startsWith("/dashboard/") && !p.startsWith("/dashboard/favorites")),
  },
];

/** Routes that use the whole screen (their own composer sits at the bottom). */
const FULL_SCREEN = [/^\/dashboard\/inquiries\/[^/]+$/];

/** True while a text field has focus on a touch device, i.e. the on-screen keyboard is likely open. */
function useKeyboardOpen() {
  const [open, setOpen] = useState(false);
  useEffect(() => {
    if (!window.matchMedia("(pointer: coarse)").matches) return;
    const editable = (el: EventTarget | null) =>
      el instanceof HTMLElement && (el.isContentEditable || el.tagName === "TEXTAREA" || (el.tagName === "INPUT" && !["checkbox", "radio", "button", "submit", "range"].includes((el as HTMLInputElement).type)));
    const onIn = (e: FocusEvent) => setOpen(editable(e.target));
    const onOut = () => setTimeout(() => setOpen(editable(document.activeElement)), 50);
    document.addEventListener("focusin", onIn);
    document.addEventListener("focusout", onOut);
    return () => {
      document.removeEventListener("focusin", onIn);
      document.removeEventListener("focusout", onOut);
    };
  }, []);
  return open;
}

/**
 * Android-style bottom navigation for phones: a floating bar above the
 * gesture area, hidden while typing and on full-screen chat. Its height is
 * the --nav-h CSS variable that page content pads by (see globals.css).
 */
export function BottomNav() {
  const pathname = usePathname();
  const { viewer, isLoading } = useViewer();
  const unread = useInquiryUnread(!!viewer) + useMeetingUnread(!!viewer);
  const keyboard = useKeyboardOpen();
  const hidden = keyboard || FULL_SCREEN.some((re) => re.test(pathname));

  useEffect(() => {
    const html = document.documentElement;
    if (hidden) html.dataset.nav = "hidden";
    else delete html.dataset.nav;
    return () => {
      delete html.dataset.nav;
    };
  }, [hidden]);

  return (
    <>
      {/* Content fades out under the bar instead of showing through the gesture area. */}
      <div
        aria-hidden
        className={cn(
          "pointer-events-none fixed inset-x-0 bottom-0 z-30 h-[calc(var(--nav-h)+env(safe-area-inset-bottom))] bg-gradient-to-t from-midnight via-midnight/80 to-transparent transition-opacity md:hidden",
          hidden && "opacity-0",
        )}
      />
      <nav
        aria-label="Primary"
        className={cn(
          "fixed inset-x-3 bottom-[max(0.75rem,env(safe-area-inset-bottom))] z-40 transition-transform duration-200 md:hidden",
          hidden && "pointer-events-none translate-y-[calc(100%+2rem)]",
        )}
        aria-hidden={hidden || undefined}
      >
        <ul className="glass mx-auto grid max-w-md grid-cols-5 rounded-[1.4rem] p-1 shadow-[0_20px_50px_-15px_rgb(0_0_0/0.9)] ring-1 ring-ivory/10">
          {ITEMS.map(({ href, label, icon: Icon, match, auth }) => {
            const active = match(pathname);
            const signedOut = auth && !isLoading && !viewer;
            const target = signedOut ? `/login?next=${encodeURIComponent(href)}` : href;
            const dot = href === "/dashboard" && unread > 0;
            return (
              <li key={href}>
                <Link
                  href={target}
                  tabIndex={hidden ? -1 : undefined}
                  aria-current={active ? "page" : undefined}
                  className={cn(
                    "relative flex min-h-[3.4rem] flex-col items-center justify-center gap-0.5 rounded-2xl text-[11px] font-medium tracking-wide transition-colors",
                    active ? "bg-ivory/[0.07] text-ivory" : "text-muted active:bg-ivory/5",
                  )}
                >
                  <span className="relative">
                    <Icon className={cn("size-[22px] transition", active && "text-gold")} strokeWidth={active ? 2.2 : 1.7} aria-hidden />
                    {dot && <span className="absolute -right-1 -top-0.5 size-2.5 rounded-full bg-rose ring-2 ring-midnight" aria-hidden />}
                  </span>
                  {label}
                  {dot && <span className="sr-only">, {unread} unread updates</span>}
                  <span
                    aria-hidden
                    className={cn(
                      "absolute top-0 h-0.5 rounded-full bg-gradient-to-r from-gold-soft to-gold transition-all duration-300",
                      active ? "w-6 opacity-100" : "w-0 opacity-0",
                    )}
                  />
                </Link>
              </li>
            );
          })}
        </ul>
      </nav>
    </>
  );
}
