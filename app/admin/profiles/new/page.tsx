"use client";

import { useMutation } from "convex/react";
import { ArrowDown, ArrowUp, Crosshair, Eye, EyeOff, ImagePlus, Loader2, ScanFace, Star, Trash2 } from "lucide-react";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { ConsentFields, EMPTY_CONSENT, type ConsentValue } from "@/components/admin/consent-fields";
import { HeadPicker } from "@/components/admin/head-picker";
import { EMPTY_BASICS, ProfileBasicsFields, validateBasics, type ProfileBasics } from "@/components/admin/profile-basics";
import { blurLabel, type ManualHead } from "@/lib/face-blur";
import { blurAtHeads, blurWholePhoto, preparePhoto, releasePhoto, uploadPreparedPhotos, type PreparedPhoto } from "@/lib/profile-photos";
import { ACCEPTED_IMAGES } from "@/lib/upload";
import { Button } from "@/components/ui/button";
import { Field, Input } from "@/components/ui/input";
import { Card, PageHeader } from "@/components/ui/misc";
import { api } from "@/convex/_generated/api";
import { errorMessage } from "@/lib/errors";

export default function NewProfilePage() {
  const router = useRouter();
  const create = useMutation(api.adminProfiles.create);
  const getUploadUrl = useMutation(api.adminProfiles.generateUploadUrl);
  const [basics, setBasics] = useState<ProfileBasics>(EMPTY_BASICS);
  const [contact, setContact] = useState({ phone: "", whatsapp: "", alternativeContact: "" });
  const [consent, setConsent] = useState<ConsentValue>(EMPTY_CONSENT);
  const [photos, setPhotos] = useState<PreparedPhoto[]>([]);
  const [processing, setProcessing] = useState(0);
  const [showOriginal, setShowOriginal] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const photosRef = useRef(photos);
  photosRef.current = photos;
  useEffect(() => () => photosRef.current.forEach(releasePhoto), []);

  /** Blurs faces locally as soon as photos are picked, so the preview shows what customers will see. */
  const addFiles = async (files: File[]) => {
    setProcessing((n) => n + files.length);
    for (const file of files) {
      try {
        const prepared = await preparePhoto(file);
        setPhotos((ps) => [...ps, prepared]);
      } catch (err) {
        toast.error(err instanceof Error ? err.message : "Could not process this photo.");
      } finally {
        setProcessing((n) => n - 1);
      }
    }
  };

  const blurWhole = async (i: number) => {
    const next = await blurWholePhoto(photos[i]);
    setPhotos((ps) => ps.map((p, j) => (j === i ? next : p)));
  };

  /** Index of the photo whose blur is being placed by hand. */
  const [picking, setPicking] = useState<number | null>(null);
  const [placing, setPlacing] = useState(false);
  const placeHeads = async (heads: ManualHead[]) => {
    if (picking === null) return;
    setPlacing(true);
    try {
      const next = await blurAtHeads(photos[picking], heads);
      setPhotos((ps) => ps.map((p, j) => (j === picking ? next : p)));
      setPicking(null);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not blur this photo.");
    } finally {
      setPlacing(false);
    }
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
    if (processing > 0) return toast.error("Please wait until all photos are processed.");
    setBusy(true);
    try {
      const uploaded = await uploadPreparedPhotos(photos, () => getUploadUrl());
      const { id, published, blockers } = await create({ ...basics, ...contact, ...consent, photos: uploaded });
      if (published) toast.success("Profile published");
      else toast.warning(`Saved as a draft: ${blockers.join(" ")}`, { duration: 10000 });
      router.push(`/admin/profiles/${id}`);
    } catch (err) {
      toast.error(err instanceof Error && !("data" in err) ? err.message : errorMessage(err));
      setBusy(false);
    }
  };

  return (
    <form onSubmit={submit} className="mx-auto max-w-3xl space-y-5">
      <PageHeader eyebrow="Profiles" title="New profile" description="Create profiles only with the documented permission of the person represented. A profile goes live as soon as it's created, provided consent is recorded below and the person's age (18+) has been verified from a document." />
      <Card>
        <h2 className="mb-4 font-display text-xl">Basic information</h2>
        <ProfileBasicsFields value={basics} onChange={setBasics} />
      </Card>
      <Card>
        <h2 className="font-display text-xl">Photographs</h2>
        <p className="mt-1 text-sm text-muted">The first photo is the main photo. JPEG, PNG, WebP or AVIF up to 8 MB each. Heads are blurred automatically from the hair to the chin; the neck and body stay visible. Previews show what customers will see — use “Place blur” to fix any photo.</p>
        <div className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-4">
          {photos.map((p, i) => (
            <div key={p.originalUrl} className="relative overflow-hidden rounded-xl ring-1 ring-line">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={showOriginal === p.originalUrl ? p.originalUrl : p.blurredUrl} alt={`Upload preview ${i + 1}`} className="aspect-[3/4] w-full object-cover" />
              {i === 0 && <span className="absolute left-1.5 top-1.5 rounded-full bg-gold px-2 py-0.5 text-[10px] font-semibold text-midnight">Main</span>}
              <button type="button" onClick={() => setShowOriginal(showOriginal === p.originalUrl ? null : p.originalUrl)} className="absolute right-1.5 top-1.5 grid size-7 place-items-center rounded-full bg-black/60" aria-label={showOriginal === p.originalUrl ? "Show customer view" : "Show original"} title={showOriginal === p.originalUrl ? "Show customer view" : "Show original"}>
                {showOriginal === p.originalUrl ? <EyeOff className="size-3.5" /> : <Eye className="size-3.5" />}
              </button>
              <div className="absolute inset-x-0 bottom-10 flex flex-wrap items-center justify-between gap-1 bg-black/60 px-2 py-1 text-[11px]">
                <span className={`w-full ${p.blurred.mode === "heads" ? "text-success" : "text-warning"}`}>{blurLabel(p.blurred)}</span>
                <button type="button" onClick={() => setPicking(i)} className={`inline-flex items-center gap-1 underline-offset-2 hover:underline ${p.blurred.needsManual ? "font-semibold text-warning" : "text-ivory/90"}`} title="Tap the head to choose exactly where to blur">
                  <Crosshair className="size-3" /> Place blur
                </button>
                {p.blurred.mode === "heads" && (
                  <button type="button" onClick={() => blurWhole(i)} className="inline-flex items-center gap-1 text-ivory/90 underline-offset-2 hover:underline" title="Blur the entire photo">
                    <ScanFace className="size-3" /> Blur all
                  </button>
                )}
              </div>
              <div className="absolute inset-x-0 bottom-0 flex justify-between bg-black/60 p-1">
                <button type="button" onClick={() => move(i, -1)} disabled={i === 0} className="grid size-8 place-items-center rounded-lg disabled:opacity-30" aria-label="Move earlier"><ArrowUp className="size-4 -rotate-90" /></button>
                {i !== 0 && <button type="button" onClick={() => setPhotos((ps) => [ps[i], ...ps.filter((_, j) => j !== i)])} className="grid size-8 place-items-center rounded-lg" aria-label="Make main photo"><Star className="size-4" /></button>}
                <button type="button" onClick={() => { releasePhoto(p); setPhotos((ps) => ps.filter((_, j) => j !== i)); }} className="grid size-8 place-items-center rounded-lg text-error" aria-label="Remove photo"><Trash2 className="size-4" /></button>
                <button type="button" onClick={() => move(i, 1)} disabled={i === photos.length - 1} className="grid size-8 place-items-center rounded-lg disabled:opacity-30" aria-label="Move later"><ArrowDown className="size-4 -rotate-90" /></button>
              </div>
            </div>
          ))}
          {processing > 0 && (
            <div className="grid aspect-[3/4] place-items-center rounded-xl ring-1 ring-line">
              <span className="flex flex-col items-center gap-2 text-center text-xs text-muted"><Loader2 className="size-5 animate-spin text-gold" /> Blurring heads… ({processing})</span>
            </div>
          )}
          {photos.length + processing < 12 && (
            <label className="grid aspect-[3/4] cursor-pointer place-items-center rounded-xl border-2 border-dashed border-line text-muted transition hover:border-gold/50 hover:text-ivory">
              <span className="flex flex-col items-center gap-2 text-sm"><ImagePlus className="size-6" /> Add photos</span>
              <input
                type="file"
                accept={ACCEPTED_IMAGES}
                multiple
                className="sr-only"
                onChange={(e) => {
                  const files = Array.from(e.target.files ?? []).slice(0, 12 - photos.length - processing);
                  e.target.value = "";
                  void addFiles(files);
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
        <Button type="submit" loading={busy} disabled={processing > 0}>Create and publish</Button>
      </div>
      <HeadPicker
        src={picking !== null ? (photos[picking]?.originalUrl ?? null) : null}
        onOpenChange={(o) => !o && setPicking(null)}
        onApply={placeHeads}
        busy={placing}
      />
    </form>
  );
}
