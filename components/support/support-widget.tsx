"use client";

import * as D from "@radix-ui/react-dialog";
import { useQuery } from "@/lib/rpc/react";
import { Expand, LifeBuoy, X } from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { FULL_SCREEN } from "@/components/site/bottom-nav";
import { api } from "@/convex/_generated/api";
import { useKeyboardOpen } from "@/hooks/use-keyboard-open";
import { PHONE_QUERY, useMediaQuery } from "@/hooks/use-media-query";
import { useViewer } from "@/hooks/use-viewer";
import { cn } from "@/lib/utils";
import { SUPPORT_TEAM_NAME, SupportAvatar, SupportChat } from "./support-chat";

/** Pages without the floating button: sign-in flows, the full support page and full-screen chats. */
const HIDDEN = [/^\/login(\/|$)/, /^\/register(\/|$)/, /^\/forgot-password(\/|$)/, /^\/reset-password(\/|$)/, /^\/dashboard\/support(\/|$)/, ...FULL_SCREEN];
/** Phones only: profile pages, where the unlock bar sits in the same corner. */
const PHONE_HIDDEN = [/^\/profiles\/[^/]+$/];

/**
 * Floating customer support on every site page: a "Help" button that opens a
 * chat window over the page (full-screen on phones). Signed-in users talk to
 * staff; visitors get quick links and a prompt to sign in.
 */
export function SupportWidget() {
  const pathname = usePathname();
  const isPhone = useMediaQuery(PHONE_QUERY);
  const keyboard = useKeyboardOpen();
  const { viewer } = useViewer();
  const unread = useQuery(api.support.myUnreadCount, viewer ? {} : "skip") ?? 0;
  const [open, setOpen] = useState(false);
  const [opened, setOpened] = useState(false);

  const routeHidden = HIDDEN.some((re) => re.test(pathname));
  const buttonHidden = routeHidden || (isPhone && !open && (keyboard || PHONE_HIDDEN.some((re) => re.test(pathname))));

  useEffect(() => {
    if (routeHidden) setOpen(false);
  }, [routeHidden]);

  // On phones the window covers the page, so following a link closes it.
  const lastPath = useRef(pathname);
  useEffect(() => {
    if (lastPath.current === pathname) return;
    lastPath.current = pathname;
    if (isPhone) setOpen(false);
  }, [pathname, isPhone]);

  const toggle = (next: boolean) => {
    if (next) setOpened(true);
    setOpen(next);
  };

  return (
    <>
      {!buttonHidden && (
        <button
          type="button"
          onClick={() => toggle(!open)}
          aria-label={open ? "Close customer support" : unread ? `Customer support, ${unread} unread replies` : "Open customer support"}
          aria-expanded={open}
          aria-haspopup="dialog"
          className={cn(
            "fixed right-4 z-40 flex size-14 items-center justify-center gap-2 rounded-full bg-gradient-to-b from-rose-hover to-rose text-sm font-medium text-ivory shadow-glow ring-1 ring-inset ring-white/15 transition hover:brightness-110 active:scale-[0.97]",
            "bottom-[calc(var(--nav-h)+env(safe-area-inset-bottom)+1rem)] md:bottom-6 md:right-6 md:h-12 md:w-auto md:px-5",
            open && "max-md:hidden",
          )}
        >
          {open ? <X className="size-5" aria-hidden /> : <LifeBuoy className="size-5 text-gold-soft" aria-hidden />}
          <span className="hidden md:inline">{open ? "Close" : "Help"}</span>
          {!open && unread > 0 && (
            <span className="absolute -right-1 -top-1 grid min-w-5 place-items-center rounded-full bg-gold px-1.5 text-[11px] font-semibold leading-5 text-midnight ring-2 ring-midnight" aria-hidden>
              {unread > 9 ? "9+" : unread}
            </span>
          )}
        </button>
      )}
      {opened && (
        <D.Root open={open} onOpenChange={toggle} modal={isPhone}>
          <D.Portal>
            <D.Content
              onInteractOutside={(e) => {
                // Desktop: a non-modal panel that stays open while people use the page.
                if (!isPhone) e.preventDefault();
              }}
              onOpenAutoFocus={(e) => {
                // Desktop: straight into the composer. Phones: don't pop the keyboard up uninvited.
                if (isPhone) return;
                const input = (e.currentTarget as HTMLElement | null)?.querySelector<HTMLTextAreaElement>("[data-support-input]");
                if (input) {
                  e.preventDefault();
                  input.focus();
                }
              }}
              className={cn(
                "fixed z-50 flex flex-col overflow-hidden bg-gradient-to-b from-plum-2 via-plum to-midnight-2 focus:outline-none data-[state=open]:animate-fade-in",
                "inset-0 pt-[env(safe-area-inset-top)]",
                "md:inset-auto md:bottom-24 md:right-6 md:h-[min(38rem,calc(100dvh-8rem))] md:w-[min(24rem,calc(100vw-3rem))] md:rounded-[1.5rem] md:pt-0 md:shadow-[0_40px_80px_-30px_rgb(0_0_0/0.9)] md:ring-1 md:ring-line",
              )}
            >
              <div className="pointer-events-none absolute inset-x-0 top-0 h-px bg-gradient-to-r from-transparent via-gold/50 to-transparent" aria-hidden />
              <header className="flex items-center gap-3 border-b border-line px-4 py-3">
                <SupportAvatar className="size-9" />
                <div className="min-w-0 flex-1">
                  <D.Title className="font-display text-lg leading-tight">{SUPPORT_TEAM_NAME}</D.Title>
                  <D.Description className="truncate text-xs text-muted">Questions about your account, payments or membership</D.Description>
                </div>
                {viewer && (
                  <Link
                    href="/dashboard/support"
                    onClick={() => setOpen(false)}
                    className="grid size-10 shrink-0 place-items-center rounded-full text-muted hover:bg-ivory/8 hover:text-ivory max-md:hidden"
                    aria-label="Open support in full page"
                    title="Open full page"
                  >
                    <Expand className="size-4" />
                  </Link>
                )}
                <D.Close className="grid size-10 shrink-0 place-items-center rounded-full text-muted hover:bg-ivory/8 hover:text-ivory" aria-label="Close customer support">
                  <X className="size-5" />
                </D.Close>
              </header>
              <SupportChat pathname={pathname} compact onNavigate={() => setOpen(false)} />
            </D.Content>
          </D.Portal>
        </D.Root>
      )}
    </>
  );
}
