"use client";

import { useMutation, useQuery } from "@/lib/rpc/react";
import type { FunctionReturnType } from "convex/server";
import { AnimatePresence, m } from "framer-motion";
import { ArrowLeft, Check, CheckCheck, Crown, ImagePlus, Info, Lock, SendHorizontal, X } from "lucide-react";
import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { ProfilePhoto } from "@/components/profile/profile-photo";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent } from "@/components/ui/dialog";
import { Field, Textarea } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/misc";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { useImageBucket } from "@/hooks/use-image-bucket";
import { errorMessage, parseError } from "@/lib/errors";
import { siteConfig } from "@/lib/site";
import { uploadBlob } from "@/lib/upload";
import { cn, formatDate, formatDateTime } from "@/lib/utils";
import { InquiryStatusPill, statusHint } from "./inquiry-status";

export type InquiryView = NonNullable<FunctionReturnType<typeof api.profileInquiries.getProfileInquiryMessages>>;
type Message = InquiryView["messages"][number];
type Perspective = "member" | "admin";

export const MAX_MESSAGE_LENGTH = 2000;
export const ATTACHMENT_TYPES = ["image/jpeg", "image/png", "image/webp"];
export const MAX_ATTACHMENT_BYTES = 5 * 1024 * 1024;

/** Client-side check matching server attachment rules; returns an error message or null. */
export function validateAttachmentFile(file: File): string | null {
  if (!ATTACHMENT_TYPES.includes(file.type)) return "Attach a JPEG, PNG or WebP image.";
  if (file.size > MAX_ATTACHMENT_BYTES) return "Images can be at most 5 MB.";
  return null;
}

export const CONCIERGE_NAME = `${siteConfig.name} Admin`;

/** Live conversation data for a page (Convex de-duplicates identical subscriptions). */
export function useInquiry(conversationId: string) {
  const bucket = useImageBucket();
  return useQuery(api.profileInquiries.getProfileInquiryMessages, { conversationId, bucket });
}

/**
 * The concierge chat: header, live message thread and composer. Used by the
 * member dashboard and the admin inbox; the server decides which side the
 * viewer is on and whether they may send.
 */
export function InquiryConversation({
  data,
  perspective,
  backHref,
  className,
}: {
  data: InquiryView;
  perspective: Perspective;
  backHref: string;
  className?: string;
}) {
  const markRead = useMutation(api.profileInquiries.markProfileInquiryAsRead);
  const [showDetails, setShowDetails] = useState(false);

  // Mark the other side's messages read while the conversation is on screen.
  const unreadFromOther = data.messages.some((m) => !m.mine && !m.isRead);
  useEffect(() => {
    if (!unreadFromOther) return;
    const mark = () => {
      if (document.visibilityState === "visible") markRead({ conversationId: data._id }).catch(() => {});
    };
    mark();
    document.addEventListener("visibilitychange", mark);
    return () => document.removeEventListener("visibilitychange", mark);
  }, [unreadFromOther, data._id, markRead]);

  return (
    <section
      className={cn(
        "hairline-gold relative flex min-h-[28rem] flex-col overflow-hidden rounded-[1.5rem] bg-gradient-to-b from-plum-2 via-plum to-midnight-2 ring-1 ring-line",
        className,
      )}
      aria-label={`Inquiry about ${data.profile.displayName}`}
    >
      <InquiryHeader data={data} perspective={perspective} backHref={backHref} showDetails={showDetails} onToggleDetails={() => setShowDetails((s) => !s)} />
      <AnimatePresence initial={false}>
        {showDetails && (
          <m.div
            initial={{ height: 0, opacity: 0 }}
            animate={{ height: "auto", opacity: 1 }}
            exit={{ height: 0, opacity: 0 }}
            className="overflow-hidden border-b border-line bg-midnight/40"
          >
            <dl className="grid grid-cols-2 gap-x-4 gap-y-3 px-4 py-4 text-sm sm:grid-cols-4 sm:px-6">
              <Detail label="Profile reference" value={data.profile.ref} />
              <Detail label="Status" value={statusHint(data.status, perspective)} />
              <Detail label="Started" value={formatDate(data.createdAt)} />
              <Detail label="Last activity" value={formatDateTime(data.lastMessageAt)} />
            </dl>
          </m.div>
        )}
      </AnimatePresence>
      <MessageThread messages={data.messages} perspective={perspective} />
      {data.canSend ? (
        <Composer conversationId={data._id} perspective={perspective} />
      ) : (
        <ReadOnlyNotice resolved={data.status === "resolved"} profileId={data.profile._id} profileAvailable={data.profile.available} />
      )}
    </section>
  );
}

