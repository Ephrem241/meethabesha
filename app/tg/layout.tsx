import type { Metadata, Viewport } from "next";
import Script from "next/script";
import { TgShell } from "@/components/tg/shell";
import { siteConfig } from "@/lib/site";

export const metadata: Metadata = {
  title: { default: siteConfig.name, template: `%s · ${siteConfig.name}` },
  robots: { index: false, follow: false },
};

export const viewport: Viewport = {
  themeColor: "#fbf6ee",
  width: "device-width",
  initialScale: 1,
  maximumScale: 1,
  viewportFit: "cover",
  colorScheme: "light dark",
};

/** Telegram Mini App (opened from the bot). Framing is limited to Telegram in next.config.ts. */
export default function TelegramLayout({ children }: { children: React.ReactNode }) {
  return (
    <>
      <Script src="https://telegram.org/js/telegram-web-app.js" strategy="afterInteractive" />
      <TgShell>{children}</TgShell>
    </>
  );
}
