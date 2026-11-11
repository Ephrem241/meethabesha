"use client";

import { useMutation, useQuery } from "convex/react";
import { m } from "framer-motion";
import { MessageCircleQuestion, RotateCcw, SendHorizontal, ShieldCheck, Sparkles, UserCheck } from "lucide-react";
import Link from "next/link";
import { useEffect, useMemo, useRef, useState } from "react";
import { toast } from "sonner";
import { ProfileCard } from "@/components/profile/profile-card";
import { Button } from "@/components/ui/button";
import { EmptyState, PageHeader, Skeleton } from "@/components/ui/misc";
import { api } from "@/convex/_generated/api";
import { useAiChat } from "@/hooks/use-ai-chat";
import { useViewer } from "@/hooks/use-viewer";
import { cn } from "@/lib/utils";

const SUGGESTIONS = [
  "Who is recently active in Addis Ababa?",
  "Find someone verified in their late 20s who enjoys music and travel.",
  "Help me write a warm, respectful first message.",
];

export function WebAssistant() {
  const { viewer, isLoading: viewerLoading } = useViewer();
  const confirmAdult = useMutation(api.users.confirmAdult);
  const [confirming, setConfirming] = useState(false);

  if (viewerLoading) {
    return (
      <div className="mx-auto max-w-4xl px-4 py-8 sm:px-6 sm:py-10">
        <Skeleton className="mb-6 h-20 w-72" />
        <Skeleton className="h-[28rem] rounded-[1.5rem]" />
      </div>
    );
  }

  if (!viewer) {
    return (
      <div className="mx-auto max-w-2xl px-4 py-16 sm:px-6">
        <EmptyState
          icon={<Sparkles />}
          title="AI Matchmaker"
          description="Sign in to chat privately with our AI matchmaker, explore compatible verified profiles, and get thoughtful introduction ideas."
          action={
            <div className="flex flex-wrap justify-center gap-3">
              <Button asChild size="lg">
                <Link href="/login?next=/assistant">Sign in to chat</Link>
              </Button>
              <Button asChild size="lg" variant="outline">
                <Link href="/register">Create free account</Link>
              </Button>
            </div>
          }
        />
      </div>
    );
  }

  if (!viewer.adultConfirmed) {
    return (
      <div className="mx-auto max-w-xl px-4 py-16 sm:px-6">
        <EmptyState
          icon={<UserCheck />}
          title="Confirm you are 21 or older"
          description="Our platform and AI matchmaker are strictly for adults aged 21 and above."
          action={
            <Button
              size="lg"
              loading={confirming}
              onClick={async () => {
                setConfirming(true);
                try {
                  await confirmAdult({ confirm: true });
                  toast.success("Age confirmed.");
                } catch {
                  toast.error("Could not confirm right now. Please try again.");
                } finally {
                  setConfirming(false);
                }
              }}
            >
              I confirm I am 21+
            </Button>
          }
        />
      </div>
    );
  }

  return <AuthenticatedAssistant />;
}

