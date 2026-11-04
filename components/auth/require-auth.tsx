"use client";

import { usePathname, useRouter } from "next/navigation";
import { useEffect } from "react";
import { Skeleton } from "@/components/ui/misc";
import { useViewer } from "@/hooks/use-viewer";

/** Client-side redirect for signed-out visitors. Data access is still enforced by the backend. */
export function RequireAuth({ children }: { children: React.ReactNode }) {
  const { viewer, isLoading, isAuthenticated } = useViewer();
  const router = useRouter();
  const pathname = usePathname();
  useEffect(() => {
    // Keep the query string (e.g. /checkout?plan=vvip) so sign-in returns to the same step.
    if (!isLoading && !isAuthenticated) router.replace(`/login?next=${encodeURIComponent(pathname + window.location.search)}`);
  }, [isLoading, isAuthenticated, router, pathname]);
  if (isLoading || !viewer) {
    return (
      <div className="mx-auto max-w-4xl space-y-4 px-4 py-12">
        <Skeleton className="h-10 w-1/3" />
        <Skeleton className="h-40 w-full" />
        <Skeleton className="h-40 w-full" />
      </div>
    );
  }
  if (viewer.status !== "active") {
    return (
      <div className="mx-auto max-w-md px-4 py-24 text-center">
        <h1 className="font-display text-3xl">Account {viewer.status}</h1>
        <p className="mt-3 text-muted">Please contact support if you think this is a mistake.</p>
      </div>
    );
  }
  return <>{children}</>;
}
