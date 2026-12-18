"use client";

import { useMutation, useQuery } from "@/lib/rpc/react";
import { ArrowLeft } from "lucide-react";
import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { toast } from "sonner";
import { ProfileBasicsFields, validateBasics, type ProfileBasics } from "@/components/admin/profile-basics";
import { Button } from "@/components/ui/button";
import { Card, PageHeader, Skeleton } from "@/components/ui/misc";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { errorMessage } from "@/lib/errors";

export default function EditProfilePage() {
  const { id } = useParams<{ id: Id<"profiles"> }>();
  const data = useQuery(api.adminProfiles.get, { id });
  const update = useMutation(api.adminProfiles.update);
  const router = useRouter();
  const [form, setForm] = useState<ProfileBasics | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (data && !form) {
      const p = data.profile;
      setForm({ displayName: p.displayName, dateOfBirth: p.dateOfBirth, gender: p.gender, city: p.city, approximateLocation: p.approximateLocation, bio: p.bio, interests: p.interests, languages: p.languages, datingIntentions: p.datingIntentions, category: p.category, placement: p.placement });
    }
  }, [data, form]);

  if (data === undefined || (data && !form)) return <Skeleton className="h-96" />;
  if (data === null) return <p className="text-muted">Profile not found.</p>;
  if (!data.permissions.canEdit) return <p className="text-muted">You don&apos;t have permission to edit profiles.</p>;

  return (
    <form
      className="mx-auto max-w-3xl"
      onSubmit={async (e) => {
        e.preventDefault();
        const err = validateBasics(form!);
        if (err) return toast.error(err);
        setBusy(true);
        try {
          await update({ id, ...form! });
          toast.success("Profile updated");
          router.push(`/admin/profiles/${id}`);
        } catch (err) {
          toast.error(errorMessage(err));
          setBusy(false);
        }
      }}
    >
      <Link href={`/admin/profiles/${id}`} className="mb-4 inline-flex items-center gap-2 text-sm text-muted hover:text-ivory"><ArrowLeft className="size-4" /> Back to profile</Link>
      <PageHeader eyebrow="Profiles" title={`Edit ${data.profile.displayName}`} description="Photos, contact details, consent and verification are managed on the profile page." />
      <Card><ProfileBasicsFields value={form!} onChange={setForm} /></Card>
      <div className="mt-5 flex justify-end gap-2 pb-10">
        <Button type="button" variant="ghost" onClick={() => router.back()}>Cancel</Button>
        <Button type="submit" loading={busy}>Save changes</Button>
      </div>
    </form>
  );
}
