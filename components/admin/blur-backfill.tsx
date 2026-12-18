"use client";

import { useMutation, useQuery } from "@/lib/rpc/react";
import { CheckCircle2, Loader2, RefreshCcw, ScanFace, ShieldAlert } from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/ui/dialog";
import { api } from "@/convex/_generated/api";
import { errorMessage } from "@/lib/errors";

/**
 * Status of the server face blur across all profiles: what's processing, what's
 * quarantined for review (hidden from customers), and a server-side
 * "Reprocess all" (no need to keep the page open).
 */
export function PhotoProcessingBanner({ canWrite }: { canWrite: boolean }) {
  const summary = useQuery(api.adminProfiles.processingSummary, {});
  const reprocessAll = useMutation(api.adminProfiles.reprocessAll);
  const [confirm, setConfirm] = useState(false);
  const [busy, setBusy] = useState(false);
  if (!summary) return null;
  const { counts, quarantined } = summary;
  const total = counts.live + counts.processing + counts.needs_review + counts.failed;
  if (total === 0) return null;
  const byProfile = new Map<string, { profileId: string; displayName: string; count: number }>();
  for (const q of quarantined) {
    const m = byProfile.get(q.profileId) ?? { profileId: q.profileId, displayName: q.displayName, count: 0 };
    m.count++;
    byProfile.set(q.profileId, m);
  }
  const quarantinedCount = counts.needs_review + counts.failed;

  return (
    <div className="mb-4 space-y-3">
      <div className="flex flex-col gap-3 rounded-2xl bg-ivory/5 p-4 text-sm ring-1 ring-line sm:flex-row sm:items-center sm:justify-between">
        <p className="flex items-start gap-2 text-muted">
          <ScanFace className="mt-0.5 size-4 shrink-0 text-gold" />
          <span>
            Faces are blurred on the server for every photo; visitors see the blurred version, members see originals of the profiles their plan includes.{" "}
            <span className="inline-flex flex-wrap gap-x-3 text-ivory/85">
              <span className="inline-flex items-center gap-1"><CheckCircle2 className="size-3.5 text-success" /> {counts.live} live</span>
              {counts.processing > 0 && <span className="inline-flex items-center gap-1"><Loader2 className="size-3.5 animate-spin text-gold" /> {counts.processing} processing</span>}
              {quarantinedCount > 0 && <span className="inline-flex items-center gap-1 text-error"><ShieldAlert className="size-3.5" /> {quarantinedCount} need review</span>}
              {counts.outdated > 0 && <span className="text-gold">{counts.outdated} queued for the latest blur</span>}
            </span>
          </span>
        </p>
        {canWrite && (
          <Button size="sm" variant="secondary" onClick={() => setConfirm(true)} loading={busy} className="shrink-0"><RefreshCcw /> Reprocess all</Button>
        )}
      </div>
      {quarantinedCount > 0 && (
        <div className="rounded-2xl bg-error/10 p-4 text-sm text-error ring-1 ring-error/30">
          <p className="flex items-start gap-2">
            <ShieldAlert className="mt-0.5 size-4 shrink-0" />
            These photos are hidden from customers because no face was found automatically or processing failed. Open each profile and use “Place” to mark the heads, or “Blur all”.
          </p>
          <ul className="mt-2 flex flex-wrap gap-2">
            {[...byProfile.values()].map((m) => (
              <li key={m.profileId}>
                <Link href={`/admin/profiles/${m.profileId}`} className="rounded-full bg-black/30 px-2.5 py-1 text-ivory hover:underline">{m.displayName} ({m.count})</Link>
              </li>
            ))}
          </ul>
        </div>
      )}
      <ConfirmDialog
        open={confirm}
        onOpenChange={setConfirm}
        title="Reprocess every photo?"
        description="The server re-makes every customer photo from its original, a few at a time; photos stay live meanwhile. Hand-placed and whole-photo blurs are kept. Any photo where no face is found is hidden until you review it."
        confirmLabel="Reprocess all"
        loading={busy}
        onConfirm={async () => {
          setBusy(true);
          try {
            const n = await reprocessAll({});
            toast.success(`Reprocessing ${n} photo${n === 1 ? "" : "s"} on the server.`);
            setConfirm(false);
          } catch (err) {
            toast.error(errorMessage(err));
          } finally {
            setBusy(false);
          }
        }}
      />
    </div>
  );
}
