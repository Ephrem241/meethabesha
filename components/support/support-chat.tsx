"use client";

import { useMutation, useQuery } from "@/lib/rpc/react";
import { m } from "framer-motion";
import { BookOpen, Check, CheckCheck, CircleHelp, Gem, LifeBuoy, Mail, SendHorizontal, ShieldCheck, UserX } from "lucide-react";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/misc";
import { api } from "@/convex/_generated/api";
import type { SupportTopic } from "@/convex/lib/validators";
import { useViewer } from "@/hooks/use-viewer";
import { errorMessage } from "@/lib/errors";
import { siteConfig } from "@/lib/site";
import { cn, formatDate, formatDateTime } from "@/lib/utils";

export const MAX_SUPPORT_MESSAGE = 2000;
export const SUPPORT_TEAM_NAME = `${siteConfig.name} Support`;

export const TOPICS: { key: SupportTopic; label: string }[] = [
  { key: "account", label: "Account & sign-in" },
  { key: "payment", label: "Payments" },
  { key: "membership", label: "Membership & credits" },
  { key: "profiles", label: "Profiles & contacts" },
  { key: "safety", label: "Safety or a report" },
  { key: "other", label: "Something else" },
];
export const topicLabel = (t: SupportTopic) => TOPICS.find((x) => x.key === t)?.label ?? "Something else";

const HELP_LINKS = [
  { href: "/#faq", label: "Frequently asked questions", icon: CircleHelp },
  { href: "/#how-it-works", label: "How it works", icon: BookOpen },
  { href: "/plans", label: "Plans & pricing", icon: Gem },
  { href: "/safety", label: "Safety & consent", icon: ShieldCheck },
  { href: "/removal-request", label: "Correct or remove a profile", icon: UserX },
];

export function SupportAvatar({ className }: { className?: string }) {
  return (
    <span
      className={cn("grid shrink-0 place-items-center rounded-full bg-gradient-to-br from-gold-soft to-gold text-midnight ring-2 ring-gold/30", className)}
      aria-hidden
    >
      <LifeBuoy className="size-[55%]" />
    </span>
  );
}

/**
 * The customer support chat body: guest help for signed-out visitors, or the
 * signed-in user's live conversation with staff and a composer.
 */
export function SupportChat({ pathname, compact = false, onNavigate }: { pathname: string; compact?: boolean; onNavigate?: () => void }) {
  const { viewer, isLoading } = useViewer();
  if (isLoading) return <ChatSkeleton />;
  if (!viewer) return <GuestHelp pathname={pathname} onNavigate={onNavigate} />;
  return <MemberChat pathname={pathname} compact={compact} />;
}

function SupportEmail() {
  const settings = useQuery(api.settings.publicSettings, {});
  if (!settings?.supportEmail) return null;
  return (
    <p className="mt-6 text-xs text-muted">
      Prefer email?{" "}
      <a href={`mailto:${settings.supportEmail}`} className="inline-flex items-center gap-1.5 text-gold hover:underline">
        <Mail className="size-3.5" aria-hidden /> {settings.supportEmail}
      </a>
    </p>
  );
}

function GuestHelp({ pathname, onNavigate }: { pathname: string; onNavigate?: () => void }) {
  const next = encodeURIComponent(pathname);
  return (
    <div className="flex-1 overflow-y-auto overscroll-contain px-4 py-5 sm:px-5">
      <div className="flex items-start gap-3">
        <SupportAvatar className="size-10" />
        <div className="rounded-[1.25rem] rounded-tl-md bg-ivory/[0.06] px-4 py-3 text-[15px] leading-relaxed ring-1 ring-inset ring-gold/15">
          Selam! 👋 We&apos;re the {siteConfig.name} team. Sign in to chat with us privately about your account, payments or memberships.
        </div>
      </div>
      <div className="mt-4 grid grid-cols-2 gap-2">
        <Button asChild>
          <Link href={`/login?next=${next}`} onClick={onNavigate}>Sign in</Link>
        </Button>
        <Button asChild variant="secondary">
          <Link href={`/register?next=${next}`} onClick={onNavigate}>Create account</Link>
        </Button>
      </div>
      <h3 className="eyebrow mt-7">Quick answers</h3>
      <ul className="mt-2 space-y-1">
        {HELP_LINKS.map(({ href, label, icon: Icon }) => (
          <li key={href}>
            <Link
              href={href}
              onClick={onNavigate}
              className="flex min-h-11 items-center gap-3 rounded-xl px-3 py-2 text-sm text-ivory/85 ring-1 ring-line transition hover:bg-ivory/[0.04] hover:text-ivory hover:ring-gold/30"
            >
              <Icon className="size-4 text-gold" aria-hidden /> {label}
            </Link>
          </li>
        ))}
      </ul>
      <SupportEmail />
    </div>
  );
}

