"use client";

import { useQuery } from "@/lib/rpc/react";
import { Pin, Plus, Search } from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import { PhotoProcessingBanner } from "@/components/admin/blur-backfill";
import { FilterBar, Table, TableSkeleton, Td } from "@/components/admin/table";
import { ProfilePhoto } from "@/components/profile/profile-photo";
import { TierBadge } from "@/components/profile/tier-badge";
import { Button } from "@/components/ui/button";
import { Input, Select } from "@/components/ui/input";
import { Badge, PageHeader } from "@/components/ui/misc";
import { StatusBadge } from "@/components/ui/status-badge";
import { api } from "@/convex/_generated/api";
import { useImageBucket } from "@/hooks/use-image-bucket";
import { useViewer } from "@/hooks/use-viewer";
import { formatDate } from "@/lib/utils";

type Status = "draft" | "published" | "hidden" | "archived";

export default function AdminProfilesPage() {
  const [status, setStatus] = useState<Status | "">("");
  const [search, setSearch] = useState("");
  const bucket = useImageBucket();
  const rows = useQuery(api.adminProfiles.list, { status: status || undefined, search: search || undefined, bucket });
  const { viewer } = useViewer();
  const canWrite = viewer?.permissions.includes("profiles.write");
  return (
    <>
      <PageHeader
        eyebrow="Content"
        title="Profiles"
        description="Only staff create and manage profiles. Publishing requires documented consent."
        actions={canWrite && <Button asChild><Link href="/admin/profiles/new"><Plus /> New profile</Link></Button>}
      />
      <PhotoProcessingBanner canWrite={!!canWrite} />
      <FilterBar>
        <div className="relative sm:w-72">
          <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted" />
          <Input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search name, city, bio" className="pl-9" aria-label="Search profiles" />
        </div>
        <Select value={status} onChange={(e) => setStatus(e.target.value as Status | "")} className="sm:w-48" aria-label="Filter by status">
          <option value="">All statuses</option>
          <option value="draft">Draft</option>
          <option value="published">Published</option>
          <option value="hidden">Hidden</option>
          <option value="archived">Archived</option>
        </Select>
      </FilterBar>
      {rows === undefined ? <TableSkeleton /> : (
        <Table head={["Profile", "Status", "Verification", "Consent", "Photos", "Unlocks", "Updated"]} empty={rows.length === 0}>
          {rows.map((p) => (
            <tr key={p._id} className="transition hover:bg-ivory/[0.03]">
              <Td>
                <Link href={`/admin/profiles/${p._id}`} className="flex items-center gap-3">
                  <ProfilePhoto src={p.mainPhotoUrl} unoptimized name={p.displayName} sizes="40px" className="size-10 shrink-0 rounded-xl" monogramClassName="text-sm" />
                  <span>
                    <span className="font-medium hover:text-gold">{p.displayName}</span>
                    {p.isDemo && <Badge tone="warning" className="ml-2">Demo</Badge>}
                    {p.featured && <Badge tone="gold" className="ml-2">Free sample</Badge>}
                    {p.placement !== "none" && <Badge tone="gold" className="ml-2"><Pin /> Pinned {p.placement}</Badge>}
                    {p.ageVerified === false && <Badge tone="error" className="ml-2">Age not verified</Badge>}
                    <span className="mt-0.5 flex items-center gap-2 text-xs text-muted">{p.age} · {p.city} <TierBadge tier={p.category} /></span>
                  </span>
                </Link>
              </Td>
              <Td><StatusBadge status={p.publicationStatus} /></Td>
              <Td><StatusBadge status={p.verificationStatus} /></Td>
              <Td>{p.consentStatus ? <StatusBadge status={p.consentStatus} /> : <span className="text-muted">—</span>}</Td>
              <Td>
                {p.photoCount}
                {p.quarantinedPhotos > 0 ? (
                  <span className="ml-2 text-xs text-error">{p.quarantinedPhotos} need review</span>
                ) : p.hiddenPhotos > 0 ? (
                  <span className="ml-2 text-xs text-gold">{p.hiddenPhotos} blurring…</span>
                ) : null}
              </Td>
              <Td className="tabular-nums">{p.unlockCount ?? <span className="text-muted">—</span>}</Td>
              <Td className="text-muted">{formatDate(p.updatedAt)}</Td>
            </tr>
          ))}
        </Table>
      )}
    </>
  );
}
