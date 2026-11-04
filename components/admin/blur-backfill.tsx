"use client";

import { useConvex, useMutation, useQuery } from "convex/react";
import { RefreshCcw, ScanFace } from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/ui/dialog";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { fetchAndBlur } from "@/lib/face-blur";
import { useImageBucket } from "@/hooks/use-image-bucket";
import { uploadBlob } from "@/lib/upload";

const BUCKET_MS = 5 * 60 * 1000;

/**
 * Original-photo URLs are short-lived signed links (about 10 minutes). Long
 * blur runs ask the server for fresh ones every few minutes.
 */
function freshUrls(load: (bucket: number) => Promise<{ storageId: Id<"_storage">; url: string }[]>) {
  let loadedAt = 0;
  let urls = new Map<string, string>();
  return async (storageId: Id<"_storage">) => {
    if (Date.now() - loadedAt > 4 * 60 * 1000) {
      urls = new Map((await load(Math.floor(Date.now() / BUCKET_MS))).map((p) => [p.storageId, p.url]));
      loadedAt = Date.now();
    }
    const url = urls.get(storageId);
    if (!url) throw new Error("The original photo is no longer available.");
    return url;
  };
}

/**
 * Regenerates every photo's blurred copy with the current head-only blur.
 * Runs in the admin's browser (blurring is client-side). Photos where no head
 * is found stay fully blurred and are listed so an admin can place the blur.
 */
export function ReblurAllPhotos() {
  const convex = useConvex();
  const getUploadUrl = useMutation(api.adminProfiles.generateUploadUrl);
  const setBlurredPhoto = useMutation(api.adminProfiles.setBlurredPhoto);
  const [confirm, setConfirm] = useState(false);
  const [progress, setProgress] = useState<{ done: number; total: number } | null>(null);
  const [needsManual, setNeedsManual] = useState<{ profileId: Id<"profiles">; displayName: string; count: number }[] | null>(null);

  const start = async () => {
    setConfirm(false);
    setNeedsManual(null);
    setProgress({ done: 0, total: 0 });
    try {
      const load = (bucket: number) => convex.query(api.adminProfiles.allPhotos, { bucket });
      const list = await load(Math.floor(Date.now() / BUCKET_MS));
      const urlFor = freshUrls(load);
      const manual = new Map<Id<"profiles">, { profileId: Id<"profiles">; displayName: string; count: number }>();
      let failed = 0;
      setProgress({ done: 0, total: list.length });
      for (const [i, ph] of list.entries()) {
        try {
          const r = await fetchAndBlur(await urlFor(ph.storageId));
          const blurredStorageId = await uploadBlob(r.blob, () => getUploadUrl(), "blurred photo");
          await setBlurredPhoto({ id: ph.profileId, storageId: ph.storageId, blurredStorageId });
          if (r.needsManual) {
            const m = manual.get(ph.profileId) ?? { profileId: ph.profileId, displayName: ph.displayName, count: 0 };
            m.count++;
            manual.set(ph.profileId, m);
          }
        } catch (err) {
          failed++;
          console.error(`Re-blurring a photo of ${ph.displayName} failed`, err);
        }
        setProgress({ done: i + 1, total: list.length });
      }
      setNeedsManual([...manual.values()]);
      if (failed) toast.error(`${failed} photo${failed === 1 ? "" : "s"} could not be re-blurred. Please try again.`);
      else toast.success(`Re-blurred ${list.length} photo${list.length === 1 ? "" : "s"}.`);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not load the photos.");
    } finally {
      setProgress(null);
    }
  };

  return (
    <div className="mb-4 rounded-2xl bg-ivory/5 p-4 text-sm ring-1 ring-line">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <p className="flex items-start gap-2 text-muted">
          <ScanFace className="mt-0.5 size-4 shrink-0 text-gold" />
          {progress
            ? `Re-blurring photos… ${progress.done} of ${progress.total}. Keep this page open.`
            : "Customers see each photo with only the head blurred. Re-blur all photos to apply the latest blur to older ones."}
        </p>
        <Button size="sm" variant="secondary" onClick={() => setConfirm(true)} loading={!!progress} className="shrink-0"><RefreshCcw /> Re-blur all photos</Button>
      </div>
      {needsManual && needsManual.length > 0 && (
        <div className="mt-3 rounded-xl bg-warning/10 p-3 text-warning ring-1 ring-warning/30">
          No head was found in these photos, so they are fully blurred. Open each profile and use “Place” to blur just the head:
          <ul className="mt-2 flex flex-wrap gap-2">
            {needsManual.map((m) => (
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
        title="Re-blur every photo?"
        description="Every customer-facing photo is regenerated from its original with the head-only blur, including any blur you placed by hand. Keep this page open until it finishes."
        confirmLabel="Re-blur all"
        onConfirm={start}
      />
    </div>
  );
}

/**
 * Photos uploaded before face blurring existed (or whose blur failed) are not
 * shown to customers. This banner blurs them all in the admin's browser.
 */
export function BlurBackfillBanner() {
  const convex = useConvex();
  const bucket = useImageBucket();
  const pending = useQuery(api.adminProfiles.photosNeedingBlur, { bucket });
  const getUploadUrl = useMutation(api.adminProfiles.generateUploadUrl);
  const setBlurredPhoto = useMutation(api.adminProfiles.setBlurredPhoto);
  const [progress, setProgress] = useState<{ done: number; total: number } | null>(null);

  if (!pending || (pending.length === 0 && !progress)) return null;

  const start = async () => {
    const list = [...pending];
    const urlFor = freshUrls((b) => convex.query(api.adminProfiles.allPhotos, { bucket: b }));
    let failed = 0;
    setProgress({ done: 0, total: list.length });
    for (const [i, ph] of list.entries()) {
      try {
        const r = await fetchAndBlur(await urlFor(ph.storageId));
        const blurredStorageId = await uploadBlob(r.blob, () => getUploadUrl(), "blurred photo");
        await setBlurredPhoto({ id: ph.profileId, storageId: ph.storageId, blurredStorageId });
      } catch (err) {
        failed++;
        console.error(`Blurring a photo of ${ph.displayName} failed`, err);
      }
      setProgress({ done: i + 1, total: list.length });
    }
    setProgress(null);
    if (failed) toast.error(`${failed} photo${failed === 1 ? "" : "s"} could not be blurred. Please try again.`);
    else toast.success(`Blurred ${list.length} photo${list.length === 1 ? "" : "s"}. Their previews are now public.`);
  };

  return (
    <div className="mb-4 flex flex-col gap-3 rounded-2xl bg-warning/10 p-4 text-sm text-warning ring-1 ring-warning/30 sm:flex-row sm:items-center sm:justify-between">
      <p className="flex items-start gap-2">
        <ScanFace className="mt-0.5 size-4 shrink-0" />
        {progress
          ? `Blurring heads… ${progress.done} of ${progress.total}. Keep this page open.`
          : `${pending.length} photo${pending.length === 1 ? " is" : "s are"} hidden from customers until they are blurred.`}
      </p>
      <Button size="sm" onClick={start} loading={!!progress} className="shrink-0">Blur now</Button>
    </div>
  );
}
