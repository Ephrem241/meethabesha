"use client";

import { useQuery } from "@/lib/rpc/react";
import { ChevronDown, Gem, Lock, Unlock } from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import { ProfilePhoto } from "@/components/profile/profile-photo";
import { TierBadge } from "@/components/profile/tier-badge";
import { TgContactCard } from "@/components/tg/contact-card";
import { useTelegram } from "@/components/tg/telegram-provider";
import { TgButton, TgEmpty, TgHeader, TgSkeleton } from "@/components/tg/ui";
import { api } from "@/convex/_generated/api";
import { useAuthorizedPhotos } from "@/hooks/use-authorized-photos";
import { formatDate } from "@/lib/utils";

/** 9. My unlocked contacts (same history as the website; details only while the membership covers them). */
export default function TgUnlocks() {
  const { t, haptic } = useTelegram();
  const rows = useQuery(api.unlocks.myUnlocks, {});
  const originals = useAuthorizedPhotos((rows ?? []).map((u) => u.profileId));
  const mine = useQuery(api.subscriptions.mine, {});
  const [open, setOpen] = useState<string | null>(null);
  const current = mine?.current;

  return (
    <>
      <TgHeader
        title={t("unlocks.title")}
        subtitle={current ? t("tg.profile.left", { remaining: current.remainingCredits, total: current.totalCredits }) : undefined}
      />
      {rows === undefined ? (
        <div className="space-y-3">{Array.from({ length: 4 }, (_, i) => <TgSkeleton key={i} className="h-20" />)}</div>
      ) : rows.length === 0 ? (
        <TgEmpty icon={<Unlock />} title={t("unlocks.empty")} action={<TgButton asChild><Link href="/tg/discover">{t("tg.nav.discover")}</Link></TgButton>} />
      ) : (
        <ul className="space-y-3">
          {rows.map((u) => {
            const expanded = open === u._id;
            const orig = originals[u.profileId]?.[0];
            return (
              <li key={u._id} className="tg-card overflow-hidden">
                <button
                  className="flex w-full items-center gap-3 p-3 text-left"
                  aria-expanded={expanded}
                  onClick={() => {
                    haptic("select");
                    setOpen(expanded ? null : u._id);
                  }}
                >
                  <ProfilePhoto src={orig ?? u.photoUrl} unoptimized={!!orig} name={u.displayName} sizes="56px" className="size-14 shrink-0 rounded-2xl" monogramClassName="text-xl" />
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2">
                      <span className="truncate font-medium">{u.displayName}</span>
                      <TierBadge tier={u.category} />
                    </div>
                    <p className="truncate text-xs text-tg-muted">{u.city ? `${u.city} · ` : ""}{t("unlocks.unlockedOn", { date: formatDate(u.unlockedAt) })}</p>
                  </div>
                  {u.contact ? <ChevronDown className={`size-5 text-tg-muted transition ${expanded ? "rotate-180" : ""}`} /> : <Lock className="size-4 text-tg-muted" />}
                </button>
                {expanded && (
                  <div className="border-t border-tg-line p-4">
                    {u.contact ? (
                      <TgContactCard contact={u.contact} name={u.displayName} />
                    ) : (
                      <>
                        <p className="text-sm text-tg-muted">{u.locked === "unavailable" ? t("unlocks.unavailable") : u.locked === "tier" ? t("unlocks.lockedTier") : t("unlocks.lockedExpired")}</p>
                        {u.locked !== "unavailable" && <TgButton asChild size="sm" className="mt-3"><Link href="/tg/membership"><Gem /> {t("membership.title")}</Link></TgButton>}
                      </>
                    )}
                  </div>
                )}
                {!expanded && !u.contact && u.locked && (
                  <p className="px-3 pb-3 text-xs text-tg-muted">{u.locked === "unavailable" ? t("unlocks.unavailable") : u.locked === "tier" ? t("unlocks.lockedTier") : t("unlocks.lockedExpired")}</p>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </>
  );
}
