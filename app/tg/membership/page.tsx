"use client";

import { useAction, useQuery } from "@/lib/rpc/react";
import { Check, Crown, Landmark, Star } from "lucide-react";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { TierBadge } from "@/components/profile/tier-badge";
import { useTelegram, useTelegramBackButton } from "@/components/tg/telegram-provider";
import { TgButton, TgCard, TgHeader, TgNotice, TgSkeleton } from "@/components/tg/ui";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { describeAccess, type MembershipTier } from "@/convex/lib/tiers";
import { parseError } from "@/lib/errors";
import { siteConfig } from "@/lib/site";
import { cn, formatDate, formatMoney, intervalLabel } from "@/lib/utils";

/** Price color by tier, on the Mini App's own palette: VVIP burgundy, Super VVIP gold. */
const TG_PRICE_TONE: Record<MembershipTier, string> = { VIP: "text-tg-ink", VVIP: "text-tg-burgundy", SUPER_VVIP: "text-tg-gold" };

/**
 * 7. Membership. Inside Telegram, plans are paid with Telegram Stars (verified
 * by the server through Telegram's webhook); bank / Telebirr transfer stays on
 * the website. Both activate the same membership.
 */
export default function TgMembership() {
  const { t, haptic, webApp, openLink, inTelegram } = useTelegram();
  const router = useRouter();
  const back = useCallback(() => router.back(), [router]);
  useTelegramBackButton(back);
  const plans = useQuery(api.plans.listActive, {});
  const mine = useQuery(api.subscriptions.mine, {});
  const link = useQuery(api.telegram.linking.myLink, {});
  const createInvoice = useAction(api.telegramPayments.createStarsInvoice);
  const [busy, setBusy] = useState<string | null>(null);
  const [waiting, setWaiting] = useState(false);
  const startedFrom = useRef<string | null>(null);

  // After "paid", wait until the server activates the membership (webhook).
  useEffect(() => {
    if (!waiting || !mine) return;
    const key = mine.current ? `${mine.current._id}` : null;
    if (key && key !== startedFrom.current) {
      setWaiting(false);
      haptic("success");
      toast.success(t("membership.paymentSuccess", { plan: mine.current!.planName, credits: mine.current!.totalCredits }));
    }
  }, [waiting, mine, haptic, t]);

  const payStars = async (planId: Id<"plans">) => {
    if (!webApp?.openInvoice) return toast.error(t("tg.auth.openInTelegram"));
    setBusy(planId);
    try {
      const { url } = await createInvoice({ planId });
      startedFrom.current = mine?.current?._id ?? null;
      webApp.openInvoice(url, (status) => {
        if (status === "paid") setWaiting(true);
        else if (status === "cancelled") toast(t("tg.membership.cancelled"));
        else if (status === "failed") toast.error(t("tg.membership.failed"));
      });
    } catch (e) {
      const { code, message } = parseError(e);
      toast.error(code === "TELEGRAM_REQUIRED" ? t("tg.membership.linkRequired") : code === "STARS_UNAVAILABLE" ? t("membership.starsUnavailable") : message);
    } finally {
      setBusy(null);
    }
  };

  const current = mine?.current;
  return (
    <>
      <TgHeader eyebrow={siteConfig.name} title={t("membership.title")} subtitle={t("membership.perUnlock")} />

      {mine === undefined ? (
        <TgSkeleton className="mb-5 h-28" />
      ) : current ? (
        <div className="relative mb-6 overflow-hidden rounded-[1.4rem] bg-gradient-to-br from-tg-wine via-tg-burgundy to-tg-burgundy-2 p-5 text-tg-on-accent shadow-tg-lift">
          <div className="pointer-events-none absolute -right-10 -top-10 size-40 rounded-full bg-tg-gold/30 blur-2xl" aria-hidden />
          <p className="relative text-[11px] font-semibold uppercase tracking-[0.2em] text-tg-gold-soft">{t("tg.membership.current")}</p>
          <div className="relative mt-2 flex items-center gap-2">
            <Crown className="size-5 text-tg-gold-soft" aria-hidden />
            <span className="font-display text-2xl">{current.planName}</span>
          </div>
          <p className="relative mt-1 text-sm text-white/85">{t("tg.membership.until", { date: formatDate(current.currentPeriodEnd) })}</p>
          <div className="relative mt-4 h-2 overflow-hidden rounded-full bg-white/20">
            <div className="h-full rounded-full bg-gradient-to-r from-tg-gold-soft to-tg-gold" style={{ width: `${current.totalCredits ? (current.remainingCredits / current.totalCredits) * 100 : 0}%` }} />
          </div>
          <p className="relative mt-2 text-sm">{t("tg.profile.left", { remaining: current.remainingCredits, total: current.totalCredits })}</p>
        </div>
      ) : (
        <TgNotice>{t("membership.none")}</TgNotice>
      )}

      {waiting && <div className="mb-4"><TgNotice tone="success">{t("tg.membership.paid")}</TgNotice></div>}

      <div className="mt-4 space-y-3">
        {plans === undefined
          ? Array.from({ length: 3 }, (_, i) => <TgSkeleton key={i} className="h-44" />)
          : plans.map((p) => {
              const isCurrent = current?.planId === p._id;
              return (
                <TgCard key={p._id} className={cn("relative p-5", p.isPopular && "ring-2 ring-tg-gold/60")}>
                  {p.isPopular && <span className="absolute -top-2.5 right-4 rounded-full bg-gradient-to-r from-tg-gold-soft to-tg-gold px-2.5 py-0.5 text-[11px] font-semibold text-[#2b1117]">{t("tg.membership.popular")}</span>}
                  <div className="flex items-start justify-between gap-3">
                    <div>
                      <TierBadge tier={p.tier} size="md" />
                      <h2 className="mt-2 font-display text-2xl">{p.name}</h2>
                      <p className="text-sm text-tg-muted">{t("membership.opens", { access: describeAccess(p.tier) })}</p>
                    </div>
                    <div className="text-right">
                      {p.originalPrice !== null && p.discount && (
                        <div className="text-sm text-tg-muted"><s>{formatMoney(p.originalPrice, p.currency)}</s> <span className="font-semibold text-tg-success">-{p.discount.percent}%</span></div>
                      )}
                      <div className={cn("font-display text-2xl", TG_PRICE_TONE[p.tier ?? "VIP"])}>{formatMoney(p.price, p.currency)}</div>
                      <div className="text-xs text-tg-muted">{intervalLabel(p.billingInterval)}</div>
                      {p.starsPrice && <div className="mt-1 flex items-center justify-end gap-1 text-sm font-medium text-tg-gold"><Star className="size-3.5 fill-current" /> {p.originalStarsPrice !== null && <s className="font-normal text-tg-muted">{p.originalStarsPrice}</s>} {p.starsPrice}</div>}
                    </div>
                  </div>
                  {p.discount && <p className="mt-3 text-sm font-medium text-tg-success">{p.discount.title}</p>}
                  <ul className="mt-4 space-y-1.5 text-sm text-tg-ink-2">
                    <li className="flex gap-2"><Check className="mt-0.5 size-4 shrink-0 text-tg-success" /> {t("tg.membership.unlocks", { credits: p.contactAllowance })}</li>
                    {p.features.slice(0, 3).map((f) => <li key={f} className="flex gap-2"><Check className="mt-0.5 size-4 shrink-0 text-tg-success" /> {f}</li>)}
                  </ul>
                  <div className="mt-5 flex flex-col gap-2">
                    {p.starsPrice && inTelegram && (
                      <TgButton size="lg" variant={p.tier === "SUPER_VVIP" ? "gold" : p.tier === "VVIP" ? "primary" : "soft"} loading={busy === p._id} disabled={!link?.linked} onClick={() => payStars(p._id)}>
                        <Star className="fill-current" /> {t("tg.membership.payStars")} · {p.starsPrice}
                      </TgButton>
                    )}
                    <TgButton variant="outline" onClick={() => openLink(`${window.location.origin}/checkout?plan=${encodeURIComponent(p.code)}`)}>
                      <Landmark /> {t("tg.membership.payBank")}
                    </TgButton>
                  </div>
                  {isCurrent && <p className="mt-3 text-center text-xs text-tg-muted">{t("membership.renewNote")}</p>}
                </TgCard>
              );
            })}
      </div>
      {link && !link.linked && inTelegram && <p className="mt-4 text-center text-xs text-tg-muted">{t("tg.membership.linkRequired")}</p>}
    </>
  );
}
