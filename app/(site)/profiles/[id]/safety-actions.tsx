"use client";

import { useMutation } from "@/lib/rpc/react";
import { Ban, Flag } from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { ConfirmDialog, Dialog, DialogContent } from "@/components/ui/dialog";
import { Field, Select, Textarea } from "@/components/ui/input";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { errorMessage } from "@/lib/errors";

const REASONS = [
  ["fake_profile", "Looks fake or impersonating someone"],
  ["wrong_information", "Information is wrong"],
  ["contact_not_working", "Contact details don't work"],
  ["inappropriate_content", "Inappropriate content"],
  ["no_consent", "Shared without permission"],
  ["underage_concern", "May be under 21"],
  ["scam", "Scam or fraud"],
  ["other", "Something else"],
] as const;

export function SafetyActions({ profileId, profileName, isBlocked, signedIn }: { profileId: Id<"profiles">; profileName: string; isBlocked: boolean; signedIn: boolean }) {
  const [reportOpen, setReportOpen] = useState(false);
  const [blockOpen, setBlockOpen] = useState(false);
  const [reason, setReason] = useState<(typeof REASONS)[number][0]>("fake_profile");
  const [description, setDescription] = useState("");
  const [busy, setBusy] = useState(false);
  const report = useMutation(api.reports.create);
  const toggleBlock = useMutation(api.reports.toggleBlock);

  if (!signedIn) {
    return (
      <p className="text-xs text-muted">
        Concerned about this profile? <Link href="/login" className="text-gold hover:underline">Sign in to report it</Link>, or if it&apos;s you,{" "}
        <Link href="/removal-request" className="text-gold hover:underline">request a correction or removal</Link>.
      </p>
    );
  }

  return (
    <div className="flex flex-wrap gap-2">
      <Button variant="ghost" size="sm" onClick={() => setReportOpen(true)}><Flag /> Report</Button>
      <Button variant="ghost" size="sm" onClick={() => setBlockOpen(true)}><Ban /> {isBlocked ? "Unblock" : "Block"}</Button>

      <Dialog open={reportOpen} onOpenChange={setReportOpen}>
        <DialogContent title={`Report ${profileName}`} description="Reports are confidential and reviewed by our moderation team.">
          <form
            className="space-y-4"
            onSubmit={async (e) => {
              e.preventDefault();
              setBusy(true);
              try {
                await report({ profileId, reason, description: description || undefined });
                toast.success("Thanks — our team will review this report.");
                setReportOpen(false);
                setDescription("");
              } catch (err) {
                toast.error(errorMessage(err));
              } finally {
                setBusy(false);
              }
            }}
          >
            <Field label="Reason" htmlFor="r-reason">
              <Select id="r-reason" value={reason} onChange={(e) => setReason(e.target.value as typeof reason)}>
                {REASONS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
              </Select>
            </Field>
            <Field label="Details (optional)" htmlFor="r-desc">
              <Textarea id="r-desc" maxLength={1000} value={description} onChange={(e) => setDescription(e.target.value)} placeholder="Anything that helps us understand the problem" />
            </Field>
            <Button type="submit" className="w-full" loading={busy}>Submit report</Button>
          </form>
        </DialogContent>
      </Dialog>

      <ConfirmDialog
        open={blockOpen}
        onOpenChange={setBlockOpen}
        title={isBlocked ? `Unblock ${profileName}?` : `Block ${profileName}?`}
        description={isBlocked ? "They'll appear in your discovery results again." : "They won't appear in your discovery results. You can unblock at any time."}
        confirmLabel={isBlocked ? "Unblock" : "Block"}
        tone={isBlocked ? "primary" : "danger"}
        loading={busy}
        onConfirm={async () => {
          setBusy(true);
          try {
            const blocked = await toggleBlock({ profileId });
            toast.success(blocked ? "Profile blocked" : "Profile unblocked");
            setBlockOpen(false);
          } catch (err) {
            toast.error(errorMessage(err));
          } finally {
            setBusy(false);
          }
        }}
      />
    </div>
  );
}
