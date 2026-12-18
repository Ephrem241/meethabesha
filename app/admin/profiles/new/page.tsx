"use client";

import { useMutation } from "@/lib/rpc/react";
import { ArrowDown, ArrowUp, ImagePlus, ScanFace, Star, Trash2 } from "lucide-react";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { ConsentFields, EMPTY_CONSENT, type ConsentValue } from "@/components/admin/consent-fields";
import { EMPTY_BASICS, ProfileBasicsFields, validateBasics, type ProfileBasics } from "@/components/admin/profile-basics";
import { ACCEPTED_IMAGES, checkImage, uploadImages } from "@/lib/upload";
import { Button } from "@/components/ui/button";
import { Field, Input } from "@/components/ui/input";
import { Card, PageHeader } from "@/components/ui/misc";
import { api } from "@/convex/_generated/api";
import { errorMessage } from "@/lib/errors";

/** A picked original with a local preview (shown only to this admin, in this browser). */
type Picked = { file: File; previewUrl: string };

export default function NewProfilePage() {
  const router = useRouter();
  const create = useMutation(api.adminProfiles.create);
  const getUploadUrl = useMutation(api.adminProfiles.generateUploadUrl);
  const [basics, setBasics] = useState<ProfileBasics>(EMPTY_BASICS);
  const [contact, setContact] = useState({ phone: "", whatsapp: "", alternativeContact: "" });
  const [consent, setConsent] = useState<ConsentValue>(EMPTY_CONSENT);
  const [photos, setPhotos] = useState<Picked[]>([]);
  const [busy, setBusy] = useState(false);

  const photosRef = useRef(photos);
  photosRef.current = photos;
  useEffect(() => () => photosRef.current.forEach((p) => URL.revokeObjectURL(p.previewUrl)), []);

  const addFiles = (files: File[]) => {
    const ok: Picked[] = [];
    for (const file of files) {
      try {
        checkImage(file);
        ok.push({ file, previewUrl: URL.createObjectURL(file) });
      } catch (err) {
        toast.error(err instanceof Error ? err.message : "This file can't be used.");
      }
    }
    setPhotos((ps) => [...ps, ...ok]);
  };

  const move = (i: number, d: -1 | 1) =>
    setPhotos((ps) => {
      const next = [...ps];
      const j = i + d;
      if (j < 0 || j >= next.length) return ps;
      [next[i], next[j]] = [next[j], next[i]];
      return next;
    });

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    const err = validateBasics(basics);
    if (err) return toast.error(err);
    if (consent.consentStatus === "granted" && (!consent.consentSource.trim() || !consent.consentDate)) return toast.error("Granted consent needs a source and a date.");
    setBusy(true);
    try {
      // Only originals are uploaded; the server blurs faces and publishes each photo when it's done.
      const ids = await uploadImages(photos.map((p) => p.file), () => getUploadUrl());
      const { id, published, blockers } = await create({ ...basics, ...contact, ...consent, photos: ids.map((storageId) => ({ storageId })) });
      if (published) toast.success(photos.length ? "Profile published. Photos appear once their faces are blurred." : "Profile published");
      else toast.warning(`Saved as a draft: ${blockers.join(" ")}`, { duration: 10000 });
      router.push(`/admin/profiles/${id}`);
    } catch (err) {
      toast.error(err instanceof Error && !("data" in err) ? err.message : errorMessage(err));
      setBusy(false);
    }
  };

  return (
    <form onSubmit={submit} className="mx-auto max-w-3xl space-y-5">
      <PageHeader eyebrow="Profiles" title="New profile" description="Create profiles only with the documented permission of the person represented. A profile goes live as soon as it's created, provided consent is recorded below and the person's age (21+) has been verified from a document." />
      <Card>
        <h2 className="mb-4 font-display text-xl">Basic information</h2>
        <ProfileBasicsFields value={basics} onChange={setBasics} />
      </Card>
      <Card>
        <h2 className="font-display text-xl">Photographs</h2>
        <p className="mt-1 text-sm text-muted">The first photo is the main photo. JPEG, PNG, WebP or AVIF up to 8 MB each.</p>
        <p className="mt-2 flex items-start gap-2 rounded-xl bg-gold/[0.06] p-3 text-xs leading-relaxed text-ivory/80 ring-1 ring-gold/20">
          <ScanFace className="mt-px size-4 shrink-0 text-gold" />
          After you save, our server finds and blurs every face (hair to chin; the body stays visible). Customers only ever see the blurred version, and each photo stays hidden until it&apos;s done. You can check each result, and place the blur by hand, on the profile page.
        </p>
        <div className="mt-4 grid grid-cols-1 gap-3 min-[440px]:grid-cols-2 sm:grid-cols-4">
          {photos.map((p, i) => (
            <div key={p.previewUrl} className="relative overflow-hidden rounded-xl ring-1 ring-line">
              {/* Local preview of the admin's own file; it never leaves this browser except as the private original. */}
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={p.previewUrl} alt={`Upload preview ${i + 1}`} className="aspect-[3/4] w-full object-cover" />
              {i === 0 && <span className="absolute left-1.5 top-1.5 rounded-full bg-gold px-2 py-0.5 text-[10px] font-semibold text-midnight">Main</span>}
              <span className="absolute right-1.5 top-1.5 rounded-full bg-black/65 px-2 py-0.5 text-[10px] text-ivory/90">Original · private</span>
              <div className="absolute inset-x-0 bottom-0 flex justify-between bg-black/60 p-1">
                <button type="button" onClick={() => move(i, -1)} disabled={i === 0} className="grid size-10 place-items-center rounded-lg sm:size-8 disabled:opacity-30" aria-label="Move earlier"><ArrowUp className="size-4 -rotate-90" /></button>
                {i !== 0 && <button type="button" onClick={() => setPhotos((ps) => [ps[i], ...ps.filter((_, j) => j !== i)])} className="grid size-10 place-items-center rounded-lg sm:size-8" aria-label="Make main photo"><Star className="size-4" /></button>}
                <button type="button" onClick={() => { URL.revokeObjectURL(p.previewUrl); setPhotos((ps) => ps.filter((_, j) => j !== i)); }} className="grid size-10 place-items-center rounded-lg sm:size-8 text-error" aria-label="Remove photo"><Trash2 className="size-4" /></button>
                <button type="button" onClick={() => move(i, 1)} disabled={i === photos.length - 1} className="grid size-10 place-items-center rounded-lg sm:size-8 disabled:opacity-30" aria-label="Move later"><ArrowDown className="size-4 -rotate-90" /></button>
              </div>
            </div>
          ))}
          {photos.length < 12 && (
            <label className="grid aspect-[3/4] cursor-pointer place-items-center rounded-xl border-2 border-dashed border-line text-muted transition hover:border-gold/50 hover:text-ivory">
              <span className="flex flex-col items-center gap-2 text-sm"><ImagePlus className="size-6" /> Add photos</span>
              <input
                type="file"
                accept={ACCEPTED_IMAGES}
                multiple
                className="sr-only"
                onChange={(e) => {
                  const files = Array.from(e.target.files ?? []).slice(0, 12 - photos.length);
                  e.target.value = "";
                  addFiles(files);
                }}
              />
            </label>
          )}
        </div>
      </Card>
      <Card>
        <h2 className="font-display text-xl">Private contact information</h2>
        <p className="mt-1 text-sm text-muted">Stored separately and only revealed to customers who unlock this profile.</p>
        <div className="mt-4 grid gap-4 sm:grid-cols-2">
          <Field label="Phone number" htmlFor="ct-phone"><Input id="ct-phone" type="tel" placeholder="+251 9..." value={contact.phone} onChange={(e) => setContact({ ...contact, phone: e.target.value })} /></Field>
          <Field label="WhatsApp number" htmlFor="ct-wa"><Input id="ct-wa" type="tel" placeholder="+251 9..." value={contact.whatsapp} onChange={(e) => setContact({ ...contact, whatsapp: e.target.value })} /></Field>
          <Field label="Alternative contact (optional)" htmlFor="ct-alt" className="sm:col-span-2"><Input id="ct-alt" maxLength={120} placeholder="e.g. Telegram @username" value={contact.alternativeContact} onChange={(e) => setContact({ ...contact, alternativeContact: e.target.value })} /></Field>
        </div>
      </Card>
      <Card>
        <h2 className="mb-4 font-display text-xl">Consent</h2>
        <ConsentFields value={consent} onChange={setConsent} />
      </Card>
      <div className="flex justify-end gap-2 pb-10">
        <Button type="button" variant="ghost" onClick={() => router.back()}>Cancel</Button>
        <Button type="submit" loading={busy}>Create and publish</Button>
      </div>
    </form>
  );
}
