"use client";

import { useMutation, useQuery } from "convex/react";
import { ScanFace } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { api } from "@/convex/_generated/api";
import { fetchAndBlur } from "@/lib/face-blur";
import { uploadBlob } from "@/lib/upload";

/**
 * Photos uploaded before face blurring existed (or whose blur failed) are not
 * shown to customers. This banner blurs them all in the admin's browser.
 */
export function BlurBackfillBanner() {
  const pending = useQuery(api.adminProfiles.photosNeedingBlur, {});
  const getUploadUrl = useMutation(api.adminProfiles.generateUploadUrl);
  const setBlurredPhoto = useMutation(api.adminProfiles.setBlurredPhoto);
  const [progress, setProgress] = useState<{ done: number; total: number } | null>(null);

  if (!pending || (pending.length === 0 && !progress)) return null;

  const start = async () => {
    const list = [...pending];
    let failed = 0;
    setProgress({ done: 0, total: list.length });
    for (const [i, ph] of list.entries()) {
      try {
        const r = await fetchAndBlur(ph.url);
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
    else toast.success(`Blurred ${list.length} photo${list.length === 1 ? "" : "s"}. They are now visible to customers.`);
  };

  return (
    <div className="mb-4 flex flex-col gap-3 rounded-2xl bg-warning/10 p-4 text-sm text-warning ring-1 ring-warning/30 sm:flex-row sm:items-center sm:justify-between">
      <p className="flex items-start gap-2">
        <ScanFace className="mt-0.5 size-4 shrink-0" />
        {progress
          ? `Blurring faces… ${progress.done} of ${progress.total}. Keep this page open.`
          : `${pending.length} photo${pending.length === 1 ? " is" : "s are"} hidden from customers until the faces are blurred.`}
      </p>
      <Button size="sm" onClick={start} loading={!!progress} className="shrink-0">Blur now</Button>
    </div>
  );
}
