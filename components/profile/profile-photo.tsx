import Image from "next/image";
import { cn, initials } from "@/lib/utils";

const GRADIENTS = [
  "from-[#5b1f3d] via-[#3a1d42] to-[#1d1624]",
  "from-[#6b3a24] via-[#3f2236] to-[#1d1624]",
  "from-[#2f2a5c] via-[#3b1f45] to-[#1d1624]",
  "from-[#4d1d2f] via-[#2e1f38] to-[#17121d]",
];

/** Profile photograph, or an elegant monogram when no photo has been published. */
export function ProfilePhoto({
  src,
  name,
  sizes,
  priority,
  className,
  monogramClassName,
  unoptimized,
}: {
  src?: string | null;
  name: string;
  sizes: string;
  priority?: boolean;
  className?: string;
  monogramClassName?: string;
  /**
   * Load the image directly instead of through /_next/image. Required for
   * signed originals: the optimizer would cache them under a public URL.
   */
  unoptimized?: boolean;
}) {
  if (src) {
    return (
      <div data-protected className={cn("protected-media relative overflow-hidden bg-plum", className)}>
        <Image
          src={src}
          alt={`Photo of ${name}`}
          fill
          sizes={sizes}
          priority={priority}
          unoptimized={unoptimized}
          referrerPolicy="no-referrer"
          draggable={false}
          className="pointer-events-none object-cover"
        />
        {/* Transparent shield: long-press / right-click hits this instead of the <img>, so
            browsers don't offer "Save image", "Share image" or "Open image in new tab". */}
        <div aria-hidden className="absolute inset-0" onContextMenu={(e) => e.preventDefault()} />
      </div>
    );
  }
  const g = GRADIENTS[(name.charCodeAt(0) || 0) % GRADIENTS.length];
  return (
    <div className={cn("relative grid place-items-center overflow-hidden bg-gradient-to-br", g, className)} role="img" aria-label={`${name} (no photo)`}>
      <div className="absolute inset-0 bg-[radial-gradient(circle_at_30%_20%,rgba(232,183,106,0.18),transparent_55%)]" />
      <span className={cn("relative font-display text-6xl text-ivory/85", monogramClassName)}>{initials(name)}</span>
    </div>
  );
}
