"use client";

import { useMutation, useQuery } from "@/lib/rpc/react";
import { ExternalLink, MessageCircleQuestion } from "lucide-react";
import Link from "next/link";
import { useParams } from "next/navigation";
import { useState } from "react";
import { toast } from "sonner";
import { InquiryConversation, InquiryConversationSkeleton, useInquiry, type InquiryView } from "@/components/inquiries/inquiry-conversation";
import { InquiryStatusPill, type InquiryStatusValue } from "@/components/inquiries/inquiry-status";
import { TierBadge } from "@/components/profile/tier-badge";
import { Button } from "@/components/ui/button";
import { Field, Select } from "@/components/ui/input";
import { Card, EmptyState } from "@/components/ui/misc";
import { StatusBadge } from "@/components/ui/status-badge";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { errorMessage } from "@/lib/errors";
import { formatDate, formatDateTime } from "@/lib/utils";

export default function AdminInquiryPage() {
  const { id } = useParams<{ id: string }>();
  const data = useInquiry(id);
  if (data === undefined) return <InquiryConversationSkeleton />;
  if (data === null || data.side !== "admin") {
    return (
      <EmptyState
        icon={<MessageCircleQuestion />}
        title="Inquiry not found"
        action={
          <Button asChild>
            <Link href="/admin/inquiries">Back to inquiries</Link>
          </Button>
        }
      />
    );
  }
  return (
    <div className="grid gap-5 lg:grid-cols-[1fr_320px]">
      <InquiryConversation data={data} perspective="admin" backHref="/admin/inquiries" className="h-[calc(100dvh-9rem)] lg:h-[calc(100dvh-6rem)]" />
      <SidePanel data={data} />
    </div>
  );
}

function Row({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="flex items-start justify-between gap-3 py-2 text-sm">
      <dt className="text-muted">{label}</dt>
      <dd className="min-w-0 text-right text-ivory/90">{children}</dd>
    </div>
  );
}

function SidePanel({ data }: { data: InquiryView }) {
  const assignees = useQuery(api.profileInquiries.listProfileInquiryAssignees, {});
  const setStatus = useMutation(api.profileInquiries.updateProfileInquiryStatus);
  const assign = useMutation(api.profileInquiries.assignProfileInquiry);
  const [busy, setBusy] = useState<string | null>(null);
  const m = data.member;

  const run = async (key: string, fn: () => Promise<unknown>, ok: string) => {
    setBusy(key);
    try {
      await fn();
      toast.success(ok);
    } catch (err) {
      toast.error(errorMessage(err));
    } finally {
      setBusy(null);
    }
  };
  const status = (s: InquiryStatusValue, ok: string) => run(s, () => setStatus({ conversationId: data._id, status: s }), ok);

  return (
    <aside className="space-y-4 lg:sticky lg:top-6 lg:self-start">
      <Card className="p-5">
        <div className="flex items-center justify-between">
          <h2 className="font-display text-lg">Conversation</h2>
          <InquiryStatusPill status={data.status} />
        </div>
        <dl className="mt-3 divide-y divide-line">
          <Row label="Created">{formatDateTime(data.createdAt)}</Row>
          <Row label="Last activity">{formatDateTime(data.lastMessageAt)}</Row>
          {data.resolvedAt && <Row label="Resolved">{formatDateTime(data.resolvedAt)}</Row>}
        </dl>
        <div className="mt-4 flex flex-wrap gap-2">
          {data.status !== "resolved" ? (
            <>
              <Button size="sm" variant="secondary" loading={busy === "resolved"} onClick={() => status("resolved", "Inquiry resolved")}>Resolve</Button>
              {data.status === "open" && (
                <Button size="sm" variant="ghost" loading={busy === "pending"} onClick={() => status("pending", "Marked pending")}>Mark pending</Button>
              )}
              {data.status === "pending" && (
                <Button size="sm" variant="ghost" loading={busy === "open"} onClick={() => status("open", "Marked open")}>Mark open</Button>
              )}
            </>
          ) : (
            <Button size="sm" variant="outline" loading={busy === "open"} onClick={() => status("open", "Inquiry reopened")}>Reopen</Button>
          )}
        </div>
        <Field label="Assigned to" htmlFor="assignee" className="mt-4">
          <Select
            id="assignee"
            value={data.assignee?._id ?? ""}
            disabled={!assignees || busy === "assign"}
            onChange={(e) =>
              run("assign", () => assign({ conversationId: data._id, adminId: (e.target.value || null) as Id<"users"> | null }), e.target.value ? "Assigned" : "Unassigned")
            }
          >
            <option value="">Unassigned</option>
            {assignees?.map((a) => (
              <option key={a._id} value={a._id}>{a.name}</option>
            ))}
          </Select>
        </Field>
      </Card>

      <Card className="p-5">
        <h2 className="font-display text-lg">Member</h2>
        {m ? (
          <dl className="mt-3 divide-y divide-line">
            <Row label="Name">{m.name ?? "—"}</Row>
            <Row label="Email"><span className="break-all">{m.email ?? "—"}</span></Row>
            <Row label="Membership">{m.subscription?.tier ? <TierBadge tier={m.subscription.tier} /> : "None"}</Row>
            <Row label="Subscription">{m.subscription ? <StatusBadge status={m.subscription.status} /> : "—"}</Row>
            {m.subscription && <Row label={m.subscription.status === "active" ? "Expires" : "Ended"}>{formatDate(m.subscription.currentPeriodEnd)}</Row>}
            <Row label="Can message">{m.eligible ? "Yes" : "No (membership inactive)"}</Row>
            {m.accountStatus !== "active" && <Row label="Account"><StatusBadge status={m.accountStatus} /></Row>}
          </dl>
        ) : (
          <p className="mt-2 text-sm text-muted">This account no longer exists.</p>
        )}
        {m && (
          <Button asChild size="sm" variant="ghost" className="mt-3 px-0">
            <Link href={`/admin/customers/${m._id}`}>Customer record <ExternalLink /></Link>
          </Button>
        )}
      </Card>

      <Card className="p-5">
        <h2 className="font-display text-lg">Selected profile</h2>
        <dl className="mt-3 divide-y divide-line">
          <Row label="Name">{data.profile.displayName}</Row>
          <Row label="Reference"><span className="font-mono text-xs">{data.profile.ref}</span></Row>
          <Row label="Public">{data.profile.available ? "Published" : "Not public"}</Row>
        </dl>
        <Button asChild size="sm" variant="ghost" className="mt-3 px-0">
          <Link href={`/admin/profiles/${data.profile._id}`}>Open profile <ExternalLink /></Link>
        </Button>
        <p className="mt-3 text-xs leading-relaxed text-muted">
          Inquiries never unlock contacts or use credits. Share contact details only when the member has unlocked this profile, or record an override.
        </p>
      </Card>
    </aside>
  );
}
