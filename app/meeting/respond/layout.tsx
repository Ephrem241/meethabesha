import type { Metadata } from "next";

/**
 * The private owner response page lives outside the member site: no header,
 * navigation, footer or install prompt. It is never indexed or cached, and
 * sends no referrer (see the headers for /meeting in next.config.ts).
 */
export const metadata: Metadata = {
  title: "Meeting request",
  robots: { index: false, follow: false, nocache: true, googleBot: { index: false, follow: false } },
  referrer: "no-referrer",
};

export default function MeetingRespondLayout({ children }: { children: React.ReactNode }) {
  return (
    <main id="main" className="relative min-h-dvh overflow-hidden px-4 pb-[calc(2rem+env(safe-area-inset-bottom))] pt-[calc(1.5rem+env(safe-area-inset-top))] sm:px-6">
      <div className="pointer-events-none absolute inset-x-0 top-0 h-96 bg-[radial-gradient(ellipse_60%_100%_at_50%_0%,rgba(200,45,105,0.16),transparent_70%)]" aria-hidden />
      <div className="relative mx-auto w-full max-w-lg">{children}</div>
    </main>
  );
}