function Detail({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <dt className="text-[11px] font-semibold uppercase tracking-[0.14em] text-muted">{label}</dt>
      <dd className="mt-0.5 text-ivory/90">{value}</dd>
    </div>
  );
}

function ConciergeAvatar({ className }: { className?: string }) {
  return (
    <span
      className={cn(
        "grid shrink-0 place-items-center rounded-full bg-gradient-to-br from-gold-soft to-gold font-display text-[11px] font-semibold text-midnight ring-2 ring-gold/30",
        className,
      )}
      aria-hidden
    >
      <Crown className="size-[55%]" />
    </span>
  );
}

function InquiryHeader({
  data,
  perspective,
  backHref,
  showDetails,
  onToggleDetails,
}: {
  data: InquiryView;
  perspective: Perspective;
  backHref: string;
  showDetails: boolean;
  onToggleDetails: () => void;
}) {
  const profileHref = perspective === "admin" ? `/admin/profiles/${data.profile._id}` : `/profiles/${data.profile._id}`;
  return (
    <header className="relative flex items-center gap-3 border-b border-line bg-midnight/30 px-3 py-3 backdrop-blur sm:px-5">
      <Link href={backHref} className="grid size-9 shrink-0 place-items-center rounded-full text-muted hover:bg-ivory/8 hover:text-ivory" aria-label="Back to inquiries">
        <ArrowLeft className="size-4" />
      </Link>
      <div className="relative shrink-0">
        <ProfilePhoto
          src={data.profile.thumbnailUrl}
          name={data.profile.displayName}
          sizes="48px"
          className="size-11 rounded-full ring-2 ring-gold/30 sm:size-12"
          monogramClassName="text-lg"
        />
        <ConciergeAvatar className="absolute -bottom-1 -right-1 size-5 ring-plum" />
      </div>
      <div className="min-w-0 flex-1">
        <p className="flex items-center gap-1.5 truncate font-display text-[17px] leading-tight sm:text-lg">
          {CONCIERGE_NAME}
          <span className="hidden rounded-full bg-gold/10 px-2 py-px font-sans text-[10px] font-semibold uppercase tracking-[0.14em] text-gold ring-1 ring-gold/25 sm:inline">
            Concierge
          </span>
        </p>
        <p className="truncate text-xs text-muted">
          Inquiry about:{" "}
          {data.profile.available || perspective === "admin" ? (
            <Link href={profileHref} className="text-ivory/90 underline-offset-2 hover:text-gold hover:underline">
              {data.profile.displayName}
            </Link>
          ) : (
            <span className="text-ivory/70">{data.profile.displayName}</span>
          )}{" "}
          · <span className="font-mono text-[11px] tracking-wide">{data.profile.ref}</span>
        </p>
      </div>
      <InquiryStatusPill status={data.status} className="hidden sm:inline-flex" />
      <button
        type="button"
        onClick={onToggleDetails}
        aria-expanded={showDetails}
        aria-label="Conversation details"
        className={cn("grid size-9 shrink-0 place-items-center rounded-full text-muted hover:bg-ivory/8 hover:text-ivory", showDetails && "bg-ivory/8 text-gold")}
      >
        <Info className="size-4" />
      </button>
    </header>
  );
}

function dayLabel(ts: number) {
  const d = new Date(ts);
  const today = new Date();
  const yesterday = new Date();
  yesterday.setDate(today.getDate() - 1);
  if (d.toDateString() === today.toDateString()) return "Today";
  if (d.toDateString() === yesterday.toDateString()) return "Yesterday";
  return formatDate(ts);
}

