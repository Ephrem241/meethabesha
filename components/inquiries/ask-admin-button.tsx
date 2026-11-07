"use client";

import { useMutation, useQuery } from "convex/react";
import { Crown, MessageCircleQuestion } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent } from "@/components/ui/dialog";
import { Textarea } from "@/components/ui/input";
import { api } from "@/convex/_generated/api";
import { errorMessage } from "@/lib/errors";
import { cn } from "@/lib/utils";
import { MAX_MESSAGE_LENGTH } from "./inquiry-conversation";

const SUGGESTIONS = [
  "Is this profile currently available?",
  "Can you tell me more about this profile?",
  "How can I contact this person?",
  "What is the process for getting in touch?",
  "Is the profile information up to date?",
  "Can you clarify something about this profile?",
];

/**
 * "Ask Admin About This Profile". Eligibility comes from the server: only
 * active Super VVIP members see the action; other signed-in members see a
 * short exclusivity note; signed-out visitors see nothing.
 */
export function AskAdminButton({ profileId, profileName }: { profileId: string; profileName: string }) {
  const status = useQuery(api.profileInquiries.inquiryStatusForProfile, { profileId });
  const create = useMutation(api.profileInquiries.createProfileInquiry);
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);

  if (!status?.signedIn) return null;

  if (!status.eligible) {
    return (
      <p className="flex items-start gap-2 rounded-2xl bg-gold/[0.06] px-4 py-3 text-xs leading-relaxed text-muted ring-1 ring-gold/15">
        <Crown className="mt-0.5 size-3.5 shrink-0 text-gold" aria-hidden />
        <span>
          Private concierge inquiries about profiles are exclusive to <span className="text-gold">Super VVIP</span> members.{" "}
          <Link href="/plans" className="text-ivory underline-offset-2 hover:underline">
            View plans
          </Link>
        </span>
      </p>
    );
  }

  if (status.conversationId) {
    return (
      <Button asChild variant="outline" size="lg" className="w-full">
        <Link href={`/dashboard/inquiries/${status.conversationId}`}>
          <MessageCircleQuestion /> Continue your inquiry
        </Link>
      </Button>
    );
  }

  const submit = async () => {
    setBusy(true);
    try {
      const { conversationId } = await create({ profileId, message: text.trim() || undefined });
      setOpen(false);
      router.push(`/dashboard/inquiries/${conversationId}`);
    } catch (err) {
      toast.error(errorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <Button variant="outline" size="lg" className="w-full" onClick={() => setOpen(true)}>
        <MessageCircleQuestion /> Ask Admin About This Profile
      </Button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent
          title="Ask our concierge"
          description={`A private conversation with our admin team about ${profileName}. This does not use a contact credit and does not unlock the profile.`}
        >
          <div className="flex flex-wrap gap-2">
            {SUGGESTIONS.map((s) => (
              <button
                key={s}
                type="button"
                onClick={() => setText(s)}
                className={cn(
                  "rounded-full px-3 py-1.5 text-left text-xs ring-1 transition",
                  text === s ? "bg-gold/15 text-gold ring-gold/40" : "text-ivory/80 ring-line hover:ring-gold/30 hover:text-ivory",
                )}
              >
                {s}
              </button>
            ))}
          </div>
          <label htmlFor="inquiry-first-message" className="sr-only">
            Your question
          </label>
          <Textarea
            id="inquiry-first-message"
            className="mt-4"
            rows={4}
            maxLength={MAX_MESSAGE_LENGTH}
            placeholder="Write your question…"
            value={text}
            onChange={(e) => setText(e.target.value)}
          />
          <Button className="mt-5 w-full" size="lg" loading={busy} disabled={!text.trim()} onClick={submit}>
            Send to concierge
          </Button>
        </DialogContent>
      </Dialog>
    </>
  );
}
