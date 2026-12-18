"use client";

import { useMutation, useQuery } from "@/lib/rpc/react";
import type { FunctionReturnType } from "convex/server";
import { ArrowLeft, Check, CheckCheck, ExternalLink, LifeBuoy, SendHorizontal } from "lucide-react";
import Link from "next/link";
import { useParams } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { InquiryStatusPill, type InquiryStatusValue } from "@/components/inquiries/inquiry-status";
import { TierBadge } from "@/components/profile/tier-badge";
import { MAX_SUPPORT_MESSAGE, SupportAvatar, topicLabel } from "@/components/support/support-chat";
import { Button } from "@/components/ui/button";
import { Field, Select } from "@/components/ui/input";
import { Card, EmptyState, Skeleton } from "@/components/ui/misc";
import { StatusBadge } from "@/components/ui/status-badge";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { errorMessage } from "@/lib/errors";
import { cn, formatDate, formatDateTime } from "@/lib/utils";

type View = NonNullable<FunctionReturnType<typeof api.support.adminGet>>;

export default function AdminSupportConversationPage() {
  const { id } = useParams<{ id: string }>();
  const data = useQuery(api.support.adminGet, { conversationId: id });
  if (data === undefined) return <Skeleton className="h-[70dvh]" />;
  if (data === null) {
    return (
      <EmptyState
        icon={<LifeBuoy />}
        title="Conversation not found"
        action={
          <Button asChild>
            <Link href="/admin/support">Back to support</Link>
          </Button>
        }
      />
    );
  }
  return (
    <div className="grid gap-5 lg:grid-cols-[1fr_320px]">
      <Conversation data={data} />
      <SidePanel data={data} />
    </div>
  );
}

function Conversation({ data }: { data: View }) {
  const markRead = useMutation(api.support.markRead);
  const endRef = useRef<HTMLDivElement>(null);
  const last = data.messages.at(-1)?._id;
  const unreadFromUser = data.messages.some((m) => !m.mine && !m.isRead);

  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: "smooth", block: "end" });
  }, [last]);
  useEffect(() => {
    if (!unreadFromUser) return;
    const mark = () => {
      if (document.visibilityState === "visible") markRead({ conversationId: data._id }).catch(() => {});
    };
    mark();
    document.addEventListener("visibilitychange", mark);
    return () => document.removeEventListener("visibilitychange", mark);
  }, [unreadFromUser, data._id, markRead]);

  const who = data.member?.name ?? data.member?.email ?? "Closed account";
  return (
    <section className="hairline-gold relative flex h-[calc(100dvh-9rem)] flex-col overflow-hidden rounded-[1.5rem] bg-gradient-to-b from-plum-2 via-plum to-midnight-2 ring-1 ring-line lg:h-[calc(100dvh-6rem)]">
      <header className="flex items-center gap-3 border-b border-line bg-midnight/30 px-3 py-3 sm:px-5">
        <Link href="/admin/support" className="grid size-9 shrink-0 place-items-center rounded-full text-muted hover:bg-ivory/8 hover:text-ivory" aria-label="Back to support">
          <ArrowLeft className="size-4" />
        </Link>
        <div className="min-w-0 flex-1">
          <p className="truncate font-display text-lg leading-tight">{who}</p>
          <p className="truncate text-xs text-muted">{topicLabel(data.topic)} · started {formatDateTime(data.createdAt)}</p>
        </div>
        <InquiryStatusPill status={data.status} className="hidden sm:inline-flex" />
      </header>
      <div className="flex-1 space-y-0.5 overflow-y-auto overscroll-contain px-3 py-5 sm:px-6" role="log" aria-live="polite">
        {data.messages.map((m, i) => {
          const next = data.messages[i + 1];
          const groupEnd = !next || next.senderRole !== m.senderRole;
          const right = m.senderRole === "member";
          return (
            <div key={m._id} className={cn("flex items-end gap-2", right ? "justify-end" : "justify-start", groupEnd ? "mb-3" : "mb-0.5")}>
              {!right && (groupEnd ? <SupportAvatar className="mb-5 size-7" /> : <span className="w-7 shrink-0" />)}
              <div className={cn("flex max-w-[82%] flex-col sm:max-w-[70%]", right ? "items-end" : "items-start")}>
                <p
                  className={cn(
                    "whitespace-pre-wrap break-words rounded-[1.25rem] px-4 py-2.5 text-[15px] leading-relaxed",
                    right
                      ? "rounded-br-md bg-gradient-to-br from-rose to-[#7a1f3d] text-ivory ring-1 ring-inset ring-white/10"
                      : "rounded-bl-md bg-ivory/[0.06] text-ivory/95 ring-1 ring-inset ring-gold/15",
                  )}
                >
                  {m.content}
                </p>
                {groupEnd && (
                  <p className={cn("mt-1 flex items-center gap-1 px-1 text-[11px] text-muted", right && "flex-row-reverse")}>
                    <span>{right ? "User" : (m.senderName ?? "Staff")}</span>
                    <span aria-hidden>·</span>
                    <time title={formatDateTime(m.createdAt)}>{new Date(m.createdAt).toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" })}</time>
                    {!right && (m.isRead ? <CheckCheck className="size-3.5 text-gold" aria-label="Read" /> : <Check className="size-3.5" aria-label="Sent" />)}
                  </p>
                )}
              </div>
            </div>
          );
        })}
        <div ref={endRef} />
      </div>
      <Reply conversationId={data._id} />
    </section>
  );
}

