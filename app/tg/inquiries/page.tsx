"use client";

import { useQuery } from "@/lib/rpc/react";
import { ChevronRight, Crown, MessageCircleQuestion } from "lucide-react";
import Link from "next/link";
import { useCallback } from "react";
import { useRouter } from "next/navigation";
import { CONCIERGE_NAME } from "@/components/inquiries/inquiry-conversation";
import { InquiryStatusPill, UnreadBadge } from "@/components/inquiries/inquiry-status";
import { ProfilePhoto } from "@/components/profile/profile-photo";
import { useTelegram, useTelegramBackButton } from "@/components/tg/telegram-provider";
import { TgButton, TgCard, TgEmpty, TgHeader, TgSkeleton } from "@/components/tg/ui";
import { api } from "@/convex/_generated/api";
import { cn, formatDate } from "@/lib/utils";

function when(ts: number) {
  const d = new Date(ts);
  return d.toDateString() === new Date().toDateString() ? d.toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" }) : formatDate(ts);
}

export default function TgInquiriesPage() {
  const { t } = useTelegram();
  const router = useRouter();
  const back = useCallback(() => router.push("/tg/me"), [router]);
  useTelegramBackButton(back);
  const data = useQuery(api.profileInquiries.getMyProfileInquiries, {});

  return (
    <>
      <TgHeader eyebrow="Concierge" title={t("tg.inquiries.title")} />
      {data === undefined ? (
        <div className="space-y-3">{[0, 1, 2].map((i) => <TgSkeleton key={i} className="h-24" />)}</div>
      ) : data.items.length === 0 ? (
        <TgEmpty
          icon={<MessageCircleQuestion />}
          title={t("tg.inquiries.empty")}
          description={data.eligible ? t("tg.inquiries.emptyMember") : t("tg.inquiries.emptyLocked")}
          action={
            <TgButton asChild>
              <Link href={data.eligible ? "/tg/discover" : "/tg/membership"}>
                {data.eligible ? t("tg.nav.discover") : t("tg.discover.viewPlans")}
              </Link>
            </TgButton>
          }
        />
      ) : (
        <div className="space-y-3">
          {!data.eligible && (
            <TgCard className="flex items-center gap-2.5 bg-tg-gold/10 text-sm text-tg-ink-2">
              <Crown className="size-4 shrink-0 text-tg-gold" aria-hidden />
              <span className="flex-1">Sending new replies requires an active membership.</span>
              <Link href="/tg/membership" className="font-medium text-tg-burgundy underline">Plans</Link>
            </TgCard>
          )}
          <ul className="space-y-2.5">
            {data.items.map((c) => (
              <li key={c._id}>
                <Link
                  href={`/tg/inquiries/${c._id}`}
                  className={cn(
                    "tg-card flex items-center gap-3 p-3.5 transition active:scale-[0.99]",
                    c.unread > 0 && "ring-1 ring-tg-burgundy/40",
                  )}
                >
                  <ProfilePhoto
                    src={c.profile.thumbnailUrl}
                    name={c.profile.displayName}
                    sizes="56px"
                    className="size-14 shrink-0 rounded-2xl"
                    monogramClassName="text-xl"
                  />
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2">
                      <p className="truncate font-medium text-tg-ink">{c.profile.displayName}</p>
                      <span className="shrink-0 font-mono text-[11px] text-tg-muted">{c.profile.ref}</span>
                    </div>
                    <p className="mt-0.5 truncate text-sm text-tg-muted">
                      {c.lastMessage ? (
                        <>
                          <span>{c.lastSenderRole === "admin" ? `${CONCIERGE_NAME}: ` : "You: "}</span>
                          {c.lastMessage}
                        </>
                      ) : (
                        "No messages yet"
                      )}
                    </p>
                    <div className="mt-1.5 flex items-center gap-2">
                      <InquiryStatusPill status={c.status} />
                      <span className="text-[11px] text-tg-muted">{when(c.lastMessageAt)}</span>
                    </div>
                  </div>
                  <UnreadBadge count={c.unread} />
                  <ChevronRight className="size-4 shrink-0 text-tg-muted" aria-hidden />
                </Link>
              </li>
            ))}
          </ul>
        </div>
      )}
    </>
  );
}

