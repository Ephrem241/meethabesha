"use client";

import { useQuery } from "@/lib/rpc/react";
import Link from "next/link";
import { SourceBadge } from "@/components/admin/source-badge";
import { Table, TableSkeleton, Td } from "@/components/admin/table";
import { TierBadge } from "@/components/profile/tier-badge";
import { PageHeader } from "@/components/ui/misc";
import { api } from "@/convex/_generated/api";
import { formatDateTime } from "@/lib/utils";

export default function AdminUnlocksPage() {
  const rows = useQuery(api.unlocks.adminList, {});
  const byProfile = useQuery(api.unlocks.adminByProfile, {});
  return (
    <>
      <PageHeader
        eyebrow="Activity"
        title="Contact unlocks"
        description="How many times each profile's contact has been unlocked, and the audit history of every successful unlock, newest first. Each customer can unlock a profile only once, on any platform (website, Telegram bot or Mini App share the same credits); the member's tier and the profile's category are recorded at unlock time."
      />

      <section aria-labelledby="by-profile-heading" className="mb-10">
        <div className="mb-3 flex flex-wrap items-baseline justify-between gap-2">
          <h2 id="by-profile-heading" className="font-display text-xl">Unlocks per profile</h2>
          {byProfile && (
            <p className="text-xs text-muted">
              {byProfile.total} unlock{byProfile.total === 1 ? "" : "s"} across {byProfile.profiles.length} profile{byProfile.profiles.length === 1 ? "" : "s"}
              {byProfile.truncated ? " (most recent only)" : ""}
            </p>
          )}
        </div>
        {byProfile === undefined ? <TableSkeleton /> : (
          <Table head={["Profile", "Category", "Unlocks", "Website", "Telegram bot", "Mini App", "Last unlock"]} empty={byProfile.profiles.length === 0}>
            {byProfile.profiles.map((p) => (
              <tr key={p.profileId}>
                <Td><Link href={`/admin/profiles/${p.profileId}`} className="font-medium hover:text-gold">{p.profileName}</Link></Td>
                <Td>{p.category ? <TierBadge tier={p.category} /> : <span className="text-muted">—</span>}</Td>
                <Td className="font-semibold tabular-nums text-gold">{p.unlocks}</Td>
                <Td className="tabular-nums">{p.web}</Td>
                <Td className="tabular-nums">{p.telegram_bot}</Td>
                <Td className="tabular-nums">{p.telegram_miniapp}</Td>
                <Td className="text-muted">{formatDateTime(p.lastUnlockedAt)}</Td>
              </tr>
            ))}
          </Table>
        )}
      </section>

      <h2 className="mb-3 font-display text-xl">Unlock history</h2>
      {rows === undefined ? <TableSkeleton /> : (
        <Table head={["When", "Customer", "Profile", "Membership", "Tier at unlock", "Profile category", "Credits used", "Where"]} empty={rows.length === 0}>
          {rows.map((u) => (
            <tr key={u._id}>
              <Td className="text-muted">{formatDateTime(u.unlockedAt)}</Td>
              <Td><Link href={`/admin/customers/${u.userId}`} className="hover:text-gold">{u.customerEmail}</Link></Td>
              <Td><Link href={`/admin/profiles/${u.profileId}`} className="hover:text-gold">{u.profileName}</Link></Td>
              <Td>{u.planName}</Td>
              <Td>{u.membershipTierAtUnlock ? <TierBadge tier={u.membershipTierAtUnlock} /> : <span className="text-muted">—</span>}</Td>
              <Td>{u.categoryAtUnlock ? <TierBadge tier={u.categoryAtUnlock} /> : <span className="text-muted">—</span>}</Td>
              <Td>{u.creditsUsed}</Td>
              <Td><SourceBadge source={u.source} /></Td>
            </tr>
          ))}
        </Table>
      )}
    </>
  );
}
