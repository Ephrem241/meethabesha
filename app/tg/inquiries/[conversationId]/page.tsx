"use client";

import { useMutation, useQuery } from "@/lib/rpc/react";
import { ArrowLeft, Check, CheckCheck, Crown, ImagePlus, Lock, MessageCircleQuestion, SendHorizontal, X } from "lucide-react";
import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { ATTACHMENT_TYPES, CONCIERGE_NAME, MAX_MESSAGE_LENGTH, validateAttachmentFile } from "@/components/inquiries/inquiry-conversation";
import { InquiryStatusPill } from "@/components/inquiries/inquiry-status";
import { ProfilePhoto } from "@/components/profile/profile-photo";
import { useTelegram, useTelegramBackButton } from "@/components/tg/telegram-provider";
import { TgButton, TgEmpty, TgSkeleton } from "@/components/tg/ui";
import { api } from "@/convex/_generated/api";
import { useImageBucket } from "@/hooks/use-image-bucket";
import { errorMessage } from "@/lib/errors";
import { uploadBlob } from "@/lib/upload";
import { cn } from "@/lib/utils";

const timeOf = (ts: number) => new Date(ts).toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" });

export default function TgInquiryConversationPage() {
  const { conversationId } = useParams<{ conversationId: string }>();
  const router = useRouter();
  const { t, haptic } = useTelegram();
  const back = useCallback(() => router.push("/tg/inquiries"), [router]);
  useTelegramBackButton(back);

  const bucket = useImageBucket();
  const data = useQuery(api.profileInquiries.getProfileInquiryMessages, { conversationId, bucket });
  const markRead = useMutation(api.profileInquiries.markProfileInquiryAsRead);
  const send = useMutation(api.profileInquiries.sendProfileInquiryMessage);
  const getUploadUrl = useMutation(api.profileInquiries.generateProfileInquiryUploadUrl);

  const [text, setText] = useState("");
  const [file, setFile] = useState<File | null>(null);
  const [preview, setPreview] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);
  const endRef = useRef<HTMLDivElement>(null);

  const unreadFromAdmin = data?.messages.some((m) => !m.mine && !m.isRead) ?? false;
  useEffect(() => {
    if (!data?._id || !unreadFromAdmin) return;
    markRead({ conversationId: data._id }).catch(() => {});
  }, [data?._id, unreadFromAdmin, markRead]);

  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: "smooth", block: "end" });
  }, [data?.messages.length]);

  useEffect(() => {
    if (!file) return setPreview(null);
    const u = URL.createObjectURL(file);
    setPreview(u);
    return () => URL.revokeObjectURL(u);
  }, [file]);

  if (data === undefined) return <TgSkeleton className="h-96" />;
  if (data === null || data.side !== "member") {
    return (
      <TgEmpty
        icon={<MessageCircleQuestion />}
        title="Conversation not found"
        action={<TgButton asChild><Link href="/tg/inquiries">{t("tg.inquiries.title")}</Link></TgButton>}
      />
    );
  }

  const pick = (f: File | undefined) => {
    if (!f) return;
    const err = validateAttachmentFile(f);
    if (err) return toast.error(err);
    setFile(f);
  };

  const submit = async () => {
    const content = text.trim();
    if ((!content && !file) || busy) return;
    setBusy(true);
    haptic("light");
    try {
      const storageId = file ? await uploadBlob(file, () => getUploadUrl(), file.name) : undefined;
      await send({ conversationId: data._id, content: content || undefined, storageId });
      setText("");
      setFile(null);
      haptic("success");
    } catch (err) {
      toast.error(errorMessage(err));
      haptic("error");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="flex min-h-[calc(100dvh-9rem)] flex-col">
      <header className="tg-card mb-3 flex items-center gap-3 p-3">
        <Link href="/tg/inquiries" className="grid size-9 shrink-0 place-items-center rounded-full text-tg-muted hover:bg-tg-ink/5" aria-label="Back">
          <ArrowLeft className="size-4" />
        </Link>
        <ProfilePhoto src={data.profile.thumbnailUrl} name={data.profile.displayName} sizes="40px" className="size-10 shrink-0 rounded-full" />
        <div className="min-w-0 flex-1">
          <p className="truncate font-display text-base leading-tight text-tg-ink">{CONCIERGE_NAME}</p>
          <p className="truncate text-xs text-tg-muted">
            About{" "}
            {data.profile.available ? (
              <Link href={`/tg/profile/${data.profile._id}`} className="font-medium text-tg-burgundy underline">
                {data.profile.displayName}
              </Link>
            ) : (
              data.profile.displayName
            )}{" "}
            · {data.profile.ref}
          </p>
        </div>
        <InquiryStatusPill status={data.status} />
      </header>

      <div className="flex-1 space-y-2.5 overflow-y-auto px-1 py-2" role="log" aria-live="polite">
        {data.messages.length === 0 ? (
          <div className="py-12 text-center text-sm text-tg-muted">
            <Crown className="mx-auto mb-2 size-6 text-tg-gold" aria-hidden />
            {t("tg.inquiries.startHint", { name: data.profile.displayName })}
          </div>
        ) : (
          data.messages.map((m) => {
            const right = m.senderRole === "member";
            return (
              <div key={m._id} className={cn("flex flex-col", right ? "items-end" : "items-start")}>
                <div
                  className={cn(
                    "max-w-[85%] overflow-hidden rounded-[1.25rem] text-[15px] leading-relaxed",
                    right ? "rounded-br-md bg-tg-burgundy text-tg-on-accent" : "rounded-bl-md bg-tg-surface text-tg-ink shadow-tg ring-1 ring-tg-line",
                  )}
                >
                  {m.imageUrl && (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img src={m.imageUrl} alt="Attached image" referrerPolicy="no-referrer" className="max-h-64 w-full max-w-xs object-cover" />
                  )}
                  {m.content && <p className="whitespace-pre-wrap break-words px-4 py-2.5">{m.content}</p>}
                </div>
                <p className="mt-1 flex items-center gap-1 px-1 text-[11px] text-tg-muted">
                  <span>{right ? "You" : CONCIERGE_NAME}</span> · <span>{timeOf(m.createdAt)}</span>
                  {m.mine && (m.isRead ? <CheckCheck className="size-3.5 text-tg-gold" aria-label="Read" /> : <Check className="size-3.5" aria-label="Sent" />)}
                </p>
              </div>
            );
          })
        )}
        <div ref={endRef} />
      </div>

      {data.canSend ? (
        <div className="sticky bottom-24 mt-3">
          {preview && (
            <div className="mb-2 flex items-center gap-2 rounded-2xl bg-tg-surface p-2 ring-1 ring-tg-line">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={preview} alt="Preview" className="size-12 rounded-xl object-cover" />
              <button type="button" onClick={() => setFile(null)} className="ml-auto grid size-8 place-items-center rounded-full text-tg-muted hover:text-tg-error" aria-label="Remove attachment">
                <X className="size-4" />
              </button>
            </div>
          )}
          <form
            className="flex items-end gap-2 rounded-[1.5rem] bg-tg-surface p-2 shadow-tg-lift ring-1 ring-tg-line"
            onSubmit={(e) => {
              e.preventDefault();
              void submit();
            }}
          >
            <input ref={fileRef} type="file" accept={ATTACHMENT_TYPES.join(",")} className="hidden" onChange={(e) => (pick(e.target.files?.[0]), (e.target.value = ""))} />
            <TgButton type="button" variant="ghost" size="icon" onClick={() => fileRef.current?.click()} disabled={busy} aria-label="Attach image">
              <ImagePlus />
            </TgButton>
            <textarea
              value={text}
              onChange={(e) => setText(e.target.value)}
              rows={1}
              maxLength={MAX_MESSAGE_LENGTH}
              placeholder={t("tg.inquiries.placeholder")}
              className="max-h-32 min-h-11 flex-1 resize-none bg-transparent px-2 py-2.5 text-[15px] text-tg-ink placeholder:text-tg-muted/70 focus:outline-none"
            />
            <TgButton type="submit" size="icon" loading={busy} disabled={!text.trim() && !file} aria-label={t("common.send")}>
              {!busy && <SendHorizontal />}
            </TgButton>
          </form>
        </div>
      ) : (
        <div className="tg-card mt-3 flex items-center gap-2.5 p-3.5 text-sm text-tg-muted">
          <Lock className="size-4 shrink-0 text-tg-gold" aria-hidden />
          {data.status === "resolved" ? "This inquiry is resolved." : "An active membership is required to send messages."}
        </div>
      )}
    </div>
  );
}

