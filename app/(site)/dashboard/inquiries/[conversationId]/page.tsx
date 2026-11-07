"use client";

import { MessageCircleQuestion } from "lucide-react";
import Link from "next/link";
import { useParams } from "next/navigation";
import { InquiryConversation, InquiryConversationSkeleton, useInquiry } from "@/components/inquiries/inquiry-conversation";
import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/misc";

export default function InquiryPage() {
  const { conversationId } = useParams<{ conversationId: string }>();
  const data = useInquiry(conversationId);
  if (data === undefined) return <InquiryConversationSkeleton />;
  if (data === null || data.side !== "member") {
    return (
      <EmptyState
        icon={<MessageCircleQuestion />}
        title="Conversation not found"
        description="This inquiry doesn't exist or isn't yours."
        action={
          <Button asChild>
            <Link href="/dashboard/inquiries">My inquiries</Link>
          </Button>
        }
      />
    );
  }
  return <InquiryConversation data={data} perspective="member" backHref="/dashboard/inquiries" className="h-[calc(100dvh-var(--header-h)-1px-env(safe-area-inset-top)-8.25rem)] min-h-[24rem] lg:h-[calc(100dvh-11rem)]" />;
}