const timeOf = (ts: number) => new Date(ts).toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" });

function MessageThread({ messages, perspective }: { messages: Message[]; perspective: Perspective }) {
  const endRef = useRef<HTMLDivElement>(null);
  const last = messages.at(-1)?._id;
  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: "smooth", block: "end" });
  }, [last]);

  if (messages.length === 0) {
    return (
      <div className="flex flex-1 flex-col items-center justify-center px-6 py-12 text-center">
        <ConciergeAvatar className="size-12" />
        <p className="mt-4 font-display text-xl">{perspective === "member" ? "Your private concierge" : "No messages yet"}</p>
        <p className="mt-1.5 max-w-xs text-sm text-muted">
          {perspective === "member"
            ? "Ask anything about this profile. Only you and our admin team can see this conversation."
            : "The member opened this inquiry without a message."}
        </p>
      </div>
    );
  }

  let prevDay = "";
  return (
    <div className="flex-1 space-y-1 overflow-y-auto overscroll-contain px-3 py-5 sm:px-6" role="log" aria-live="polite" aria-relevant="additions">
      {messages.map((m, i) => {
        const day = dayLabel(m.createdAt);
        const showDay = day !== prevDay;
        prevDay = day;
        const next = messages[i + 1];
        const groupEnd = !next || next.senderRole !== m.senderRole || dayLabel(next.createdAt) !== day;
        return (
          <div key={m._id}>
            {showDay && (
              <div className="my-4 flex items-center gap-3 text-[11px] font-semibold uppercase tracking-[0.16em] text-muted">
                <span className="h-px flex-1 bg-gradient-to-r from-transparent to-line" />
                {day}
                <span className="h-px flex-1 bg-gradient-to-l from-transparent to-line" />
              </div>
            )}
            <Bubble msg={m} perspective={perspective} groupEnd={groupEnd} />
          </div>
        );
      })}
      <div ref={endRef} />
    </div>
  );
}

function Bubble({ msg, perspective, groupEnd }: { msg: Message; perspective: Perspective; groupEnd: boolean }) {
  const fromMember = msg.senderRole === "member";
  // Member on the right, admin on the left, from both perspectives.
  const right = fromMember;
  const author = fromMember ? (perspective === "member" ? "You" : "Member") : (msg.senderName ?? CONCIERGE_NAME);
  return (
    <m.div
      initial={{ opacity: 0, y: 8, scale: 0.98 }}
      animate={{ opacity: 1, y: 0, scale: 1 }}
      transition={{ type: "spring", stiffness: 380, damping: 30 }}
      className={cn("flex items-end gap-2", right ? "justify-end" : "justify-start", groupEnd ? "mb-3" : "mb-0.5")}
    >
      {!right && (groupEnd ? <ConciergeAvatar className="mb-5 size-7" /> : <span className="w-7 shrink-0" />)}
      <div className={cn("flex max-w-[82%] flex-col sm:max-w-[70%]", right ? "items-end" : "items-start")}>
        <div
          className={cn(
            "overflow-hidden rounded-[1.35rem] text-[15px] leading-relaxed shadow-card",
            right
              ? "rounded-br-md bg-gradient-to-br from-rose to-[#7a1f3d] text-ivory ring-1 ring-inset ring-white/10"
              : "rounded-bl-md bg-ivory/[0.06] text-ivory/95 ring-1 ring-inset ring-gold/15",
          )}
        >
          {msg.imageUrl && <Attachment url={msg.imageUrl} />}
          {msg.content && <p className="whitespace-pre-wrap break-words px-4 py-2.5">{msg.content}</p>}
        </div>
        {groupEnd && (
          <p className={cn("mt-1 flex items-center gap-1 px-1 text-[11px] text-muted", right && "flex-row-reverse")}>
            <span>{author}</span>
            <span aria-hidden>·</span>
            <time dateTime={new Date(msg.createdAt).toISOString()} title={formatDateTime(msg.createdAt)}>
              {timeOf(msg.createdAt)}
            </time>
            {msg.mine &&
              (msg.isRead ? (
                <CheckCheck className="size-3.5 text-gold" aria-label="Read" />
              ) : (
                <Check className="size-3.5" aria-label="Sent" />
              ))}
          </p>
        )}
      </div>
    </m.div>
  );
}

