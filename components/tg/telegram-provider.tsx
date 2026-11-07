"use client";

import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from "react";
import { isLocale, localeFromLanguageCode, t as translate, type Locale, type MessageKey } from "@/convex/lib/i18n";
import { siteConfig } from "@/lib/site";

/** The subset of Telegram.WebApp (https://core.telegram.org/bots/webapps) the Mini App uses. */
export type TelegramWebApp = {
  initData: string;
  initDataUnsafe: { user?: { id: number; first_name?: string; username?: string; language_code?: string }; start_param?: string };
  colorScheme: "light" | "dark";
  platform: string;
  version: string;
  ready(): void;
  expand(): void;
  close(): void;
  isVersionAtLeast?(v: string): boolean;
  setHeaderColor?(c: string): void;
  setBackgroundColor?(c: string): void;
  setBottomBarColor?(c: string): void;
  disableVerticalSwipes?(): void;
  onEvent(e: string, cb: () => void): void;
  offEvent(e: string, cb: () => void): void;
  BackButton?: { show(): void; hide(): void; onClick(cb: () => void): void; offClick(cb: () => void): void };
  HapticFeedback?: {
    impactOccurred(style: "light" | "medium" | "heavy" | "rigid" | "soft"): void;
    notificationOccurred(type: "error" | "success" | "warning"): void;
    selectionChanged(): void;
  };
  openInvoice?(url: string, cb?: (status: "paid" | "cancelled" | "failed" | "pending") => void): void;
  openLink?(url: string, opts?: { try_instant_view?: boolean }): void;
  openTelegramLink?(url: string): void;
};

declare global {
  interface Window {
    Telegram?: { WebApp?: TelegramWebApp };
  }
}

type Ctx = {
  ready: boolean;
  webApp: TelegramWebApp | null;
  /** Raw, signed initData. Only the server can trust it (it verifies the HMAC). */
  initData: string;
  inTelegram: boolean;
  scheme: "light" | "dark";
  locale: Locale;
  setLocale: (l: Locale) => void;
  t: (key: MessageKey, vars?: Record<string, string | number>) => string;
  haptic: (kind?: "light" | "medium" | "success" | "error" | "select") => void;
  openLink: (url: string) => void;
};

const TelegramContext = createContext<Ctx | null>(null);
const LOCALE_KEY = "tg-locale";

function storedLocale(): Locale | null {
  try {
    const v = localStorage.getItem(LOCALE_KEY);
    return isLocale(v) ? v : null;
  } catch {
    return null;
  }
}

export function TelegramProvider({ children }: { children: ReactNode }) {
  const [webApp, setWebApp] = useState<TelegramWebApp | null>(null);
  const [ready, setReady] = useState(false);
  const [scheme, setScheme] = useState<"light" | "dark">("light");
  const [locale, setLocaleState] = useState<Locale>("en");

  // Wait for telegram-web-app.js (loaded by the layout). Outside Telegram it never provides initData.
  useEffect(() => {
    let tries = 0;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const check = () => {
      const app = window.Telegram?.WebApp;
      if (app) {
        setWebApp(app);
        setReady(true);
        return;
      }
      if (++tries > 30) return setReady(true); // ~3 s: not inside Telegram
      timer = setTimeout(check, 100);
    };
    check();
    return () => clearTimeout(timer);
  }, []);

  // Theme: mark <html> so tokens apply to portals too, follow Telegram's light/dark scheme.
  useEffect(() => {
    const root = document.documentElement;
    root.dataset.app = "tg";
    const apply = () => {
      const s = webApp?.colorScheme === "dark" ? "dark" : "light";
      setScheme(s);
      root.dataset.scheme = s;
      const bg = getComputedStyle(root).getPropertyValue("--tg-bg").trim() || (s === "dark" ? "#170a0e" : "#fbf6ee");
      try {
        webApp?.setHeaderColor?.(bg);
        webApp?.setBackgroundColor?.(bg);
        webApp?.setBottomBarColor?.(bg);
      } catch {
        // older clients
      }
    };
    apply();
    if (webApp) {
      webApp.ready();
      webApp.expand();
      try {
        webApp.disableVerticalSwipes?.();
      } catch {
        // not supported
      }
      webApp.onEvent("themeChanged", apply);
    }
    return () => {
      webApp?.offEvent("themeChanged", apply);
      delete root.dataset.app;
      delete root.dataset.scheme;
    };
  }, [webApp]);

  useEffect(() => {
    setLocaleState(storedLocale() ?? localeFromLanguageCode(webApp?.initDataUnsafe.user?.language_code));
  }, [webApp]);

  useEffect(() => {
    document.documentElement.lang = locale === "am" ? "am" : "en";
  }, [locale]);

  const setLocale = useCallback((l: Locale) => {
    setLocaleState(l);
    try {
      localStorage.setItem(LOCALE_KEY, l);
    } catch {
      // private mode
    }
  }, []);

  const value = useMemo<Ctx>(() => {
    const initData = webApp?.initData ?? "";
    return {
      ready,
      webApp,
      initData,
      inTelegram: !!initData,
      scheme,
      locale,
      setLocale,
      t: (key, vars = {}) => translate(locale, key, { site: siteConfig.name, ...vars }),
      haptic: (kind = "light") => {
        const h = webApp?.HapticFeedback;
        if (!h) return;
        try {
          if (kind === "success" || kind === "error") h.notificationOccurred(kind);
          else if (kind === "select") h.selectionChanged();
          else h.impactOccurred(kind);
        } catch {
          // unsupported client
        }
      },
      openLink: (url) => {
        if (webApp?.openLink) webApp.openLink(url);
        else window.open(url, "_blank", "noopener,noreferrer");
      },
    };
  }, [ready, webApp, scheme, locale, setLocale]);

  return <TelegramContext.Provider value={value}>{children}</TelegramContext.Provider>;
}

export function useTelegram() {
  const ctx = useContext(TelegramContext);
  if (!ctx) throw new Error("useTelegram must be used inside <TelegramProvider>");
  return ctx;
}

/** Shows Telegram's native back button while mounted (nested Mini App screens). */
export function useTelegramBackButton(onBack: (() => void) | null) {
  const { webApp } = useTelegram();
  useEffect(() => {
    const bb = webApp?.BackButton;
    if (!bb || !onBack) return;
    bb.show();
    bb.onClick(onBack);
    return () => {
      bb.offClick(onBack);
      bb.hide();
    };
  }, [webApp, onBack]);
}
