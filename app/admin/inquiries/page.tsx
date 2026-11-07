"use client";

import { useQuery } from "convex/react";
import { ChevronRight, MessageCircleQuestion, Search } from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import { FilterBar } from "@/components/admin/table";
import { InquiryStatusPill, UnreadBadge, type InquiryStatusValue } from "@/components/inquiries/inquiry-status";
import { Input } from "@/components/ui/input";
import { EmptyState, PageHeader, Skeleton, Switch } from "@/components/ui/misc";
import { api } from "@/convex/_generated/api";
import { cn, formatDateTime } from "@/lib/utils";

const TABS: { key: InquiryStatusValue | "all"; label: string }[] = [
  { key: "all", label: "All" },
  { key: "open", label: "Open" },
  { key: "pending", label: "Pending" },
  { key: "resolved", label: "Resolved" },
];

export default function AdminInquiriesPage() {
  const [tab, setTab] = useState<InquiryStatusValue | "all">("open");
  const [search, setSearch] = useState("");
  const [unreadOnly, setUnreadOnly] = useState(false);
  const [mine, setMine] = useState(false);
  const rows = useQuery(api.profileInquiries.listAdminProfileInquiries, {
    status: tab === "all" ? undefined : tab,
    search: search.trim() || undefined,
    unreadOnly: unreadOnly || undefined,
    assignedToMe: mine || undefined,
  });
  const unread = useQuery(api.profileInquiries.adminProfileInquiryUnreadCount, {});

  return (
    <>
      <PageHeader
        eyebrow="Super VVIP concierge"
        title="Profile inquiries"
        description="Private questions from Super VVIP members about specific profiles. Contact details follow the unlock rules; overrides are audit-logged."
      />
      <div className="mb-4 flex flex-wrap items-center gap-3">
        <div className="no-scrollbar inline-flex max-w-full overflow-x-auto rounded-full bg-plum p-1 ring-1 ring-line" role="tablist" aria-label="Status">
          {TABS.map(({ key, label }) => (
            <button
              key={key}
              role="tab"
              aria-selected={tab === key}
              onClick={() => setTab(key)}
              className={cn("shrink-0 rounded-full px-4 py-2 text-sm transition", tab === key ? "bg-rose text-ivory" : "text-muted hover:text-ivory")}
            >
              {label}
            </button>
          ))}
        </div>
        {!!unread && (
          <span className="text-sm text-muted">
            <UnreadBadge count={unread} className="mr-1.5" /> with unread messages
          </span>
        )}
      </div>
      <FilterBar>
        <div className="relative sm:w-80">
          <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted" aria-hidden />
          <Input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search member or profile (name, email, HH-ref)" className="pl-9" aria-label="Search inquiries" />
        </div>
        <div className="flex flex-wrap gap-x-5 gap-y-3 sm:ml-2">
          <Switch id="unread-only" checked={unreadOnly} onCheckedChange={setUnreadOnly} label="Unread only" />
          <Switch id="assigned-me" checked={mine} onCheckedChange={setMine} label="Assigned to me" />
        </div>
      </FilterBar>

      {rows === undefined ? (
        <div className="space-y-2">{[0, 1, 2, 3].map((i) => <Skeleton key={i} className="h-20" />)}</div>
      ) : rows.length === 0 ? (
        <EmptyState icon={<MessageCircleQuestion />} title="No inquiries" description="Nothing matches these filters." />
      ) : (
        <ul className="space-y-2">
          {rows.map((c) => (
            <li key={c._id}>
              <Link
                href={`/admin/inquiries/${c._id}`}
                className={cn("surface group flex items-center gap-3 p-4 transition hover:border-gold/30 sm:gap-4", c.unread > 0 && "border-rose/40 bg-rose/[0.04]")}
              >
                <span className={cn("size-2 shrink-0 rounded-full", c.unread > 0 ? "bg-rose shadow-glow" : "bg-transparent")} aria-hidden />
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                    <p className="truncate font-medium">{c.member.name ?? c.member.email ?? "Closed account"}</p>
                    <span className="truncate text-xs text-muted">{c.member.email}</span>
                  </div>
                  <p className="mt-0.5 truncate text-sm text-muted">
                    About <span className="text-ivory/90">{c.profile.displayName}</span> <span className="font-mono text-[11px]">{c.profile.ref}</span>
                    {c.lastMessage && <> · {c.lastSenderRole === "admin" ? "You: " : ""}{c.lastMessage}</>}
                  </p>
                  <div className="mt-1.5 flex flex-wrap items-center gap-2 text-[11px] text-muted">
                    <InquiryStatusPill status={c.status} />
                    <span>{formatDateTime(c.lastMessageAt)}</span>
                    <span>· {c.assignee ? `Assigned to ${c.assignee.name}` : "Unassigned"}</span>
                  </div>
                </div>
                <UnreadBadge count={c.unread} />
                <ChevronRight className="size-4 shrink-0 text-muted group-hover:text-gold" aria-hidden />
              </Link>
            </li>
          ))}
        </ul>
      )}
    </>
  );
}