function AuthenticatedAssistant() {
  const favs = useQuery(api.favorites.myIds, {});
  const favSet = useMemo(() => new Set<string>(favs ?? []), [favs]);
  const endRef = useRef<HTMLDivElement>(null);
  const areaRef = useRef<HTMLTextAreaElement>(null);

  const { history, draft, setDraft, bubbles, originals, busy, submit, resetChat } = useAiChat({
    onReply: () => areaRef.current?.focus(),
    onReset: () => toast.success("Started a fresh conversation."),
  });

  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: "smooth", block: "end" });
  }, [bubbles.length]);

  return (
    <div className="relative">
      <div className="pointer-events-none absolute inset-x-0 top-0 h-72 bg-[radial-gradient(ellipse_60%_100%_at_50%_0%,rgba(200,45,105,0.14),transparent_70%)]" aria-hidden />
      <div className="relative mx-auto max-w-4xl px-4 py-6 sm:px-6 sm:py-10">
        <PageHeader
          eyebrow="Private matchmaker"
          title="AI Matchmaker"
          description="Ask for tailored suggestions across profiles covered by your membership, or get help crafting an introduction."
          actions={
            <div className="flex flex-wrap items-center gap-2">
              <Button asChild variant="outline" size="sm">
                <Link href="/dashboard/inquiries">
                  <MessageCircleQuestion /> Concierge chat
                </Link>
              </Button>
              {bubbles.length > 0 && (
                <Button variant="ghost" size="sm" onClick={() => void resetChat()}>
                  <RotateCcw /> New chat
                </Button>
              )}
            </div>
          }
        />

        <section className="hairline-gold flex min-h-[30rem] flex-col overflow-hidden rounded-[1.5rem] bg-gradient-to-b from-plum-2 via-plum to-midnight-2 ring-1 ring-line">
          <div className="flex-1 space-y-4 overflow-y-auto px-4 py-5 sm:px-6" role="log" aria-live="polite">
            {history === undefined ? (
              <div className="space-y-3">
                <Skeleton className="h-14 w-2/3" />
                <Skeleton className="ml-auto h-12 w-1/2" />
              </div>
            ) : bubbles.length === 0 ? (
              <div className="mx-auto max-w-lg py-6 text-center">
                <span className="mx-auto grid size-12 place-items-center rounded-2xl bg-gold/15 text-gold ring-1 ring-gold/30">
                  <Sparkles className="size-6" />
                </span>
                <h2 className="mt-4 font-display text-2xl">What are you looking for?</h2>
                <p className="mt-2 text-sm leading-relaxed text-muted">
                  Tell me your preferred city, age range, interests, or relationship goals. Suggestions stay strictly within verified profiles your membership opens.
                </p>
                <div className="mt-6 flex flex-col gap-2 text-left">
                  {SUGGESTIONS.map((s) => (
                    <button
                      key={s}
                      type="button"
                      onClick={() => void submit(s)}
                      className="rounded-2xl bg-ivory/[0.04] px-4 py-3 text-sm text-ivory/90 ring-1 ring-line transition hover:border-gold/40 hover:bg-ivory/[0.08]"
                    >
                      {s}
                    </button>
                  ))}
                </div>
              </div>
            ) : (
              bubbles.map((b) => (
                <m.div key={b.key} initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} className={cn("flex flex-col", b.role === "user" ? "items-end" : "items-start")}>
                  <div
                    className={cn(
                      "max-w-[85%] whitespace-pre-wrap break-words rounded-[1.35rem] px-4 py-3 text-[15px] leading-relaxed shadow-card sm:max-w-[75%]",
                      b.role === "user"
                        ? "rounded-br-md bg-gradient-to-br from-rose to-[#7a1f3d] text-ivory ring-1 ring-inset ring-white/10"
                        : "rounded-bl-md bg-ivory/[0.06] text-ivory/95 ring-1 ring-inset ring-gold/15",
                      b.pending && "animate-pulse text-muted",
                    )}
                  >
                    {b.text}
                  </div>
                  {b.profiles.length > 0 && (
                    <div className="mt-3 grid w-full max-w-2xl grid-cols-2 gap-3 sm:grid-cols-3">
                      {b.profiles.map((p) => (
                        <div key={p._id} className="space-y-1.5">
                          <ProfileCard profile={p} originalUrl={originals[p._id]?.[0]} isFavorite={favSet.has(p._id)} />
                          {b.reasons?.[p._id] && <p className="px-1 text-xs leading-snug text-muted">{b.reasons[p._id]}</p>}
                        </div>
                      ))}
                    </div>
                  )}
                </m.div>
              ))
            )}
            <div ref={endRef} />
          </div>

          <form
            className="flex items-end gap-2 border-t border-line bg-midnight/50 px-3 py-3 backdrop-blur sm:px-5"
            onSubmit={(e) => {
              e.preventDefault();
              void submit(draft);
            }}
          >
            <textarea
              ref={areaRef}
              value={draft}
              onChange={(e) => setDraft(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing && window.matchMedia("(pointer: fine)").matches) {
                  e.preventDefault();
                  void submit(draft);
                }
              }}
              rows={1}
              maxLength={1000}
              placeholder="Describe who you'd like to meet…"
              aria-label="Message AI Matchmaker"
              className="block max-h-36 min-h-11 flex-1 resize-none rounded-[1.25rem] bg-ivory/[0.05] px-4 py-2.5 text-[15px] text-ivory ring-1 ring-inset ring-line placeholder:text-muted focus:outline-none focus:ring-gold/50"
            />
            <Button type="submit" size="icon" className="shrink-0" loading={busy} disabled={!draft.trim()} aria-label="Send message">
              {!busy && <SendHorizontal />}
            </Button>
          </form>
        </section>

        <p className="mt-3 flex items-center gap-2 text-xs text-muted">
          <ShieldCheck className="size-4 shrink-0 text-success" aria-hidden />
          Suggestions only include verified profiles your membership tier covers. Need human help about a specific profile?{" "}
          <Link href="/dashboard/inquiries" className="text-gold hover:underline">
            Message admin concierge
          </Link>
          .
        </p>
      </div>
    </div>
  );
}