type Conversation = NonNullable<ReturnType<typeof useMyConversation>>;
function useMyConversation() {
  return useQuery(api.support.myConversation, {});
}

function MemberChat({ pathname, compact }: { pathname: string; compact: boolean }) {
  const data = useMyConversation();
  const markRead = useMutation(api.support.markRead);
  const [topic, setTopic] = useState<SupportTopic | null>(null);

  const unreadFromTeam = !!data?.messages.some((msg) => !msg.mine && !msg.isRead);
  const id = data?._id;
  useEffect(() => {
    if (!unreadFromTeam || !id) return;
    const mark = () => {
      if (document.visibilityState === "visible") markRead({ conversationId: id }).catch(() => {});
    };
    mark();
    document.addEventListener("visibilitychange", mark);
    return () => document.removeEventListener("visibilitychange", mark);
  }, [unreadFromTeam, id, markRead]);

  if (data === undefined) return <ChatSkeleton />;
  const active = data && data.status !== "resolved";
  const startingNew = !active;

  return (
    <>
      <div className="flex-1 overflow-y-auto overscroll-contain px-3 py-4 sm:px-5" role="log" aria-live="polite" aria-relevant="additions">
        {data && <Thread data={data} />}
        {data?.status === "resolved" && (
          <p className="my-4 rounded-xl bg-success/10 px-3 py-2 text-center text-xs text-success ring-1 ring-success/25">
            This conversation was resolved{data.resolvedAt ? ` on ${formatDate(data.resolvedAt)}` : ""}. Need anything else? Start a new one below.
          </p>
        )}
        {startingNew && <Welcome topic={topic} onTopic={setTopic} compact={compact} />}
      </div>
      <Composer topic={startingNew ? topic : null} needsTopic={startingNew} pathname={pathname} />
    </>
  );
}

function Welcome({ topic, onTopic, compact }: { topic: SupportTopic | null; onTopic: (t: SupportTopic) => void; compact: boolean }) {
  return (
    <div className="mt-1">
      <div className="flex items-start gap-3">
        <SupportAvatar className="size-9" />
        <div className="rounded-[1.25rem] rounded-tl-md bg-ivory/[0.06] px-4 py-3 text-[15px] leading-relaxed ring-1 ring-inset ring-gold/15">
          Selam! 👋 How can we help? Pick a topic and tell us what&apos;s going on. A real person from our team will reply here.
        </div>
      </div>
      <div className={cn("mt-3 flex flex-wrap gap-2", compact ? "pl-0" : "pl-12")} role="radiogroup" aria-label="Topic">
        {TOPICS.map((t) => (
          <button
            key={t.key}
            type="button"
            role="radio"
            aria-checked={topic === t.key}
            onClick={() => onTopic(t.key)}
            className={cn(
              "min-h-9 rounded-full px-3.5 py-1.5 text-sm ring-1 transition",
              topic === t.key ? "bg-gold/15 text-ivory ring-gold/50" : "text-ivory/75 ring-line hover:text-ivory hover:ring-gold/30",
            )}
          >
            {t.label}
          </button>
        ))}
      </div>
    </div>
  );
}

const timeOf = (ts: number) => new Date(ts).toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" });

