"use client";

import { useMutation, useQuery } from "convex/react";
import { ArrowDown, ArrowUp, ExternalLink, Plus, Search, X } from "lucide-react";
import Link from "next/link";
import { useEffect, useState } from "react";
import { toast } from "sonner";
import { ProfilePhoto } from "@/components/profile/profile-photo";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge, Card, PageHeader, Skeleton } from "@/components/ui/misc";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { useImageBucket } from "@/hooks/use-image-bucket";
import { useViewer } from "@/hooks/use-viewer";
import { errorMessage } from "@/lib/errors";

type Pick = { _id: Id<"profiles">; displayName: string; age: number; city: string; photoUrl: string | null; featured: boolean; published?: boolean; hasPreview?: boolean };

export default function AdminHomePage() {
  const bucket = useImageBucket();
  const data = useQuery(api.adminHome.get, { bucket });
  const save = useMutation(api.adminHome.setProfiles);
  const { viewer } = useViewer();
  const canWrite = !!viewer?.permissions.includes("profiles.write");
  const [picks, setPicks] = useState<Pick[] | null>(null);
  const [search, setSearch] = useState("");
  const [busy, setBusy] = useState(false);
  const published = useQuery(api.adminProfiles.list, canWrite ? { status: "published", search: search || undefined, bucket } : "skip");

  useEffect(() => {
    if (data && !picks) setPicks(data.chosen);
  }, [data, picks]);

  if (data === undefined || !picks) return <Skeleton className="h-96" />;
  const limit = data.limit;
  const saved = data.chosen.map((p) => p._id).join(",");
  const dirty = picks.map((p) => p._id).join(",") !== saved;
  const full = picks.length >= limit;

  const move = (i: number, d: -1 | 1) => {
    const next = [...picks];
    [next[i], next[i + d]] = [next[i + d], next[i]];
    setPicks(next);
  };
  const persist = async (ids: Id<"profiles">[], done: string) => {
    setBusy(true);
    try {
      await save({ ids });
      toast.success(done);
    } catch (err) {
      toast.error(errorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="mx-auto max-w-5xl space-y-5">
      <PageHeader
        eyebrow="Content"
        title="Home page profiles"
        description={`Choose the profiles for the "Sample profiles" section of the home page (up to ${limit}), in the order they appear. Every pick is shown. With fewer than ${data.fill} picks, the rest are filled automatically with free samples, then the newest published profiles.`}
        actions={<Button asChild variant="secondary"><Link href="/" target="_blank">View home page <ExternalLink /></Link></Button>}
      />

      <Card>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 className="font-display text-xl">Your picks <span className="text-sm text-muted">({picks.length})</span></h2>
          {canWrite && (
            <div className="flex flex-wrap gap-2">
              {data.chosen.length > 0 && (
                <Button variant="ghost" size="sm" disabled={busy} onClick={() => { setPicks([]); void persist([], "Home page is back to automatic"); }}>
                  Reset to automatic
                </Button>
              )}
              <Button size="sm" loading={busy} disabled={!dirty} onClick={() => void persist(picks.map((p) => p._id), "Home page profiles saved")}>
                Save
              </Button>
            </div>
          )}
        </div>
        {picks.length === 0 ? (
          <p className="mt-4 text-sm text-muted">No profiles picked. The home page chooses them automatically.</p>
        ) : (
          <ol className="mt-4 divide-y divide-line">
            {picks.map((p, i) => (
              <li key={p._id} className="flex items-center gap-3 py-3">
                <span className="w-5 text-center text-sm tabular-nums text-muted">{i + 1}</span>
                <ProfilePhoto src={p.photoUrl} unoptimized name={p.displayName} sizes="48px" className="size-12 shrink-0 rounded-xl" monogramClassName="text-sm" />
                <div className="min-w-0 flex-1">
                  <Link href={`/admin/profiles/${p._id}`} className="font-medium hover:text-gold">{p.displayName}</Link>
                  {p.featured && <Badge tone="gold" className="ml-2">Free sample</Badge>}
                  {p.published === false && <Badge tone="error" className="ml-2">Not published, not shown</Badge>}
                  {p.published !== false && p.hasPreview === false && <Badge tone="warning" className="ml-2">No blurred photo yet, not shown</Badge>}
                  <p className="text-xs text-muted">{p.age} · {p.city}</p>
                </div>
                {canWrite && (
                  <div className="flex shrink-0 gap-1">
                    <Button variant="ghost" size="icon" aria-label={`Move ${p.displayName} up`} disabled={i === 0} onClick={() => move(i, -1)}><ArrowUp /></Button>
                    <Button variant="ghost" size="icon" aria-label={`Move ${p.displayName} down`} disabled={i === picks.length - 1} onClick={() => move(i, 1)}><ArrowDown /></Button>
                    <Button variant="ghost" size="icon" aria-label={`Remove ${p.displayName}`} onClick={() => setPicks(picks.filter((x) => x._id !== p._id))}><X /></Button>
                  </div>
                )}
              </li>
            ))}
          </ol>
        )}
        {dirty && <p className="mt-3 text-xs text-gold">You have unsaved changes.</p>}
      </Card>

      {canWrite && (
        <Card>
          <h2 className="font-display text-xl">Add a profile</h2>
          <p className="mt-1 text-sm text-muted">Only published profiles can go on the home page.{full && ` You've picked ${limit}; remove one to add another.`}</p>
          <div className="relative mt-4 sm:w-80">
            <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted" />
            <Input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search name, city, bio" className="pl-9" aria-label="Search published profiles" />
          </div>
          {published === undefined ? <Skeleton className="mt-4 h-40" /> : published.length === 0 ? (
            <p className="mt-4 text-sm text-muted">No published profiles match.</p>
          ) : (
            <ul className="mt-4 grid max-h-[28rem] gap-2 overflow-y-auto sm:grid-cols-2">
              {published.map((p) => {
                const added = picks.some((x) => x._id === p._id);
                return (
                  <li key={p._id} className="flex items-center gap-3 rounded-xl p-2 ring-1 ring-line">
                    <ProfilePhoto src={p.mainPhotoUrl} unoptimized name={p.displayName} sizes="40px" className="size-10 shrink-0 rounded-xl" monogramClassName="text-sm" />
                    <div className="min-w-0 flex-1">
                      <p className="truncate font-medium">{p.displayName}</p>
                      <p className="text-xs text-muted">{p.age} · {p.city}{p.featured && " · Free sample"}</p>
                    </div>
                    <Button
                      variant="secondary"
                      size="sm"
                      disabled={added || full}
                      onClick={() => setPicks([...picks, { _id: p._id, displayName: p.displayName, age: p.age, city: p.city, photoUrl: p.mainPhotoUrl, featured: p.featured, published: true, hasPreview: p.photoCount - p.hiddenPhotos > 0 }])}
                    >
                      {added ? "Added" : <><Plus /> Add</>}
                    </Button>
                  </li>
                );
              })}
            </ul>
          )}
        </Card>
      )}

      <Card>
        <h2 className="font-display text-xl">On the home page now</h2>
        <p className="mt-1 text-sm text-muted">What visitors see right now (saved changes only).</p>
        {data.showing.length === 0 ? (
          <p className="mt-4 text-sm text-muted">No profiles are ready to show yet. Published profiles need a blurred photo first.</p>
        ) : (
          <div className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-3">
            {data.showing.map((p) => (
              <div key={p._id} className="overflow-hidden rounded-xl ring-1 ring-line">
                <ProfilePhoto src={p.photoUrl} unoptimized name={p.displayName} sizes="200px" className="aspect-[4/5] w-full" />
                <div className="p-2.5">
                  <p className="truncate text-sm font-medium">{p.displayName}</p>
                  <p className="text-xs text-muted">{p.isChosen ? "Your pick" : p.isSample ? "Automatic · free sample" : "Automatic · newest"}</p>
                </div>
              </div>
            ))}
          </div>
        )}
      </Card>
    </div>
  );
}
