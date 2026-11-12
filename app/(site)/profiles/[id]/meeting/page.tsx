import type { Metadata } from "next";
import { RequireAuth } from "@/components/auth/require-auth";
import { MeetingRequestForm } from "./meeting-request-form";

export const metadata: Metadata = {
  title: "Request a meeting",
  robots: { index: false, follow: false },
};

type Props = { params: Promise<{ id: string }> };

export default async function MeetingRequestPage({ params }: Props) {
  const { id } = await params;
  return (
    <RequireAuth>
      <MeetingRequestForm profileId={id} />
    </RequireAuth>
  );
}
