import type { Metadata } from "next";
import { OfflineRetry } from "./retry";

export const metadata: Metadata = { title: "You're offline", robots: { index: false } };
export const dynamic = "force-static";

/** Shown by the service worker when a page can't load without a connection. Contains no personal data. */
export default function OfflinePage() {
  return (
    <main className="relative grid min-h-dvh place-items-center overflow-hidden bg-midnight px-6 pb-[env(safe-area-inset-bottom)] pt-[env(safe-area-inset-top)] text-center">
      <div className="pointer-events-none absolute -top-32 left-1/2 size-80 -translate-x-1/2 rounded-full bg-rose/20 blur-3xl" aria-hidden />
      <div className="relative max-w-sm">
        <div className="mx-auto mb-6 grid size-16 place-items-center rounded-2xl bg-gradient-to-br from-rose/25 to-gold/10 ring-1 ring-gold/25">
          <svg viewBox="0 0 24 24" className="size-7 text-gold" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden>
            <path d="M2 8.8a15 15 0 0 1 20 0M5.5 12.3a10 10 0 0 1 13 0M9 15.8a5 5 0 0 1 6 0M12 19.3h.01" strokeLinecap="round" />
            <path d="M3 3l18 18" strokeLinecap="round" />
          </svg>
        </div>
        <p className="eyebrow mb-3">No connection</p>
        <h1 className="font-display text-3xl">You&apos;re offline</h1>
        <p className="mt-3 leading-relaxed text-muted">
          Profiles and messages need a connection, so nothing private is stored on this device. Check your signal and try again.
        </p>
        <OfflineRetry />
      </div>
    </main>
  );
}