function Reply({ conversationId }: { conversationId: Id<"supportConversations"> }) {
  const reply = useMutation(api.support.adminReply);
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const submit = async () => {
    const content = text.trim();
    if (!content || busy) return;
    setBusy(true);
    try {
      await reply({ conversationId, content });
      setText("");
    } catch (err) {
      toast.error(errorMessage(err));
    } finally {
      setBusy(false);
    }
  };
  return (
    <form
      className="flex items-end gap-2 border-t border-line bg-midnight/50 px-3 py-3 sm:px-5"
      onSubmit={(e) => {
        e.preventDefault();
        void submit();
      }}
    >
      <label htmlFor="support-reply" className="sr-only">Reply</label>
      <textarea
        id="support-reply"
        rows={2}
        value={text}
        maxLength={MAX_SUPPORT_MESSAGE}
        onChange={(e) => setText(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing && window.matchMedia("(pointer: fine)").matches) {
            e.preventDefault();
            void submit();
          }
        }}
        placeholder="Reply to the user… (Enter to send, Shift+Enter for a new line)"
        className="block max-h-40 min-h-11 flex-1 resize-y rounded-[1.25rem] bg-ivory/[0.05] px-4 py-2.5 text-[15px] text-ivory ring-1 ring-inset ring-line placeholder:text-muted focus:outline-none focus:ring-gold/50"
      />
      <Button type="submit" size="icon" className="shrink-0" loading={busy} disabled={!text.trim()} aria-label="Send reply">
        {!busy && <SendHorizontal />}
      </Button>
    </form>
  );
}

function Row({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="flex items-start justify-between gap-3 py-2 text-sm">
      <dt className="text-muted">{label}</dt>
      <dd className="min-w-0 text-right text-ivory/90">{children}</dd>
    </div>
  );
}

