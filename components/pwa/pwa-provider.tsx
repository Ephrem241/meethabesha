"use client";

import { AnimatePresence, m } from "framer-motion";
import { Download, X } from "lucide-react";
import { useEffect, useState, useSyncExternalStore } from "react";
import { toast } from "sonner";
import { LogoMark } from "@/components/site/logo";
import { Button } from "@/components/ui/button";
import { canInstall, captureInstallPrompt, clearInstallPrompt, inTelegramWebview, isStandalone, onInstallChange, promptInstall } from "@/lib/pwa";
import { siteConfig } from "@/lib/site";

const DISMISS_KEY = "pwa-install-dismissed";
/** How long "Not now" hides the install sheet. */
const DISMISS_MS = 14 * 86_400_000;
/** Seconds on the site before the sheet appears, so it doesn't cover the first screen. */
const SHOW_AFTER_MS = 8000;

function read(key: string) {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}
function write(key: string, value: string) {
  try {
    localStorage.setItem(key, value);
  } catch {
    // storage unavailable: preference isn't remembered
  }
}

/** Reactive "is the install prompt available" flag. */
export function useCanInstall() {
  return useSyncExternalStore(onInstallChange, canInstall, () => false);
}

/**
 * Registers the service worker (production only, never in the Telegram Mini
 * App), announces new versions, and offers installation when the browser
 * allows it (Chrome, Edge, Samsung Internet). Capturing the browser's install
 * event hides Chrome's own install bar, so this sheet must show on the first
 * visit too, or Android users are never offered the app. Mounted in the
 * public site layout only.
 */
export function PwaProvider() {
  const installable = useCanInstall();
  const [showSheet, setShowSheet] = useState(false);

  useEffect(() => {
    if (inTelegramWebview()) return;
    document.documentElement.dataset.standalone = isStandalone() ? "true" : "false";

    const onPrompt = (e: Event) => captureInstallPrompt(e);
    const onInstalled = () => {
      clearInstallPrompt();
      setShowSheet(false);
      toast.success(`${siteConfig.name} is installed on your home screen.`);
    };
    window.addEventListener("beforeinstallprompt", onPrompt);
    window.addEventListener("appinstalled", onInstalled);

    let cleanupSw = () => {};
    if (process.env.NODE_ENV === "production" && "serviceWorker" in navigator) {
      cleanupSw = registerServiceWorker();
    }
    return () => {
      window.removeEventListener("beforeinstallprompt", onPrompt);
      window.removeEventListener("appinstalled", onInstalled);
      cleanupSw();
    };
  }, []);

  // Offer installation a few seconds in, unless "Not now" was chosen recently.
  useEffect(() => {
    if (!installable || isStandalone()) return;
    const dismissed = Number(read(DISMISS_KEY) ?? "0");
    if (Date.now() - dismissed < DISMISS_MS) return;
    const id = setTimeout(() => setShowSheet(true), SHOW_AFTER_MS);
    return () => clearTimeout(id);
  }, [installable]);

  const dismiss = () => {
    write(DISMISS_KEY, String(Date.now()));
    setShowSheet(false);
  };

  return (
    <AnimatePresence>
      {showSheet && installable && (
        <m.div
          role="dialog"
          aria-label={`Install ${siteConfig.name}`}
          initial={{ y: 40, opacity: 0 }}
          animate={{ y: 0, opacity: 1 }}
          exit={{ y: 40, opacity: 0 }}
          transition={{ type: "spring", stiffness: 380, damping: 32 }}
          className="fixed inset-x-3 bottom-[calc(var(--nav-h)+env(safe-area-inset-bottom)+0.75rem)] z-50 mx-auto max-w-md rounded-[1.4rem] border border-gold/20 bg-plum-2/95 p-4 shadow-lift backdrop-blur-xl md:bottom-6"
        >
          <div className="flex items-start gap-3">
            <LogoMark className="size-11 shrink-0" />
            <div className="min-w-0 flex-1">
              <p className="font-display text-lg leading-tight">Install {siteConfig.name}</p>
              <p className="mt-0.5 text-sm text-muted">Open it from your home screen like an app. Faster, full-screen and private.</p>
            </div>
            <button type="button" onClick={dismiss} className="-m-1 grid size-10 shrink-0 place-items-center rounded-full text-muted hover:text-ivory" aria-label="Not now">
              <X className="size-4" />
            </button>
          </div>
          <div className="mt-3 flex gap-2">
            <Button variant="secondary" className="flex-1" onClick={dismiss}>
              Not now
            </Button>
            <Button
              className="flex-1"
              onClick={async () => {
                const ok = await promptInstall();
                if (!ok) dismiss();
                else setShowSheet(false);
              }}
            >
              <Download /> Install
            </Button>
          </div>
        </m.div>
      )}
    </AnimatePresence>
  );
}

function registerServiceWorker() {
  let reloading = false;
  const onController = () => {
    if (reloading) return;
    reloading = true;
    window.location.reload();
  };
  navigator.serviceWorker.addEventListener("controllerchange", onController);

  const announce = (worker: ServiceWorker) => {
    toast("A new version is available", {
      duration: Infinity,
      action: { label: "Reload", onClick: () => worker.postMessage({ type: "SKIP_WAITING" }) },
    });
  };

  let timer: ReturnType<typeof setInterval> | undefined;
  let onVisible = () => {};
  navigator.serviceWorker
    .register("/sw.js", { scope: "/", updateViaCache: "none" })
    .then((reg) => {
      // Only announce updates, not the first install.
      if (reg.waiting && navigator.serviceWorker.controller) announce(reg.waiting);
      reg.addEventListener("updatefound", () => {
        const w = reg.installing;
        w?.addEventListener("statechange", () => {
          if (w.state === "installed" && navigator.serviceWorker.controller) announce(w);
        });
      });
      // Long-lived standalone sessions: look for a new version hourly and when the app comes back.
      timer = setInterval(() => reg.update().catch(() => {}), 60 * 60 * 1000);
      onVisible = () => {
        if (document.visibilityState === "visible") reg.update().catch(() => {});
      };
      document.addEventListener("visibilitychange", onVisible);
    })
    .catch(() => {
      // Registration failure leaves the site working as a normal website.
    });

  return () => {
    navigator.serviceWorker.removeEventListener("controllerchange", onController);
    if (timer) clearInterval(timer);
    document.removeEventListener("visibilitychange", onVisible);
  };
}
