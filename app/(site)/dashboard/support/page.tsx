"use client";

import { usePathname } from "next/navigation";
import { SUPPORT_TEAM_NAME, SupportAvatar, SupportChat } from "@/components/support/support-chat";
import { PageHeader } from "@/components/ui/misc";

export default function SupportPage() {
  const pathname = usePathname();
  return (
    <>
      <PageHeader eyebrow="Help & support" title="Talk to our team" description="Questions about your account, payments, membership or a profile. A real person replies here." />
      <section
        className="hairline-gold relative flex h-[calc(100dvh-16rem)] min-h-[28rem] flex-col overflow-hidden rounded-[1.5rem] bg-gradient-to-b from-plum-2 via-plum to-midnight-2 ring-1 ring-line"
        aria-label="Customer support chat"
      >
        <header className="flex items-center gap-3 border-b border-line bg-midnight/30 px-4 py-3">
          <SupportAvatar className="size-10" />
          <div>
            <p className="font-display text-lg leading-tight">{SUPPORT_TEAM_NAME}</p>
            <p className="text-xs text-muted">Private between you and our team</p>
          </div>
        </header>
        <SupportChat pathname={pathname} />
      </section>
    </>
  );
}
