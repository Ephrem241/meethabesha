"use client";

import { useMutation } from "@/lib/rpc/react";
import { Heart } from "lucide-react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { useViewer } from "@/hooks/use-viewer";
import { errorMessage } from "@/lib/errors";
import { cn } from "@/lib/utils";

export function FavoriteButton({
  profileId,
  isFavorite,
  className,
  size = "md",
}: {
  profileId: Id<"profiles">;
  isFavorite: boolean;
  className?: string;
  size?: "md" | "lg";
}) {
  const toggle = useMutation(api.favorites.toggle).withOptimisticUpdate((store, { profileId: pid }) => {
    const ids = store.getQuery(api.favorites.myIds, {});
    if (ids) store.setQuery(api.favorites.myIds, {}, ids.includes(pid) ? ids.filter((i) => i !== pid) : [...ids, pid]);
  });
  const { viewer } = useViewer();
  const router = useRouter();
  return (
    <button
      type="button"
      aria-pressed={isFavorite}
      aria-label={isFavorite ? "Remove from favorites" : "Save to favorites"}
      onClick={async (e) => {
        e.preventDefault();
        e.stopPropagation();
        if (!viewer) {
          router.push(`/login?next=${encodeURIComponent(window.location.pathname)}`);
          return;
        }
        try {
          const saved = await toggle({ profileId });
          toast.success(saved ? "Saved to favorites" : "Removed from favorites");
        } catch (err) {
          toast.error(errorMessage(err));
        }
      }}
      className={cn(
        "grid place-items-center rounded-full bg-midnight/55 text-ivory backdrop-blur-md ring-1 ring-ivory/15 transition hover:scale-105 hover:ring-rose/50 active:scale-95",
        isFavorite && "bg-rose/20 ring-rose/50",
        size === "lg" ? "size-12" : "size-10",
        className,
      )}
    >
      <Heart className={cn(size === "lg" ? "size-5" : "size-[18px]", isFavorite && "fill-rose text-rose")} />
    </button>
  );
}
