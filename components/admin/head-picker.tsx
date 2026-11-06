"use client";

import { Undo2 } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogClose, DialogContent } from "@/components/ui/dialog";
import type { ManualHead } from "@/lib/head-region";

const DEFAULT_SIZE = 0.1;
// Must match HEAD_ASPECT in lib/head-region.ts so the preview matches the result.
const HEAD_ASPECT = 1.25;

/**
 * Lets an admin tap each head on the original photo to place the blur by hand,
 * for photos where automatic detection found no head (or the wrong spot).
 * The circles preview the blur; on apply the server re-makes the customer
 * photo with exactly these areas blurred.
 */
export function HeadPicker({
  src,
  onOpenChange,
  onApply,
  busy,
}: {
  /** Original photo URL; the dialog is open while this is set. */
  src: string | null;
  onOpenChange: (open: boolean) => void;
  onApply: (heads: ManualHead[]) => void | Promise<void>;
  busy?: boolean;
}) {
  const imgRef = useRef<HTMLImageElement>(null);
  const [points, setPoints] = useState<{ x: number; y: number }[]>([]);
  const [size, setSize] = useState(DEFAULT_SIZE);
  // Width ÷ height of the photo, to turn a width-relative radius into a height percentage.
  const [aspect, setAspect] = useState(0.75);

  useEffect(() => {
    if (src) {
      setPoints([]);
      setSize(DEFAULT_SIZE);
    }
  }, [src]);

  const place = (e: React.MouseEvent) => {
    const r = imgRef.current?.getBoundingClientRect();
    if (!r || r.width === 0) return;
    const x = (e.clientX - r.left) / r.width;
    const y = (e.clientY - r.top) / r.height;
    if (x < 0 || x > 1 || y < 0 || y > 1) return;
    setPoints((ps) => [...ps, { x, y }]);
  };

  const ry = size * HEAD_ASPECT * aspect; // vertical radius as a fraction of the height

  return (
    <Dialog open={!!src} onOpenChange={(o) => !busy && onOpenChange(o)}>
      <DialogContent
        title="Place the blur"
        description="Tap the centre of each face. Only the circles are blurred; everything else stays sharp. Tap a circle to remove it."
        className="sm:max-w-2xl"
      >
        {src && (
          <div className="relative mx-auto w-fit max-w-full cursor-crosshair touch-manipulation" onClick={place}>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              ref={imgRef}
              src={src}
              alt="Original photo"
              draggable={false}
              onLoad={(e) => setAspect(e.currentTarget.naturalWidth / e.currentTarget.naturalHeight || 0.75)}
              className="block max-h-[60dvh] w-auto max-w-full select-none rounded-xl"
            />
            {points.map((p, i) => (
              <button
                key={i}
                type="button"
                aria-label={`Remove blur ${i + 1}`}
                onClick={(e) => {
                  e.stopPropagation();
                  setPoints((ps) => ps.filter((_, j) => j !== i));
                }}
                className="absolute rounded-[50%] bg-ivory/10 ring-2 ring-rose backdrop-blur-3xl"
                style={{ left: `${(p.x - size) * 100}%`, top: `${(p.y - ry) * 100}%`, width: `${size * 200}%`, height: `${ry * 200}%` }}
              />
            ))}
          </div>
        )}
        <div className="mt-4 flex items-center gap-3 text-sm">
          <label htmlFor="head-size" className="shrink-0 text-muted">Blur size</label>
          <input id="head-size" type="range" min={0.03} max={0.45} step={0.005} value={size} onChange={(e) => setSize(Number(e.target.value))} className="w-full accent-rose" />
        </div>
        <div className="mt-6 flex flex-col-reverse gap-2 sm:flex-row sm:items-center sm:justify-between">
          <Button type="button" variant="ghost" size="sm" disabled={points.length === 0 || busy} onClick={() => setPoints((ps) => ps.slice(0, -1))}>
            <Undo2 /> Undo
          </Button>
          <div className="flex flex-col-reverse gap-2 sm:flex-row">
            <DialogClose asChild>
              <Button type="button" variant="ghost" disabled={busy}>Cancel</Button>
            </DialogClose>
            <Button type="button" loading={busy} disabled={points.length === 0} onClick={() => onApply(points.map((p) => ({ ...p, size })))}>
              Blur {points.length > 1 ? `${points.length} heads` : "here"}
            </Button>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}
