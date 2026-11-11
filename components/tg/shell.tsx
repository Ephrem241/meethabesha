"use client";

import { useAuthActions } from "@convex-dev/auth/react";
import { useConvexAuth, useMutation, useQuery } from "convex/react";
import { motion } from "framer-motion";
import { Layers, LayoutGrid, ShieldCheck, Sparkles, Unlock, UserRound } from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { LogoMark } from "@/components/site/logo";
import { api } from "@/convex/_generated/api";
import { errorMessage, parseError } from "@/lib/errors";
import { siteConfig } from "@/lib/site";
import { cn } from "@/lib/utils";
import { TgAuthScreen } from "./auth-screen";
import { TelegramProvider, useTelegram } from "./telegram-provider";
import { TgButton, TgNotice } from "./ui";

/**
 * Mini App shell. Order of checks (all decided on the server):
 *  1. Inside Telegram: sign in with the Telegram credentials provider
 *     (initData verified server-side). Unlinked: password sign-in, then link.
 *  2. A signed-in session must belong to the Telegram user who opened the app
 *     (telegram.linking.miniAppIdentity); otherwise it is signed out.
 *  3. The account must have confirmed it is 21 or older.
 */
export function TgShell({ children }: { children: ReactNode }) {
  return (
    <TelegramProvider>
      <div className="tg-app min-h-dvh bg-tg-bg text-tg-ink antialiased">
        <Gate>{children}</Gate>
      </div>
    </TelegramProvider>
  );
}

function Splash() {
  const { t } = useTelegram();
  return (
    <div className="grid min-h-dvh place-items-center px-6" aria-busy="true">
      <div className="flex flex-col items-center gap-4 text-center">
        <motion.div initial={{ scale: 0.85, opacity: 0 }} animate={{ scale: 1, opacity: 1 }} transition={{ duration: 0.5 }}>
          <LogoMark className="size-14" />
        </motion.div>
        <p className="text-sm text-tg-muted">{t("tg.splash")}</p>
      </div>
    </div>
  );
}

function Centered({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div className="tg-safe-top mx-auto grid min-h-dvh max-w-md place-items-center px-6">
      <div className="w-full text-center">
        <LogoMark className="mx-auto mb-6 size-12" />
        <h1 className="font-display text-3xl">{title}</h1>
        <div className="mt-4 space-y-4 text-sm leading-relaxed text-tg-muted">{children}</div>
      </div>
    </div>
  );
}

