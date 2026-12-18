"use client";

import { useMutation, useQuery } from "@/lib/rpc/react";
import { Ban, ExternalLink, Flag, HeartHandshake, MapPin, ShieldAlert, Wallet } from "lucide-react";
import { useRouter } from "next/navigation";
import { useCallback } from "react";
import { toast } from "sonner";
import { useTelegram, useTelegramBackButton } from "@/components/tg/telegram-provider";
import { TgButton, TgCard, TgEyebrow, TgHeader, TgSkeleton } from "@/components/tg/ui";
import { api } from "@/convex/_generated/api";
import { formatDate, humanize } from "@/lib/utils";

/** 11. Safety and reporting: tips, blocked profiles, my reports, removal requests for profile subjects. */
export default function TgSafety() {
  const { t, openLink } = useTelegram();
  const router = useRouter();
  const back = useCallback(() => router.back(), [router]);
  useTelegramBackButton(back);
  const blocks = useQuery(api.reports.myBlocks, {});
  const reports = useQuery(api.reports.mine, {});
  const unblock = useMutation(api.reports.toggleBlock);

  const tips = [
    { icon: MapPin, text: t("tg.safety.tip1") },
    { icon: Wallet, text: t("tg.safety.tip2") },
    { icon: HeartHandshake, text: t("tg.safety.tip3") },
    { icon: ShieldAlert, text: t("tg.safety.tip4") },
  ];
  return (
    <>
      <TgHeader title={t("tg.safety.title")} />
      <TgCard className="space-y-3.5 p-5">
        {tips.map(({ icon: Icon, text }) => (
          <div key={text} className="flex gap-3">
            <span className="grid size-9 shrink-0 place-items-center rounded-xl bg-tg-success/10 text-tg-success"><Icon className="size-[18px]" /></span>
            <p className="text-sm leading-relaxed text-tg-ink-2">{text}</p>
          </div>
        ))}
      </TgCard>

      <section className="mt-5">
        <TgEyebrow className="mb-2 px-1">{t("tg.safety.blocked")}</TgEyebrow>
        <TgCard className="p-0">
          {blocks === undefined ? (
            <TgSkeleton className="m-4 h-10" />
          ) : blocks.length === 0 ? (
            <p className="p-4 text-sm text-tg-muted">{t("tg.safety.noBlocked")}</p>
          ) : (
            <ul className="divide-y divide-tg-line">
              {blocks.map((b) => (
                <li key={b.profileId} className="flex items-center justify-between gap-3 px-4 py-3">
                  <span className="flex items-center gap-2 text-sm"><Ban className="size-4 text-tg-muted" /> {b.displayName}</span>
                  <TgButton size="sm" variant="outline" onClick={() => unblock({ profileId: b.profileId }).then(() => toast.success(t("block.unblocked", { name: b.displayName })))}>
                    {t("tg.safety.unblock")}
                  </TgButton>
                </li>
              ))}
            </ul>
          )}
        </TgCard>
      </section>

      <section className="mt-5">
        <TgEyebrow className="mb-2 px-1">{t("tg.safety.myReports")}</TgEyebrow>
        <TgCard className="p-0">
          {reports === undefined ? (
            <TgSkeleton className="m-4 h-10" />
          ) : reports.length === 0 ? (
            <p className="p-4 text-sm text-tg-muted">{t("tg.safety.noReports")}</p>
          ) : (
            <ul className="divide-y divide-tg-line">
              {reports.map((r) => (
                <li key={r._id} className="flex items-center justify-between gap-3 px-4 py-3 text-sm">
                  <span className="flex min-w-0 items-center gap-2"><Flag className="size-4 shrink-0 text-tg-muted" /> <span className="truncate">{r.profileName} · {t(`report.reason.${r.reason}`)}</span></span>
                  <span className="shrink-0 text-xs text-tg-muted">{formatDate(r.createdAt)} · {humanize(r.status)}</span>
                </li>
              ))}
            </ul>
          )}
        </TgCard>
      </section>

      <TgButton variant="ghost" className="mt-5 w-full whitespace-normal text-center" onClick={() => openLink(`${window.location.origin}/removal-request`)}>
        <ExternalLink /> {t("tg.safety.removal")}
      </TgButton>
    </>
  );
}
