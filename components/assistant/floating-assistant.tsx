"use client";

import * as D from "@radix-ui/react-dialog";
import { RotateCcw, ShieldCheck, Sparkles, X } from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { FULL_SCREEN } from "@/components/site/bottom-nav";
import { Button } from "@/components/ui/button";
import { useAiChat } from "@/hooks/use-ai-chat";
import { useKeyboardOpen } from "@/hooks/use-keyboard-open";
import { PHONE_QUERY, useMediaQuery } from "@/hooks/use-media-query";
import { cn } from "@/lib/utils";
import { AssistantConversation, AssistantGate, useAssistantAccess, type AiChat } from "./web-assistant";

/** Pages without the floating button: the full assistant itself, sign-in and checkout flows, full-screen chats. */
const HIDDEN = [/^\/assistant(\/|$)/, /^\/login(\/|$)/, /^\/register(\/|$)/, /^\/forgot-password(\/|$)/, /^\/checkout(\/|$)/, ...FULL_SCREEN];
/** Phones only: profile pages, where the unlock bar sits in the same corner. */
const PHONE_HIDDEN = [/^\/profiles\/[^/]+$/];

/**
 * The AI Assistant as a floating button on every website page. It opens a chat
 * window over the page (full-screen on phones). The conversation is the same
 * one as on /assistant. Nothing is loaded until the window is first opened.
 */
export function FloatingAssistant() {
  const pathname = usePathname();
  const isPhone = useMediaQuery(PHONE_QUERY);
  const keyboard = useKeyboardOpen();
  const [open, setOpen] = useState(false);
  const [opened, setOpened] = useState(false);

  const routeHidden = HIDDEN.some((re) => re.test(pathname));
  const buttonHidden = routeHidden || (isPhone && (keyboard || PHONE_HIDDEN.some((re) => re.test(pathname))));

  // Leaving for a page without the button closes the window.
  useEffect(() => {
    if (routeHidden) setOpen(false);
  }, [routeHidden]);

  // On phones the window covers the page, so following a link (e.g. a suggested profile) closes it.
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
          aria-label={open ? "Close AI Assistant" : "Open AI Assistant"}
          aria-expanded={open}
          aria-haspopup="dialog"
          className={cn(
            "fixed right-4 z-40 flex size-14 items-center justify-center gap-2 rounded-full bg-gradient-to-b from-rose-hover to-rose text-sm font-medium text-ivory shadow-glow ring-1 ring-inset ring-white/15 transition hover:brightness-110 active:scale-[0.97]",
            "bottom-[calc(var(--nav-h)+env(safe-area-inset-bottom)+1rem)] md:bottom-6 md:right-6 md:h-12 md:w-auto md:px-5",
          )}
        >
          {open ? <X className="size-5" aria-hidden /> : <Sparkles className="size-5 text-gold-soft" aria-hidden />}
          <span className="hidden md:inline">{open ? "Close" : "AI Assistant"}</span>
        </button>
      )}
      {opened && <AssistantWindow open={open} onOpenChange={toggle} isPhone={isPhone} pathname={pathname} />}
    </>
  );
}

type WindowProps = { open: boolean; onOpenChange: (open: boolean) => void; isPhone: boolean; pathname: string };

function AssistantWindow(props: WindowProps) {
  const access = useAssistantAccess();
  if (access === "ready") return <ChatWindow {...props} />;
  return (
    <WindowFrame {...props}>
      <div className="min-h-0 flex-1 overflow-y-auto">
        <AssistantGate access={access} nextPath={props.pathname} compact />
      </div>
    </WindowFrame>
  );
}

/** Holds the chat state, so closing and reopening the window keeps the draft and any reply on its way. */
function ChatWindow(props: WindowProps) {
  const chat = useAiChat({ onReset: () => toast.success("Started a fresh conversation.") });
  return (
    <WindowFrame {...props} chat={chat}>
      <AssistantConversation chat={chat} compact />
    </WindowFrame>
  );
}

function WindowFrame({ open, onOpenChange, isPhone, chat, children }: WindowProps & { chat?: AiChat; children: React.ReactNode }) {
  return (
    // Desktop: a non-modal panel that stays open while people use the page. Phones: full-screen.
    <D.Root open={open} onOpenChange={onOpenChange} modal={isPhone}>
      <D.Portal>
        <D.Content
          onInteractOutside={(e) => {
            if (!isPhone) e.preventDefault();
          }}
          onOpenAutoFocus={(e) => {
            // Desktop: straight into the composer. Phones: don't pop the keyboard up uninvited.
            if (isPhone) return;
            const input = (e.currentTarget as HTMLElement | null)?.querySelector<HTMLTextAreaElement>("[data-assistant-input]");
            if (input) {
              e.preventDefault();
              input.focus();
            }
          }}
          className={cn(
            "fixed z-50 flex flex-col overflow-hidden bg-gradient-to-b from-plum-2 via-plum to-midnight-2 focus:outline-none data-[state=open]:animate-fade-in",
            "inset-0 pt-[env(safe-area-inset-top)]",
            "md:inset-auto md:bottom-24 md:right-6 md:h-[min(40rem,calc(100dvh-8rem))] md:w-[min(25rem,calc(100vw-3rem))] md:rounded-[1.5rem] md:pt-0 md:shadow-[0_40px_80px_-30px_rgb(0_0_0/0.9)] md:ring-1 md:ring-line",
          )}
        >
          <div className="pointer-events-none absolute inset-x-0 top-0 h-px bg-gradient-to-r from-transparent via-gold/50 to-transparent" aria-hidden />
          <header className="flex items-center gap-3 border-b border-line px-4 py-3">
            <span className="grid size-9 shrink-0 place-items-center rounded-xl bg-gold/15 text-gold ring-1 ring-gold/30">
              <Sparkles className="size-4" aria-hidden />
            </span>
            <div className="min-w-0 flex-1">
              <D.Title className="font-display text-lg leading-tight">AI Assistant</D.Title>
              <D.Description className="truncate text-xs text-muted">Private suggestions from verified profiles</D.Description>
            </div>
            {chat && chat.bubbles.length > 0 && (
              <Button variant="ghost" size="sm" className="px-3" onClick={() => void chat.resetChat()}>
                <RotateCcw /> New chat
              </Button>
            )}
            <D.Close className="grid size-10 shrink-0 place-items-center rounded-full text-muted hover:bg-ivory/8 hover:text-ivory" aria-label="Close AI Assistant">
              <X className="size-5" />
            </D.Close>
          </header>
          {children}
          {chat && (
            <p className="flex items-center gap-1.5 border-t border-line bg-midnight/60 px-4 py-2 text-[11px] text-muted max-md:hidden">
              <ShieldCheck className="size-3.5 shrink-0 text-success" aria-hidden />
              Only verified profiles your membership covers.
              <Link href="/dashboard/inquiries" className="ml-auto shrink-0 text-gold hover:underline">
                Concierge
              </Link>
            </p>
          )}
        </D.Content>
      </D.Portal>
    </D.Root>
  );
}