function SidePanel({ data }: { data: View }) {
  const assignees = useQuery(api.support.adminAssignees, {});
  const setStatus = useMutation(api.support.adminSetStatus);
  const assign = useMutation(api.support.adminAssign);
  const [busy, setBusy] = useState<string | null>(null);
  const m = data.member;

  const run = async (key: string, fn: () => Promise<unknown>, ok: string) => {
    setBusy(key);
    try {
      await fn();
      toast.success(ok);
    } catch (err) {
      toast.error(errorMessage(err));
    } finally {
      setBusy(null);
    }
  };
  const status = (s: InquiryStatusValue, ok: string) => run(s, () => setStatus({ conversationId: data._id, status: s }), ok);

  return (
    <aside className="space-y-4 lg:sticky lg:top-6 lg:self-start">
      <Card className="p-5">
        <div className="flex items-center justify-between">
          <h2 className="font-display text-lg">Conversation</h2>
          <InquiryStatusPill status={data.status} />
        </div>
        <dl className="mt-3 divide-y divide-line">
          <Row label="Topic">{topicLabel(data.topic)}</Row>
          {data.startedOn && <Row label="Started on"><span className="break-all font-mono text-xs">{data.startedOn}</span></Row>}
          <Row label="Created">{formatDateTime(data.createdAt)}</Row>
          <Row label="Last activity">{formatDateTime(data.lastMessageAt)}</Row>
          {data.resolvedAt && <Row label="Resolved">{formatDateTime(data.resolvedAt)}</Row>}
        </dl>
        <div className="mt-4 flex flex-wrap gap-2">
          {data.status !== "resolved" ? (
            <>
              <Button size="sm" variant="secondary" loading={busy === "resolved"} onClick={() => status("resolved", "Conversation resolved")}>Resolve</Button>
              {data.status === "open" && <Button size="sm" variant="ghost" loading={busy === "pending"} onClick={() => status("pending", "Marked pending")}>Mark pending</Button>}
              {data.status === "pending" && <Button size="sm" variant="ghost" loading={busy === "open"} onClick={() => status("open", "Marked open")}>Mark open</Button>}
            </>
          ) : (
            <Button size="sm" variant="outline" loading={busy === "open"} onClick={() => status("open", "Conversation reopened")}>Reopen</Button>
          )}
        </div>
        <Field label="Assigned to" htmlFor="support-assignee" className="mt-4">
          <Select
            id="support-assignee"
            value={data.assignee?._id ?? ""}
            disabled={!assignees || busy === "assign"}
            onChange={(e) => run("assign", () => assign({ conversationId: data._id, adminId: (e.target.value || null) as Id<"users"> | null }), e.target.value ? "Assigned" : "Unassigned")}
          >
            <option value="">Unassigned</option>
            {assignees?.map((a) => <option key={a._id} value={a._id}>{a.name}</option>)}
          </Select>
        </Field>
      </Card>

      <Card className="p-5">
        <h2 className="font-display text-lg">User</h2>
        {m ? (
          <>
            <dl className="mt-3 divide-y divide-line">
              <Row label="Name">{m.name ?? "—"}</Row>
              <Row label="Email"><span className="break-all">{m.email ?? "—"}</span></Row>
              <Row label="Joined">{formatDate(m.joinedAt)}</Row>
              <Row label="Membership">{m.subscription?.tier ? <TierBadge tier={m.subscription.tier} /> : "None"}</Row>
              {m.subscription && <Row label="Subscription"><StatusBadge status={m.subscription.status} /></Row>}
              {m.subscription && <Row label={m.subscription.status === "active" ? "Expires" : "Ended"}>{formatDate(m.subscription.currentPeriodEnd)}</Row>}
              {m.accountStatus !== "active" && <Row label="Account"><StatusBadge status={m.accountStatus} /></Row>}
            </dl>
            <Button asChild size="sm" variant="ghost" className="mt-3 px-0">
              <Link href={`/admin/customers/${m._id}`}>Customer record <ExternalLink /></Link>
            </Button>
          </>
        ) : (
          <p className="mt-2 text-sm text-muted">This account no longer exists.</p>
        )}
        <p className="mt-3 text-xs leading-relaxed text-muted">Never ask for passwords. Profile contact details still follow the unlock rules.</p>
      </Card>
    </aside>
  );
}