function Attachment({ url }: { url: string }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button type="button" onClick={() => setOpen(true)} className="block" aria-label="View attached image">
        {/* Signed, private, short-lived URL: load directly (never through the public image optimizer). */}
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img
          src={url}
          alt="Attached image"
          referrerPolicy="no-referrer"
          draggable={false}
          onContextMenu={(e) => e.preventDefault()}
          className="protected-media max-h-72 w-full max-w-xs object-cover"
          data-protected
        />
      </button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent title="Attachment" className="sm:max-w-2xl">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={url} alt="Attached image" referrerPolicy="no-referrer" draggable={false} onContextMenu={(e) => e.preventDefault()} className="protected-media max-h-[70dvh] w-full rounded-xl object-contain" data-protected />
        </DialogContent>
      </Dialog>
    </>
  );
}

function ReadOnlyNotice({ resolved, profileId, profileAvailable }: { resolved: boolean; profileId: Id<"profiles">; profileAvailable: boolean }) {
  return (
    <div className="border-t border-line bg-midnight/40 px-4 py-4 text-center text-sm text-muted sm:px-6">
      <Lock className="mx-auto mb-1.5 size-4 text-gold" aria-hidden />
      {resolved ? (
        <>
          This inquiry is resolved.{" "}
          {profileAvailable && (
            <Link href={`/profiles/${profileId}`} className="text-gold hover:underline">
              Start a new inquiry from the profile
            </Link>
          )}
        </>
      ) : (
        <>
          Your conversation history stays here. Sending new messages needs an active membership that covers this profile.{" "}
          <Link href="/plans" className="text-gold hover:underline">
            View memberships
          </Link>
        </>
      )}
    </div>
  );
}

