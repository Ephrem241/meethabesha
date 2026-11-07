"use client";

import { motion } from "framer-motion";
import { BadgeCheck, EyeOff, RefreshCw } from "lucide-react";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { LogoMark } from "@/components/site/logo";
import { useTelegram } from "@/components/tg/telegram-provider";
import { TgButton, TgEyebrow } from "@/components/tg/ui";

const SEEN_KEY = "tg-welcome-seen";

/** 1. Welcome: shown on first open, then skipped. */
export default function TgWelcome() {
  const { t, setLocale, locale, haptic } = useTelegram();
  const router = useRouter();
  const [show, setShow] = useState(false);

  useEffect(() => {
    let seen = false;
    try {
      seen = localStorage.getItem(SEEN_KEY) === "1";
    } catch {
      // storage unavailable: show the welcome
    }
    if (seen) router.replace("/tg/discover");
    else setShow(true);
  }, [router]);

  const start = () => {
    try {
      localStorage.setItem(SEEN_KEY, "1");
    } catch {
      // ignore
    }
    haptic("medium");
    router.push("/tg/discover");
  };

  if (!show) return null;
  const points = [
    { icon: BadgeCheck, text: t("tg.welcome.point1") },
    { icon: EyeOff, text: t("tg.welcome.point2") },
    { icon: RefreshCw, text: t("tg.welcome.point3") },
  ];
  return (
    <div className="tg-safe-top tg-safe-bottom relative mx-auto flex min-h-dvh max-w-md flex-col overflow-hidden px-6">
      <div className="pointer-events-none absolute -right-24 -top-24 size-72 rounded-full bg-tg-burgundy/15 blur-3xl" aria-hidden />
      <div className="pointer-events-none absolute -left-24 top-1/3 size-64 rounded-full bg-tg-gold/15 blur-3xl" aria-hidden />
      <div className="relative flex justify-end pt-4">
        <div className="flex rounded-full bg-tg-surface p-1 text-xs ring-1 ring-tg-line">
          {(["en", "am"] as const).map((l) => (
            <button key={l} onClick={() => setLocale(l)} aria-pressed={locale === l} className={locale === l ? "rounded-full bg-tg-burgundy px-3 py-1 text-tg-on-accent" : "px-3 py-1 text-tg-muted"}>
              {l === "en" ? "English" : "አማርኛ"}
            </button>
          ))}
        </div>
      </div>
      <motion.div initial={{ opacity: 0, y: 16 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.6, ease: [0.22, 1, 0.36, 1] }} className="relative flex flex-1 flex-col justify-center py-10">
        <LogoMark className="size-16" />
        <TgEyebrow className="mt-8">{t("app.tagline")}</TgEyebrow>
        <h1 className="mt-3 font-display text-[2.6rem] leading-[1.05]">{t("welcome.title")}</h1>
        <ul className="mt-8 space-y-3.5">
          {points.map(({ icon: Icon, text }, i) => (
            <motion.li key={text} initial={{ opacity: 0, x: -10 }} animate={{ opacity: 1, x: 0 }} transition={{ delay: 0.2 + i * 0.1 }} className="flex items-center gap-3">
              <span className="grid size-10 shrink-0 place-items-center rounded-2xl bg-tg-surface text-tg-burgundy shadow-tg ring-1 ring-tg-line"><Icon className="size-[18px]" /></span>
              <span className="text-[15px] text-tg-ink-2">{text}</span>
            </motion.li>
          ))}
        </ul>
      </motion.div>
      <div className="relative pb-8">
        <TgButton size="lg" className="w-full" onClick={start}>{t("tg.welcome.start")}</TgButton>
        <p className="mt-3 text-center text-xs text-tg-muted">{t("welcome.adultNotice")}</p>
      </div>
    </div>
  );
}
