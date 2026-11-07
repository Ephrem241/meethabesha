import type { Metadata } from "next";
import Link from "next/link";
import { LogoMark } from "@/components/site/logo";

export const metadata: Metadata = { title: "Page not found", robots: { index: false } };

export default function NotFound() {
  return (
    <div className="relative grid min-h-dvh place-items-center overflow-hidden px-4 text-center">
      <div className="pointer-events-none absolute inset-0 bg-[radial-gradient(ellipse_50%_40%_at_50%_30%,rgba(200,45,105,0.18),transparent_70%)]" aria-hidden />
      <div className="relative">
        <LogoMark className="mx-auto size-12" />
        <p className="text-gradient-gold mt-8 font-display text-7xl italic">404</p>
        <h1 className="mt-3 font-display text-4xl">Page not found</h1>
        <p className="mt-3 text-muted">The page you&apos;re looking for doesn&apos;t exist or has moved.</p>
        <Link
          href="/"
          className="mt-8 inline-flex h-11 items-center rounded-full bg-gradient-to-b from-rose-hover to-rose px-6 text-sm font-medium shadow-glow ring-1 ring-white/10 transition hover:brightness-110"
        >
          Go home
        </Link>
      </div>
    </div>
  );
}
