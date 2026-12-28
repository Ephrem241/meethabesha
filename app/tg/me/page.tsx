"use client";

import { useAuthActions, useMutation, useQuery } from "@/lib/rpc/react";
import { ChevronRight, Gem, Globe, LogOut, MessageCircleQuestion, ShieldCheck, Trash2, Unlink } from "lucide-react";
import Link from "next/link";
import { useEffect, useState } from "react";
import { toast } from "sonner";
import { UnreadBadge } from "@/components/inquiries/inquiry-status";
import { TierBadge } from "@/components/profile/tier-badge";
import { SantaHat } from "@/components/site/christmas";
import { useTelegram } from "@/components/tg/telegram-provider";
import { TgButton, TgCard, TgChip, TgEyebrow, TgHeader, TgInput, TgLabel, TgSheet, TgSkeleton, TgSwitch } from "@/components/tg/ui";
import { api } from "@/convex/_generated/api";
import { MIN_AGE } from "@/convex/lib/dates";
import { useInquiryUnread } from "@/hooks/use-inquiry-notifications";
import { useViewer } from "@/hooks/use-viewer";
import { errorMessage } from "@/lib/errors";

/** 10. Settings: account, language, notifications, preferences, unlink, sign out, account deletion. */
export default function TgMe() {
  const { t, locale, setLocale, haptic, webApp } = useTelegram();
  const { viewer } = useViewer();
  const showInquiries = useQuery(api.profileInquiries.showMyProfileInquiries, {});
  const unread = useInquiryUnread(!!viewer);
  const link = useQuery(api.telegram.linking.myLink, {});
  const updateTg = useMutation(api.telegram.linking.updateTelegramSettings);
  const unlink = useMutation(api.telegram.linking.unlink);
  const close = useMutation(api.users.closeMyAccount);
  const { signOut } = useAuthActions();
  const [sheet, setSheet] = useState<null | "unlink" | "close">(null);
  const [confirmText, setConfirmText] = useState("");
  const [busy, setBusy] = useState(false);

  // Keep the bot's language in sync with the app's.
  useEffect(() => {
    if (link?.linked && link.linked.locale !== locale) void updateTg({ locale }).catch(() => {});
  }, [link?.linked, locale, updateTg]);

  if (!viewer || link === undefined) return <TgSkeleton className="h-64" />;

  const row = "flex w-full items-center gap-3 px-4 py-3.5 text-left text-[15px]";
  return (
    <>
      <TgHeader title={t("tg.me.title")} />

      <TgCard className="flex items-center gap-4 p-5">
        <div className="relative grid size-14 shrink-0 place-items-center rounded-2xl bg-gradient-to-br from-tg-burgundy to-tg-wine font-display text-2xl text-tg-on-accent">
          {(viewer.name ?? viewer.email ?? viewer.username ?? "?").slice(0, 1).toUpperCase()}
          <SantaHat />
        </div>
        <div className="min-w-0">
          <p className="truncate font-medium">{viewer.name ?? "—"}</p>
          <p className="truncate text-sm text-tg-muted">{viewer.email ?? (viewer.username ? `@${viewer.username}` : "")}</p>
          {viewer.subscription && <TierBadge tier={viewer.subscription.tier} className="mt-1.5" />}
        </div>
      </TgCard>

      <TgCard className="mt-4 divide-y divide-tg-line p-0">
        <Link href="/tg/membership" className={row}><Gem className="size-5 text-tg-gold" /> <span className="flex-1">{t("membership.title")}</span><ChevronRight className="size-4 text-tg-muted" /></Link>
        {showInquiries && (
          <Link href="/tg/inquiries" className={row}>
            <MessageCircleQuestion className="size-5 text-tg-burgundy" />
            <span className="flex-1">{t("tg.me.inquiries")}</span>
            <UnreadBadge count={unread} />
            <ChevronRight className="size-4 text-tg-muted" />
          </Link>
        )}
        <Link href="/tg/safety" className={row}><ShieldCheck className="size-5 text-tg-success" /> <span className="flex-1">{t("tg.me.safety")}</span><ChevronRight className="size-4 text-tg-muted" /></Link>
        <div className={row}>
          <Globe className="size-5 text-tg-burgundy" />
          <span className="flex-1">{t("settings.language")}</span>
          <div className="flex gap-1.5">
            <TgChip active={locale === "en"} onClick={() => { setLocale("en"); haptic("select"); }}>English</TgChip>
            <TgChip active={locale === "am"} onClick={() => { setLocale("am"); haptic("select"); }}>አማርኛ</TgChip>
          </div>
        </div>
        {link.linked && (
          <div className={row}>
            <div className="flex-1">
              <label htmlFor="tg-notif">{t("settings.notifications")}</label>
              <p className="text-xs text-tg-muted">{t("tg.me.notificationsHint")}</p>
            </div>
            <TgSwitch id="tg-notif" label={t("settings.notifications")} checked={link.linked.notifications} onChange={(v) => updateTg({ notifications: v }).then(() => haptic("select"))} />
          </div>
        )}
      </TgCard>

      <Preferences />

      <TgCard className="mt-4 divide-y divide-tg-line p-0">
        {link.linked && (
          <button className={row} onClick={() => setSheet("unlink")}><Unlink className="size-5 text-tg-muted" /> <span className="flex-1">{t("link.unlinkButton")}</span></button>
        )}
        <button className={row} onClick={() => void signOut().then(() => webApp?.close())}><LogOut className="size-5 text-tg-muted" /> <span className="flex-1">{t("settings.signOut")}</span></button>
        <button className={`${row} text-tg-error`} onClick={() => setSheet("close")}><Trash2 className="size-5" /> <span className="flex-1">{t("settings.deleteAccount")}</span></button>
      </TgCard>

      <TgSheet open={sheet === "unlink"} onOpenChange={(o) => !o && setSheet(null)} title={t("link.unlinkButton")} description={t("tg.me.unlinkHint")}>
        <TgButton
          variant="danger"
          size="lg"
          className="w-full"
          loading={busy}
          onClick={async () => {
            setBusy(true);
            try {
              await unlink({});
              toast.success(t("link.unlinked"));
              await signOut().catch(() => {});
              webApp?.close();
            } catch (e) {
              toast.error(errorMessage(e));
            } finally {
              setBusy(false);
            }
          }}
        >
          <Unlink /> {t("link.unlinkButton")}
        </TgButton>
      </TgSheet>

      <TgSheet open={sheet === "close"} onOpenChange={(o) => !o && !busy && setSheet(null)} title={t("settings.deleteAccount")} description={t("settings.deleteAccountHint")}>
        <TgLabel htmlFor="tg-close">{t("settings.deleteAccountConfirm")}</TgLabel>
        <TgInput id="tg-close" value={confirmText} onChange={(e) => setConfirmText(e.target.value)} placeholder="CLOSE" autoCapitalize="characters" />
        <TgButton
          variant="danger"
          size="lg"
          className="mt-4 w-full"
          disabled={confirmText !== "CLOSE"}
          loading={busy}
          onClick={async () => {
            setBusy(true);
            try {
              await close({ confirm: "CLOSE" });
              toast.success(t("tg.me.closed"));
              await signOut().catch(() => {});
              webApp?.close();
            } catch (e) {
              toast.error(errorMessage(e));
              setBusy(false);
            }
          }}
        >
          <Trash2 /> {t("settings.deleteAccount")}
        </TgButton>
      </TgSheet>
    </>
  );
}