function Thread({ data }: { data: Conversation }) {
  const endRef = useRef<HTMLDivElement>(null);
  const last = data.messages.at(-1)?._id;
  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: "smooth", block: "end" });
  }, [last]);

  return (
    <div className="space-y-0.5">
      <p className="mb-3 text-center text-[11px] font-semibold uppercase tracking-[0.16em] text-muted">
        {topicLabel(data.topic)} · {formatDate(data.createdAt)}
      </p>
      {data.messages.map((msg, i) => {
        const next = data.messages[i + 1];
        const groupEnd = !next || next.senderRole !== msg.senderRole;
        const right = msg.mine;
        return (
          <m.div
            key={msg._id}
            initial={{ opacity: 0, y: 8 }}
            animate={{ opacity: 1, y: 0 }}
            className={cn("flex items-end gap-2", right ? "justify-end" : "justify-start", groupEnd ? "mb-3" : "mb-0.5")}
          >
            {!right && (groupEnd ? <SupportAvatar className="mb-5 size-7" /> : <span className="w-7 shrink-0" />)}
            <div className={cn("flex max-w-[82%] flex-col", right ? "items-end" : "items-start")}>
              <p
                className={cn(
                  "whitespace-pre-wrap break-words rounded-[1.25rem] px-4 py-2.5 text-[15px] leading-relaxed",
                  right
                    ? "rounded-br-md bg-gradient-to-br from-rose to-[#7a1f3d] text-ivory ring-1 ring-inset ring-white/10"
                    : "rounded-bl-md bg-ivory/[0.06] text-ivory/95 ring-1 ring-inset ring-gold/15",
                )}
              >
                {msg.content}
              </p>
              {groupEnd && (
                <p className={cn("mt-1 flex items-center gap-1 px-1 text-[11px] text-muted", right && "flex-row-reverse")}>
                  <span>{right ? "You" : SUPPORT_TEAM_NAME}</span>
                  <span aria-hidden>·</span>
                  <time dateTime={new Date(msg.createdAt).toISOString()} title={formatDateTime(msg.createdAt)}>
                    {timeOf(msg.createdAt)}
                  </time>
                  {right && (msg.isRead ? <CheckCheck className="size-3.5 text-gold" aria-label="Read" /> : <Check className="size-3.5" aria-label="Sent" />)}
                </p>
              )}
            </div>
          </m.div>
        );
      })}
      {data.status === "open" && data.messages.at(-1)?.mine && (
        <p className="pt-1 text-center text-xs text-muted">Thanks! Our team will reply here. We&apos;ll also let you know by email or Telegram.</p>
      )}
      <div ref={endRef} />
    </div>
  );
}

function Composer({ topic, needsTopic, pathname }: { topic: SupportTopic | null; needsTopic: boolean; pathname: string }) {
  const send = useMutation(api.support.send);
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const areaRef = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    const el = areaRef.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = `${Math.min(el.scrollHeight, 140)}px`;
  }, [text]);

  const submit = async () => {
    const content = text.trim();
    if (!content || busy) return;
    setBusy(true);
    try {
      await send({ content, topic: needsTopic ? (topic ?? "other") : undefined, startedOn: needsTopic ? pathname : undefined });
      setText("");
      areaRef.current?.focus();
    } catch (err) {
      toast.error(errorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  const remaining = MAX_SUPPORT_MESSAGE - text.length;
  return (
    <div className="border-t border-line bg-midnight/50 px-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] pt-3 backdrop-blur sm:px-4">
      <form
        className="flex items-end gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          void submit();
        }}
      >
        <div className="relative flex-1">
          <label htmlFor="support-composer" className="sr-only">
            Message to support
          </label>
          <textarea
            id="support-composer"
            data-support-input
            ref={areaRef}
            rows={1}
            value={text}
            maxLength={MAX_SUPPORT_MESSAGE}
            onChange={(e) => setText(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing && window.matchMedia("(pointer: fine)").matches) {
                e.preventDefault();
                void submit();
              }
            }}
            placeholder={needsTopic ? "Describe your question…" : "Write a message…"}
            className="block max-h-36 min-h-11 w-full resize-none rounded-[1.25rem] bg-ivory/[0.05] px-4 py-2.5 text-[15px] text-ivory ring-1 ring-inset ring-line placeholder:text-muted focus:outline-none focus:ring-gold/50"
          />
          {remaining < 200 && <span className="absolute bottom-1.5 right-3 text-[10px] text-muted">{remaining}</span>}
        </div>
        <Button type="submit" size="icon" className="shrink-0" loading={busy} disabled={!text.trim()} aria-label="Send message">
          {!busy && <SendHorizontal />}
        </Button>
      </form>
      <p className="mt-2 flex items-center gap-1.5 text-[11px] text-muted">
        <ShieldCheck className="size-3.5 shrink-0 text-success" aria-hidden />
        Private between you and our team. Never share passwords or card details.
      </p>
    </div>
  );
}

function ChatSkeleton() {
  return (
    <div className="flex-1 space-y-4 p-5">
      <Skeleton className="h-14 w-4/5" />
      <Skeleton className="ml-auto h-10 w-1/2" />
      <Skeleton className="h-10 w-3/5" />
    </div>
  );
}
