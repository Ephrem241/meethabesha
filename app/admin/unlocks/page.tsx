"use client";

import { useQuery } from "convex/react";
import Link from "next/link";
import { Table, TableSkeleton, Td } from "@/components/admin/table";
import { TierBadge } from "@/components/profile/tier-badge";
import { PageHeader } from "@/components/ui/misc";
import { api } from "@/convex/_generated/api";
import { formatDateTime } from "@/lib/utils";

export default function AdminUnlocksPage() {
  const rows = useQuery(api.unlocks.adminList, {});
  return (
    <>
      <PageHeader
        eyebrow="Activity"
        title="Contact unlocks"
        description="Audit history of every successful unlock, newest first. Each customer can unlock a profile only once; the member's tier and the profile's category are recorded at unlock time."
      />
      {rows === undefined ? <TableSkeleton /> : (
        <Table head={["When", "Customer", "Profile", "Membership", "Tier at unlock", "Profile category", "Credits used"]} empty={rows.length === 0}>
          {rows.map((u) => (
            <tr key={u._id}>
              <Td className="text-muted">{formatDateTime(u.unlockedAt)}</Td>
              <Td><Link href={`/admin/customers/${u.userId}`} className="hover:text-gold">{u.customerEmail}</Link></Td>
              <Td><Link href={`/admin/profiles/${u.profileId}`} className="hover:text-gold">{u.profileName}</Link></Td>
              <Td>{u.planName}</Td>
              <Td>{u.membershipTierAtUnlock ? <TierBadge tier={u.membershipTierAtUnlock} /> : <span className="text-muted">—</span>}</Td>
              <Td>{u.categoryAtUnlock ? <TierBadge tier={u.categoryAtUnlock} /> : <span className="text-muted">—</span>}</Td>
              <Td>{u.creditsUsed}</Td>
            </tr>
          ))}
        </Table>
      )}
    </>
  );
}
