import Image from "next/image";
import { isProtectedImageUrl } from "@/lib/profile-image";
import { cn, initials } from "@/lib/utils";

const GRADIENTS = [
  "from-[#4f1a35] via-[#2c1534] to-[#131017]",
  "from-[#5a3220] via-[#33192b] to-[#131017]",
  "from-[#272350] via-[#2d1838] to-[#131017]",
  "from-[#421828] via-[#261b2e] to-[#0d0a11]",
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
  // Privacy guard: only signed, server-blurred /img URLs are ever rendered (see lib/profile-image.ts).
  if (isProtectedImageUrl(src)) {
    return (
      <div data-protected className={cn("protected-media relative overflow-hidden bg-gradient-to-br from-plum-2 to-midnight-2", className)}>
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
      <div className="absolute inset-0 bg-[radial-gradient(circle_at_30%_20%,rgba(232,183,106,0.2),transparent_55%)]" />
      <span className={cn("text-gradient-gold relative font-display text-6xl italic", monogramClassName)}>{initials(name)}</span>
    </div>
  );
}
