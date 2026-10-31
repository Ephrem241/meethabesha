"use client";

import { useQuery } from "convex/react";
import Link from "next/link";
import { Table, TableSkeleton, Td } from "@/components/admin/table";
import { PageHeader } from "@/components/ui/misc";
import { api } from "@/convex/_generated/api";
import { formatDateTime } from "@/lib/utils";

export default function AdminUnlocksPage() {
  const rows = useQuery(api.unlocks.adminList, {});
  return (
    <>
      <PageHeader eyebrow="Activity" title="Contact unlocks" description="Every successful unlock, newest first. Each customer can unlock a profile only once." />
      {rows === undefined ? <TableSkeleton /> : (
        <Table head={["When", "Customer", "Profile", "Plan", "Credits used"]} empty={rows.length === 0}>
          {rows.map((u) => (
            <tr key={u._id}>
              <Td className="text-muted">{formatDateTime(u.unlockedAt)}</Td>
              <Td><Link href={`/admin/customers/${u.userId}`} className="hover:text-gold">{u.customerEmail}</Link></Td>
              <Td><Link href={`/admin/profiles/${u.profileId}`} className="hover:text-gold">{u.profileName}</Link></Td>
              <Td>{u.planName}</Td>
              <Td>{u.creditsUsed}</Td>
            </tr>
          ))}
        </Table>
      )}
    </>
  );
}
