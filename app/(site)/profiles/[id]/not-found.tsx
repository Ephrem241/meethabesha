import Link from "next/link";
import { Button } from "@/components/ui/button";

export default function ProfileNotFound() {
  return (
    <div className="mx-auto max-w-md px-4 py-24 text-center">
      <h1 className="font-display text-3xl">Profile not available</h1>
      <p className="mt-3 text-muted">This profile may have been removed or is no longer public.</p>
      <Button asChild className="mt-8"><Link href="/discover">Back to discovery</Link></Button>
    </div>
  );
}
