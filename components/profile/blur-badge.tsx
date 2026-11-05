import { EyeOff } from "lucide-react";
import { cn } from "@/lib/utils";

/**
 * Marks a photo shown as the face-blurred preview. Purely a label: which image
 * is served (blurred or original) is decided by the server.
 */
export function BlurBadge({ className, size = "sm", label = "Face blurred" }: { className?: string; size?: "sm" | "md"; label?: string }) {
  return (
    <span
      className={cn(
        "inline-flex items-center gap-1.5 rounded-full bg-midnight/65 font-medium text-ivory/90 ring-1 ring-ivory/15 backdrop-blur-md",
        size === "sm" ? "px-2 py-0.5 text-[10px]" : "px-3 py-1 text-xs",
        className,
      )}
    >
      <EyeOff className={size === "sm" ? "size-3" : "size-3.5"} aria-hidden />
      {label}
    </span>
  );
}