function Gate({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  const tg = useTelegram();
  const { t } = tg;
  const { isAuthenticated, isLoading } = useConvexAuth();
  const { signIn, signOut } = useAuthActions();
  const [attempted, setAttempted] = useState(false);
  const [signingIn, setSigningIn] = useState(false);
  const [linkError, setLinkError] = useState<string | null>(null);
  const linking = useRef(false);
  const identity = useQuery(api.telegram.linking.miniAppIdentity, isAuthenticated && tg.initData ? { initData: tg.initData } : "skip");
  const viewer = useQuery(api.users.viewer, isAuthenticated ? {} : "skip");
  const config = useQuery(api.telegram.linking.publicConfig, {});
  const link = useMutation(api.telegram.linking.linkFromMiniApp);
  const confirmAdult = useMutation(api.users.confirmAdult);
  const isWelcome = pathname === "/tg";

  // 1. Silent Telegram sign-in (only when signed out: a failed attempt clears tokens).
  useEffect(() => {
    if (!tg.ready || !tg.inTelegram || isLoading || isAuthenticated || attempted) return;
    setAttempted(true);
    setSigningIn(true);
    signIn("telegram", { initData: tg.initData })
      .catch(() => null)
      .finally(() => setSigningIn(false));
  }, [tg.ready, tg.inTelegram, tg.initData, isLoading, isAuthenticated, attempted, signIn]);

  // 2. Session must match the Telegram user; link a password session that isn't linked yet.
  useEffect(() => {
    if (!identity) return;
    if (identity.status === "mismatch" || identity.status === "signedOut") {
      void signOut().then(() => setAttempted(false));
    } else if (identity.status === "unlinked" && !linking.current) {
      linking.current = true;
      link({ initData: tg.initData })
        .then(() => tg.haptic("success"))
        .catch((e) => {
          const { code } = parseError(e);
          setLinkError(code === "TELEGRAM_TAKEN" || code === "USER_TAKEN" ? errorMessage(e) : t("tg.auth.linkFailed"));
        })
        .finally(() => {
          linking.current = false;
        });
    }
  }, [identity, link, signOut, tg, t]);

  if (isWelcome) return <>{children}</>;
  if (!tg.ready || isLoading || signingIn) return <Splash />;

  // Outside Telegram: allow a signed-in browser session (preview), otherwise point to the bot.
  if (!tg.inTelegram) {
    if (isAuthenticated && viewer) return <Frame preview>{children}</Frame>;
    if (isAuthenticated) return <Splash />;
    const bot = config?.botUsername;
    return (
      <Centered title={t("app.name")}>
        <p>{t("tg.auth.openInTelegram")}</p>
        <div className="flex flex-col gap-2 pt-2">
          {bot && (
            <TgButton asChild size="lg">
              <a href={`https://t.me/${bot}`}>{t("tg.auth.openBot")}</a>
            </TgButton>
          )}
          <TgButton asChild variant="outline" size="lg">
            <Link href="/login?next=/tg/discover">{t("tg.auth.signIn")}</Link>
          </TgButton>
        </div>
      </Centered>
    );
  }

  if (!isAuthenticated) return <TgAuthScreen />;
  if (identity === undefined || viewer === undefined) return <Splash />;
  if (identity.status === "invalid") {
    return (
      <Centered title={t("app.name")}>
        <p>{t("tg.auth.reopen")}</p>
        <TgButton size="lg" className="w-full" onClick={() => tg.webApp?.close()}>{t("common.close")}</TgButton>
      </Centered>
    );
  }
  if (linkError) {
    return (
      <Centered title={t("tg.auth.linkFailed")}>
        <TgNotice tone="error">{linkError}</TgNotice>
        <TgButton variant="outline" size="lg" className="w-full" onClick={() => void signOut().then(() => { setLinkError(null); setAttempted(true); })}>
          {t("settings.signOut")}
        </TgButton>
      </Centered>
    );
  }
  if (identity.status !== "match") return <Splash />;
  if (!viewer?.adultConfirmed) {
    return (
      <Centered title={t("tg.adult.title")}>
        <p>{t("adult.required")}</p>
        <TgButton size="lg" className="w-full" onClick={() => confirmAdult({ confirm: true }).then(() => tg.haptic("success"))}>
          {t("adult.confirmButton")}
        </TgButton>
      </Centered>
    );
  }
  return <Frame>{children}</Frame>;
}

const TABS = [
  { href: "/tg/discover", key: "tg.nav.discover", icon: LayoutGrid },
  { href: "/tg/swipe", key: "tg.nav.swipe", icon: Layers },
  { href: "/tg/assistant", key: "tg.nav.ai", icon: Sparkles },
  { href: "/tg/unlocks", key: "tg.nav.unlocks", icon: Unlock },
  { href: "/tg/me", key: "tg.nav.me", icon: UserRound },
] as const;

function Frame({ children, preview }: { children: ReactNode; preview?: boolean }) {
  const pathname = usePathname();
  const { t, haptic } = useTelegram();
  return (
    <div className="flex min-h-dvh flex-col">
      {preview && (
        <p className="bg-tg-gold/15 px-4 py-2 text-center text-xs text-tg-ink-2">
          <ShieldCheck className="mr-1 inline size-3.5" aria-hidden />
          {t("tg.auth.browserPreview")}
        </p>
      )}
      <main className="tg-safe-top mx-auto w-full max-w-xl flex-1 px-4 pb-28 pt-4">{children}</main>
      <nav aria-label={siteConfig.name} className="tg-safe-bottom fixed inset-x-0 bottom-0 z-40 border-t border-tg-line bg-tg-bg/90 backdrop-blur-xl">
        <ul className="mx-auto grid max-w-xl grid-cols-5">
          {TABS.map(({ href, key, icon: Icon }) => {
            const active = pathname.startsWith(href) || (href === "/tg/me" && (pathname.startsWith("/tg/safety") || pathname.startsWith("/tg/inquiries"))) || (href === "/tg/discover" && pathname.startsWith("/tg/profile"));
            return (
              <li key={href}>
                <Link
                  href={href}
                  onClick={() => haptic("select")}
                  aria-current={active ? "page" : undefined}
                  className={cn("flex flex-col items-center gap-1 py-2.5 text-[11px] font-medium transition", active ? "text-tg-burgundy" : "text-tg-muted")}
                >
                  <span className={cn("grid h-7 w-12 place-items-center rounded-full transition", active && "bg-tg-burgundy/10")}>
                    <Icon className="size-[19px]" aria-hidden />
                  </span>
                  {t(key)}
                </Link>
              </li>
            );
          })}
        </ul>
      </nav>
    </div>
  );
}