function Preferences() {
  const { t, haptic } = useTelegram();
  const prefs = useQuery(api.preferences.mine, {});
  const options = useQuery(api.profiles.filterOptions, {});
  const save = useMutation(api.preferences.update);
  const [state, setState] = useState({ city: "", minAge: "", maxAge: "", interests: [] as string[], intentions: [] as string[], languages: [] as string[] });
  const [loaded, setLoaded] = useState(false);

  useEffect(() => {
    if (prefs === undefined || loaded) return;
    setState({
      city: prefs?.city ?? "",
      minAge: prefs?.minAge ? String(prefs.minAge) : "",
      maxAge: prefs?.maxAge ? String(prefs.maxAge) : "",
      interests: prefs?.interests ?? [],
      intentions: prefs?.intentions ?? [],
      languages: prefs?.languages ?? [],
    });
    setLoaded(true);
  }, [prefs, loaded]);

  const toggle = (key: "interests" | "intentions" | "languages", v: string) =>
    setState((s) => ({ ...s, [key]: s[key].includes(v) ? s[key].filter((x) => x !== v) : [...s[key], v] }));

  return (
    <TgCard id="preferences" className="mt-4 scroll-mt-20 space-y-4 p-5">
      <div>
        <TgEyebrow>{t("tg.prefs.title")}</TgEyebrow>
        <p className="mt-1 text-xs leading-relaxed text-tg-muted">{t("tg.prefs.hint")}</p>
      </div>
      {options && options.cities.length > 0 && (
        <div>
          <TgLabel>{t("discover.filterCity")}</TgLabel>
          <div className="no-scrollbar -mx-5 flex gap-2 overflow-x-auto px-5">
            {["", ...options.cities].map((c) => <TgChip key={c || "any"} active={state.city === c} onClick={() => setState((s) => ({ ...s, city: c }))}>{c || t("discover.anyCity")}</TgChip>)}
          </div>
        </div>
      )}
      <div>
        <TgLabel>{t("discover.filterAge")}</TgLabel>
        <div className="flex items-center gap-2">
          <TgInput type="number" inputMode="numeric" min={MIN_AGE} max={99} placeholder={String(MIN_AGE)} aria-label={t("tg.discover.minAge")} value={state.minAge} onChange={(e) => setState((s) => ({ ...s, minAge: e.target.value }))} />
          <span className="text-tg-muted">–</span>
          <TgInput type="number" inputMode="numeric" min={MIN_AGE} max={99} placeholder={t("tg.discover.maxAge")} aria-label={t("tg.discover.maxAge")} value={state.maxAge} onChange={(e) => setState((s) => ({ ...s, maxAge: e.target.value }))} />
        </div>
      </div>
      {([["interests", "tg.discover.interests", options?.interests], ["intentions", "discover.filterIntention", options?.datingIntentions], ["languages", "tg.discover.languages", options?.languages]] as const).map(([key, label, values]) =>
        values && values.length ? (
          <div key={key}>
            <TgLabel>{t(label)}</TgLabel>
            <div className="flex flex-wrap gap-2">{values.slice(0, 24).map((v) => <TgChip key={v} active={state[key].includes(v)} onClick={() => toggle(key, v)}>{v}</TgChip>)}</div>
          </div>
        ) : null,
      )}
      <TgButton
        className="w-full"
        onClick={() =>
          save({
            city: state.city,
            minAge: state.minAge ? Number(state.minAge) : undefined,
            maxAge: state.maxAge ? Number(state.maxAge) : undefined,
            interests: state.interests,
            intentions: state.intentions,
            languages: state.languages,
          })
            .then(() => {
              haptic("success");
              toast.success(t("tg.prefs.saved"));
            })
            .catch((e) => toast.error(errorMessage(e)))
        }
      >
        {t("common.save")}
      </TgButton>
    </TgCard>
  );
}