function Composer({ conversationId, perspective }: { conversationId: Id<"profileInquiries">; perspective: Perspective }) {
  const send = useMutation(api.profileInquiries.sendProfileInquiryMessage);
  const getUploadUrl = useMutation(api.profileInquiries.generateProfileInquiryUploadUrl);
  const [text, setText] = useState("");
  const [file, setFile] = useState<File | null>(null);
  const [preview, setPreview] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [override, setOverride] = useState<{ open: boolean; reason: string }>({ open: false, reason: "" });
  const fileRef = useRef<HTMLInputElement>(null);
  const areaRef = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    if (!file) return setPreview(null);
    const u = URL.createObjectURL(file);
    setPreview(u);
    return () => URL.revokeObjectURL(u);
  }, [file]);

  // Auto-grow the textarea up to ~6 lines.
  useEffect(() => {
    const el = areaRef.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = `${Math.min(el.scrollHeight, 160)}px`;
  }, [text]);

  const pick = (f: File | undefined) => {
    if (!f) return;
    const err = validateAttachmentFile(f);
    if (err) return toast.error(err);
    setFile(f);
  };

  const submit = useCallback(
    async (disclosureReason?: string) => {
      const content = text.trim();
      if ((!content && !file) || busy) return;
      setBusy(true);
      try {
        const storageId = file ? await uploadBlob(file, () => getUploadUrl(), file.name) : undefined;
        await send({
          conversationId,
          content: content || undefined,
          storageId,
          disclosureOverride: disclosureReason ? { reason: disclosureReason } : undefined,
        });
        setText("");
        setFile(null);
        setOverride({ open: false, reason: "" });
        areaRef.current?.focus();
      } catch (err) {
        const { code } = parseError(err);
        if (code === "CONTACT_DISCLOSURE" && perspective === "admin") setOverride((o) => ({ ...o, open: true }));
        else toast.error(errorMessage(err));
      } finally {
        setBusy(false);
      }
    },
    [text, file, busy, getUploadUrl, send, conversationId, perspective],
  );

  const remaining = MAX_MESSAGE_LENGTH - text.length;
  return (
    <div className="border-t border-line bg-midnight/50 px-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] pt-3 backdrop-blur sm:px-5">
      {preview && (
        <div className="mb-2 flex items-center gap-2">
          <div className="relative">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={preview} alt="Selected attachment" className="size-16 rounded-xl object-cover ring-1 ring-gold/30" />
            <button
              type="button"
              onClick={() => setFile(null)}
              className="absolute -right-2 -top-2 grid size-6 place-items-center rounded-full bg-midnight text-ivory ring-1 ring-line hover:text-rose"
              aria-label="Remove attachment"
            >
              <X className="size-3.5" />
            </button>
          </div>
          <p className="text-xs text-muted">Images are private to this conversation.</p>
        </div>
      )}
      <form
        className="flex items-end gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          void submit();
        }}
      >
        <input ref={fileRef} type="file" accept={ATTACHMENT_TYPES.join(",")} className="hidden" onChange={(e) => (pick(e.target.files?.[0]), (e.target.value = ""))} />
        <Button type="button" variant="ghost" size="icon" className="shrink-0" onClick={() => fileRef.current?.click()} aria-label="Attach an image" disabled={busy}>
          <ImagePlus />
        </Button>
        <div className="relative flex-1">
          <label htmlFor={`composer-${conversationId}`} className="sr-only">
            Message
          </label>
          <textarea
            id={`composer-${conversationId}`}
            ref={areaRef}
            rows={1}
            value={text}
            maxLength={MAX_MESSAGE_LENGTH}
            onChange={(e) => setText(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing && window.matchMedia("(pointer: fine)").matches) {
                e.preventDefault();
                void submit();
              }
            }}
            placeholder={perspective === "member" ? "Ask our concierge…" : "Reply to the member…"}
            className="block max-h-40 min-h-11 w-full resize-none rounded-[1.25rem] bg-ivory/[0.05] px-4 py-2.5 text-[15px] text-ivory ring-1 ring-inset ring-line placeholder:text-muted focus:outline-none focus:ring-gold/50"
          />
          {remaining < 200 && <span className={cn("absolute bottom-1.5 right-3 text-[10px]", remaining < 0 ? "text-error" : "text-muted")}>{remaining}</span>}
        </div>
        <Button type="submit" size="icon" className="shrink-0" loading={busy} disabled={!text.trim() && !file} aria-label="Send message">
          {!busy && <SendHorizontal />}
        </Button>
      </form>

      {perspective === "admin" && (
        <Dialog open={override.open} onOpenChange={(open) => setOverride((o) => ({ ...o, open }))}>
          <DialogContent
            title="Contact details detected"
            description="This member has not unlocked this profile. Contact details must follow the unlock and consent rules. Remove them, or record why sharing is authorized. Overrides are audit-logged."
          >
            <Field label="Reason for override" htmlFor="override-reason" hint="At least 5 characters. Stored in the audit log.">
              <Textarea id="override-reason" value={override.reason} onChange={(e) => setOverride((o) => ({ ...o, reason: e.target.value }))} rows={3} />
            </Field>
            <div className="mt-5 flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
              <Button variant="secondary" onClick={() => setOverride({ open: false, reason: "" })}>
                Edit message
              </Button>
              <Button variant="danger" loading={busy} disabled={override.reason.trim().length < 5} onClick={() => void submit(override.reason.trim())}>
                Send with override
              </Button>
            </div>
          </DialogContent>
        </Dialog>
      )}
    </div>
  );
}

export function InquiryConversationSkeleton() {
  return (
    <div className="surface flex min-h-[28rem] flex-col overflow-hidden">
      <div className="flex items-center gap-3 border-b border-line p-4">
        <Skeleton className="size-12 rounded-full" />
        <div className="flex-1 space-y-2">
          <Skeleton className="h-4 w-40" />
          <Skeleton className="h-3 w-56" />
        </div>
      </div>
      <div className="flex-1 space-y-4 p-6">
        <Skeleton className="h-12 w-2/3" />
        <Skeleton className="ml-auto h-12 w-1/2" />
        <Skeleton className="h-16 w-3/5" />
      </div>
    </div>
  );
}
