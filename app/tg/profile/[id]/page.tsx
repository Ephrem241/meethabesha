"use client";

import { useMutation, useQuery } from "convex/react";
import { motion } from "framer-motion";
import { BadgeCheck, Ban, Check, Flag, Gem, Heart, Lock, MapPin, MessageCircle, MessageCircleQuestion, Phone, Sparkles, Unlock } from "lucide-react";
import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { useCallback, useState } from "react";
import { toast } from "sonner";
import { ProfilePhoto } from "@/components/profile/profile-photo";
import { TierBadge } from "@/components/profile/tier-badge";
import { TgContactCard, type TgContact } from "@/components/tg/contact-card";
import { useTelegram, useTelegramBackButton } from "@/components/tg/telegram-provider";
import { TgButton, TgCard, TgEmpty, TgEyebrow, TgSheet, TgSkeleton, TgTextarea } from "@/components/tg/ui";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { REPORT_REASONS, type ReportReasonCode } from "@/convex/lib/reportReasons";
import { TIER_LABEL } from "@/convex/lib/tiers";
import { useAuthorizedPhotos } from "@/hooks/use-authorized-photos";
import { parseError } from "@/lib/errors";
import { cn, formatDate } from "@/lib/utils";

/** 5. Profile details + 8. contact unlock (same mutation, credits and rules as the website). */
export default function TgProfile() {
  const { id } = useParams<{ id: string }>();
  const router = useRouter();
  const { t, haptic } = useTelegram();
  const back = useCallback(() => router.back(), [router]);
  useTelegramBackButton(back);

  const profile = useQuery(api.profiles.get, { id });
  const status = useQuery(api.unlocks.statusForProfile, { profileId: id });
  const inquiryStatus = useQuery(api.profileInquiries.inquiryStatusForProfile, { profileId: id });
  // Unblurred originals when the member's tier covers this profile (the server decides).
  const originals = useAuthorizedPhotos(profile ? [profile._id] : [], { mainOnly: false });
  const unlock = useMutation(api.unlocks.unlock);
  const createInquiry = useMutation(api.profileInquiries.createProfileInquiry);
  const toggleFav = useMutation(api.favorites.toggle);
  const report = useMutation(api.reports.create);
  const block = useMutation(api.reports.toggleBlock);
  const [photo, setPhoto] = useState(0);
  const [sheet, setSheet] = useState<null | "confirm" | "contact" | "report" | "inquiry">(null);
  const [revealed, setRevealed] = useState<{ contact: TgContact; remaining: number; already: boolean } | null>(null);
  const [busy, setBusy] = useState(false);
  const [reason, setReason] = useState<ReportReasonCode | null>(null);
  const [note, setNote] = useState("");
  const [inquiryText, setInquiryText] = useState("");

  if (profile === undefined || status === undefined) {
    return (
      <div className="space-y-4">
        <TgSkeleton className="aspect-[4/5] w-full rounded-[1.75rem]" />
        <TgSkeleton className="h-24" />
        <TgSkeleton className="h-40" />
      </div>
    );
  }
  if (profile === null || status === null) return <TgEmpty icon={<Lock />} title={t("profile.notAvailable")} action={<TgButton asChild variant="outline"><Link href="/tg/discover">{t("tg.nav.discover")}</Link></TgButton>} />;

  const signedIn = status.signedIn;
  const contact = revealed?.contact ?? (signedIn ? status.contact : null);
  const sub = signedIn ? status.subscription : null;
  const lockedUnlock = signedIn && status.unlocked && !contact && status.contactAvailable;

  const doUnlock = async () => {
    setBusy(true);
    try {
      const res = await unlock({ profileId: profile._id });
      setRevealed({ contact: res.contact, remaining: res.remainingCredits, already: res.alreadyUnlocked });
      setSheet("contact");
      haptic("success");
    } catch (e) {
      haptic("error");
      const { code, message } = parseError(e);
      setSheet(null);
      toast.error(code === "NO_CREDITS" ? t("unlock.noCredits") : code === "NO_SUBSCRIPTION" ? t("unlock.noSubscription") : code === "TIER_REQUIRED" ? t("unlock.tierRequired", { tier: TIER_LABEL[profile.category] }) : message);
    } finally {
      setBusy(false);
    }
  };

  const start = () => {
    haptic("light");
    if (!signedIn) return;
    if (status.unlocked) return void doUnlock(); // reopening is free
    if (!sub || !status.covered || sub.remainingCredits <= 0) return router.push("/tg/membership");
    setSheet("confirm");
  };

  const submitReport = async () => {
    if (!reason) return;
    setBusy(true);
    try {
      await report({ profileId: profile._id, reason, description: note.trim() || undefined });
      toast.success(t("report.submitted"));
      setSheet(null);
      setReason(null);
      setNote("");
    } catch (e) {
      const { code, message } = parseError(e);
      toast.error(code === "DUPLICATE_REPORT" ? t("report.duplicate") : message);
    } finally {
      setBusy(false);
    }
  };

  const full = originals[profile._id];
  const shown = full ?? profile.photoUrls;
  const photos = shown.length ? shown : [null];
  return (
    <div className="pb-4">
      <div className="relative -mx-4 -mt-4 overflow-hidden sm:mx-0 sm:rounded-[1.75rem]">
        <div className="relative aspect-[4/5]">
          <ProfilePhoto src={photos[photo]} unoptimized={!!full} name={profile.displayName} sizes="(max-width: 640px) 100vw, 560px" priority className="h-full w-full" monogramClassName="text-8xl" />
          {photos.length > 1 && (
            <>
              <button className="absolute inset-y-0 left-0 w-1/3" aria-label="Previous photo" onClick={() => setPhoto((p) => Math.max(0, p - 1))} />
              <button className="absolute inset-y-0 right-0 w-1/3" aria-label="Next photo" onClick={() => setPhoto((p) => Math.min(photos.length - 1, p + 1))} />
              <div className="absolute inset-x-4 top-3 flex gap-1.5">
                {photos.map((_, i) => <span key={i} className={cn("h-1 flex-1 rounded-full", i === photo ? "bg-white" : "bg-white/40")} />)}
              </div>
            </>
          )}
          <div className="pointer-events-none absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/85 via-black/40 to-transparent p-5 pt-24 text-white">
            <TierBadge tier={profile.category} size="md" />
            <div className="mt-2.5 flex items-center gap-2">
              <h1 className="font-display text-[2.1rem] leading-tight">{profile.displayName}, <span className="font-sans font-light">{profile.age}</span></h1>
              {profile.verified && <BadgeCheck className="size-6 text-[#7ee0b8]" aria-label={t("tg.profile.verified")} />}
            </div>
            <p className="mt-1 flex items-center gap-1 text-sm text-white/85">
              <MapPin className="size-4" /> {profile.city}{profile.approximateLocation ? ` · ${profile.approximateLocation}` : ""}
            </p>
          </div>
        </div>
      </div>
      {!full && profile.photoUrls.length > 0 && <p className="mt-2 text-center text-[11px] text-tg-muted">{t("profile.photosBlurred")}</p>}

      <div className="mt-4 flex gap-2">
        <TgButton
          variant={signedIn && status.isFavorite ? "soft" : "outline"}
          className="flex-1"
          onClick={() => toggleFav({ profileId: profile._id }).then((on) => { haptic("select"); toast.success(on ? t("discover.saved") : t("discover.unsaved")); }).catch((e) => toast.error(parseError(e).message))}
        >
          <Heart className={cn(signedIn && status.isFavorite && "fill-current")} /> {signedIn && status.isFavorite ? t("tg.profile.saved") : t("tg.profile.save")}
        </TgButton>
        <TgButton asChild variant="outline" className="flex-1">
          <Link href={`/tg/assistant?q=${encodeURIComponent(t("tg.profile.introPrompt", { name: profile.displayName }))}`}><Sparkles /> {t("tg.nav.ai")}</Link>
        </TgButton>
      </div>
      {inquiryStatus?.eligible && (
        inquiryStatus.conversationId ? (
          <TgButton asChild variant="outline" className="mt-2.5 w-full">
            <Link href={`/tg/inquiries/${inquiryStatus.conversationId}`}>
              <MessageCircleQuestion /> {t("tg.profile.continueInquiry")}
            </Link>
          </TgButton>
        ) : (
          <TgButton variant="outline" className="mt-2.5 w-full" onClick={() => setSheet("inquiry")}>
            <MessageCircleQuestion /> {t("tg.profile.askAdmin")}
          </TgButton>
        )
      )}

      {/* Contact */}
      <div className="relative mt-4 overflow-hidden rounded-[1.4rem] bg-tg-surface p-5 shadow-tg ring-1 ring-tg-line">
        <div className="pointer-events-none absolute -right-12 -top-12 size-36 rounded-full bg-tg-gold/15 blur-2xl" aria-hidden />
        {contact ? (
          <div className="relative">
            <p className="mb-3 flex items-center gap-2 text-sm font-medium text-tg-success"><Unlock className="size-4" /> {signedIn && status.unlockedAt ? t("tg.profile.unlockedBefore", { date: formatDate(status.unlockedAt) }) : t("unlock.already")}</p>
            <TgContactCard contact={contact} name={profile.displayName} />
          </div>
        ) : !status.contactAvailable ? (
          <p className="relative flex items-center gap-2 text-sm text-tg-muted"><Lock className="size-4" /> {t("unlock.contactUnavailable")}</p>
        ) : lockedUnlock ? (
          <div className="relative">
            <h2 className="font-display text-xl">{t("tg.profile.unlockedBefore", { date: status.unlockedAt ? formatDate(status.unlockedAt) : "" })}</h2>
            <p className="mt-1.5 text-sm leading-relaxed text-tg-muted">{sub ? t("unlocks.lockedTier") : t("unlocks.lockedExpired")}</p>
            <TgButton asChild size="lg" className="mt-4 w-full"><Link href="/tg/membership"><Gem /> {sub ? t("tg.profile.upgrade") : t("tg.profile.renew")}</Link></TgButton>
          </div>
        ) : (
          <div className="relative">
            <h2 className="flex items-center gap-2 font-display text-xl"><Lock className="size-5 text-tg-gold" /> {t("tg.profile.contactPrivate")}</h2>
            <p className="mt-1.5 text-sm leading-relaxed text-tg-muted">{t("tg.profile.unlockExplain", { tier: TIER_LABEL[status.category] })}</p>
            <div className="mt-4 divide-y divide-tg-line rounded-2xl bg-tg-surface-2" aria-hidden>
              <div className="flex items-center gap-3 px-4 py-3 text-sm text-tg-muted"><Phone className="size-4 text-tg-gold" /> <span className="select-none tracking-widest blur-[3px]">+251 9•• ••• •••</span></div>
              <div className="flex items-center gap-3 px-4 py-3 text-sm text-tg-muted"><MessageCircle className="size-4 text-tg-gold" /> <span className="select-none blur-[3px]">WhatsApp •••••</span></div>
            </div>
            <TgButton size="lg" className="mt-4 w-full" onClick={start}>
              {sub && status.covered ? <><Unlock /> {t("tg.profile.unlock")}</> : <><Gem /> {sub ? t("tg.profile.upgrade") : t("tg.discover.viewPlans")}</>}
            </TgButton>
            {sub && <p className="mt-2.5 text-center text-xs text-tg-muted">{sub.planName} · {t("tg.profile.left", { remaining: sub.remainingCredits, total: sub.totalCredits })}</p>}
          </div>
        )}
      </div>

      {/* About */}
      <TgCard className="mt-4 space-y-4 p-5">
        {profile.bio && (
          <div>
            <TgEyebrow className="mb-1.5">{t("profile.about")}</TgEyebrow>
            <p className="whitespace-pre-line text-[15px] leading-relaxed text-tg-ink-2">{profile.bio}</p>
          </div>
        )}
        {([["tg.profile.lookingFor", profile.datingIntentions], ["tg.profile.interests", profile.interests], ["tg.profile.languages", profile.languages]] as const).map(([label, values]) =>
          values.length ? (
            <div key={label}>
              <TgEyebrow className="mb-2">{t(label)}</TgEyebrow>
              <div className="flex flex-wrap gap-1.5">{values.map((v) => <span key={v} className="rounded-full bg-tg-surface-2 px-3 py-1 text-sm text-tg-ink-2">{v}</span>)}</div>
            </div>
          ) : null,
        )}
      </TgCard>

      <div className="mt-4 flex gap-2">
        <TgButton variant="ghost" className="flex-1" onClick={() => setSheet("report")}><Flag /> {t("report.button").replace(/^\S+\s/, "")}</TgButton>
        <TgButton
          variant="ghost"
          className="flex-1"
          onClick={() => block({ profileId: profile._id as Id<"profiles"> }).then((blocked) => { toast.success(blocked ? t("block.blocked", { name: profile.displayName }) : t("block.unblocked", { name: profile.displayName })); if (blocked) router.replace("/tg/discover"); })}
        >
          <Ban /> {t("block.button").replace(/^\S+\s/, "")}
        </TgButton>
      </div>

      <TgSheet
        open={sheet === "confirm"}
        onOpenChange={(o) => !o && !busy && setSheet(null)}
        title={t("tg.profile.unlock")}
        description={sub ? t("unlock.confirm", { name: profile.displayName, remaining: sub.remainingCredits }) : undefined}
      >
        <TgButton size="lg" className="w-full" loading={busy} onClick={doUnlock}><Unlock /> {t("unlock.confirmButton")}</TgButton>
        <TgButton variant="ghost" className="mt-2 w-full" onClick={() => setSheet(null)} disabled={busy}>{t("common.cancel")}</TgButton>
      </TgSheet>

      <TgSheet open={sheet === "contact"} onOpenChange={(o) => !o && setSheet(null)} title={t("contact.title", { name: profile.displayName })}>
        <motion.div initial={{ scale: 0.6, opacity: 0 }} animate={{ scale: 1, opacity: 1 }} transition={{ type: "spring", stiffness: 260, damping: 18 }} className="mx-auto mb-5 grid size-16 place-items-center rounded-full bg-tg-success/15 text-tg-success">
          <Check className="size-8" />
        </motion.div>
        {revealed && <TgContactCard contact={revealed.contact} name={profile.displayName} />}
        {revealed && <p className="mt-4 text-center text-sm text-tg-muted">{revealed.already ? t("unlock.already") : t("unlock.success", { remaining: revealed.remaining })}</p>}
      </TgSheet>

      <TgSheet open={sheet === "report"} onOpenChange={(o) => !o && setSheet(null)} title={t("tg.report.title")} description={t("report.reason", { name: profile.displayName })}>
        <div className="flex flex-wrap gap-2">
          {REPORT_REASONS.map((r) => (
            <button
              key={r}
              onClick={() => setReason(r)}
              aria-pressed={reason === r}
              className={cn("rounded-full px-3.5 py-2 text-sm ring-1 ring-inset transition", reason === r ? "bg-tg-burgundy text-tg-on-accent ring-tg-burgundy" : "bg-tg-surface text-tg-ink-2 ring-tg-line")}
            >
              {t(`report.reason.${r}`)}
            </button>
          ))}
        </div>
        <TgTextarea className="mt-4" placeholder={t("report.notePrompt")} value={note} maxLength={1000} onChange={(e) => setNote(e.target.value)} />
        <TgButton size="lg" className="mt-4 w-full" disabled={!reason} loading={busy} onClick={submitReport}>{t("tg.report.submit")}</TgButton>
      </TgSheet>

      <TgSheet open={sheet === "inquiry"} onOpenChange={(o) => !o && !busy && setSheet(null)} title={t("tg.profile.askAdmin")} description={t("tg.inquiries.startHint", { name: profile.displayName })}>
        <TgTextarea placeholder={t("tg.inquiries.placeholder")} value={inquiryText} maxLength={2000} onChange={(e) => setInquiryText(e.target.value)} />
        <TgButton
          size="lg"
          className="mt-4 w-full"
          disabled={!inquiryText.trim()}
          loading={busy}
          onClick={async () => {
            setBusy(true);
            try {
              const { conversationId } = await createInquiry({ profileId: profile._id, message: inquiryText.trim() });
              setSheet(null);
              setInquiryText("");
              haptic("success");
              router.push(`/tg/inquiries/${conversationId}`);
            } catch (e) {
              toast.error(parseError(e).message);
              haptic("error");
            } finally {
              setBusy(false);
            }
          }}
        >
          <MessageCircleQuestion /> {t("tg.ai.send")}
        </TgButton>
      </TgSheet>
    </div>
  );
}
