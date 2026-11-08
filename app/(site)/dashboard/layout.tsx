import { RequireAuth } from "@/components/auth/require-auth";
import { DashboardNav } from "./dashboard-nav";

export const metadata = { title: "My account", robots: { index: false } };

export default function AccountLayout({ children }: { children: React.ReactNode }) {
  return (
    <RequireAuth>
      <div className="relative">
      <div className="pointer-events-none absolute inset-x-0 top-0 h-72 bg-[radial-gradient(ellipse_60%_100%_at_30%_0%,rgba(200,45,105,0.12),transparent_70%)]" aria-hidden />
      <div className="relative mx-auto max-w-6xl px-4 py-6 sm:px-6 sm:py-10">
        <div className="grid grid-cols-[minmax(0,1fr)] gap-6 lg:grid-cols-[240px_minmax(0,1fr)] lg:gap-10">
          <DashboardNav />
          <div className="min-w-0">{children}</div>
        </div>
      </div>
      </div>
    </RequireAuth>
  );
}
