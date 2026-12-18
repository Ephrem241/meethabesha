"use client";

import { useMutation, useQuery } from "@/lib/rpc/react";
import { AlertTriangle, ArrowDownToLine, ArrowLeft, ArrowRight, ArrowUpToLine, CheckCircle2, Crosshair, ExternalLink, Eye, EyeOff, ImagePlus, Loader2, Pencil, Pin, RefreshCcw, ScanFace, ShieldAlert, Star, Trash2 } from "lucide-react";
import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { toast } from "sonner";
import { ConsentFields, type ConsentValue } from "@/components/admin/consent-fields";
import { HeadPicker } from "@/components/admin/head-picker";
import { MeetingSetupCard } from "@/components/admin/meeting-setup-card";
import type { ManualHead } from "@/lib/head-region";
import { ACCEPTED_IMAGES, uploadImages } from "@/lib/upload";
import { ProfilePhoto } from "@/components/profile/profile-photo";
import { TierBadge } from "@/components/profile/tier-badge";
import { Button } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/ui/dialog";
import { Field, Input, Select, Textarea } from "@/components/ui/input";
import { Badge, Card, Skeleton, Switch } from "@/components/ui/misc";
import { StatusBadge } from "@/components/ui/status-badge";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { useImageBucket } from "@/hooks/use-image-bucket";
import { errorMessage } from "@/lib/errors";
import { formatDate, formatDateTime, humanize } from "@/lib/utils";

type PubStatus = "draft" | "published" | "hidden" | "archived";
type VerStatus = "unverified" | "pending" | "verified" | "rejected";

function useRun() {
  const [busy, setBusy] = useState<string | null>(null);
  const run = async (key: string, fn: () => Promise<unknown>, ok?: string) => {
    setBusy(key);
    try {
      await fn();
      if (ok) toast.success(ok);
      return true;
    } catch (err) {
      toast.error(err instanceof Error && !("data" in err) && !err.message.includes("Convex") ? err.message : errorMessage(err));
      return false;
    } finally {
      setBusy(null);
    }
  };
  return { busy, run };
}

export default function AdminProfileDetail() {
  const { id } = useParams<{ id: Id<"profiles"> }>();
  // Photo URLs are short-lived signed links; the bucket refreshes them before they expire.
  const bucket = useImageBucket();
  const data = useQuery(api.adminProfiles.get, { id, bucket });
  const history = useQuery(api.adminProfiles.history, { id });
  const router = useRouter();
  const { busy, run } = useRun();
  const setPublication = useMutation(api.adminProfiles.setPublication);
  const setFeatured = useMutation(api.adminProfiles.setFeatured);
  const setPlacement = useMutation(api.adminProfiles.setPlacement);
  const setVerification = useMutation(api.adminProfiles.setVerification);
  const updateConsent = useMutation(api.adminProfiles.updateConsent);
  const updateContact = useMutation(api.adminProfiles.updateContact);
  const addPhotos = useMutation(api.adminProfiles.addPhotos);
  const removePhoto = useMutation(api.adminProfiles.removePhoto);
  const reorderPhotos = useMutation(api.adminProfiles.reorderPhotos);
  const getUploadUrl = useMutation(api.adminProfiles.generateUploadUrl);
  const requestReprocess = useMutation(api.adminProfiles.requestReprocess);
  const remove = useMutation(api.adminProfiles.remove);
  const [showOriginal, setShowOriginal] = useState<Id<"_storage"> | null>(null);
  /** The photo whose blur is being placed by hand. */
  const [picking, setPicking] = useState<{ storageId: Id<"_storage">; url: string } | null>(null);

  const [ver, setVer] = useState<{ status: VerStatus; notes: string }>({ status: "unverified", notes: "" });
  const [consent, setConsent] = useState<ConsentValue | null>(null);
  const [contact, setContact] = useState<{ phone: string; whatsapp: string; alternativeContact: string } | null>(null);
  const [confirmPub, setConfirmPub] = useState<PubStatus | null>(null);
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [deleteName, setDeleteName] = useState("");
  const [removeTarget, setRemoveTarget] = useState<Id<"_storage"> | null>(null);

  useEffect(() => {
    if (!data) return;
    setVer({ status: data.profile.verificationStatus, notes: data.profile.verificationNotes });
    if (data.consent)
      setConsent({
        consentStatus: data.consent.consentStatus,
        consentSource: data.consent.consentSource,
        consentDate: data.consent.consentDate,
        consentNotes: data.consent.consentNotes,
        photoConsent: data.consent.photoConsent,
        ageVerified: data.consent.ageVerified,
        ageVerificationMethod: data.consent.ageVerificationMethod,
      });
    if (data.contact) setContact(data.contact);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [data?.profile.updatedAt, data?.consent?.consentReviewedAt]);

  if (data === undefined) return <div className="space-y-4"><Skeleton className="h-12 w-1/2" /><Skeleton className="h-64" /></div>;
  if (data === null) return <p className="text-muted">Profile not found. <Link href="/admin/profiles" className="text-gold">Back to profiles</Link></p>;

  const { profile: p, photos, permissions: can } = data;
  const order = photos.map((ph) => ph.storageId);
  const movePhoto = (i: number, d: -1 | 1) => {
    const j = i + d;
    if (j < 0 || j >= order.length) return;
    const next = [...order];
    [next[i], next[j]] = [next[j], next[i]];
    run("reorder", () => reorderPhotos({ id, storageIds: next }));
  };

  /** Uploads the originals; the server blurs every face and publishes each photo when it's done. */
  const uploadNewPhotos = (files: File[]) =>
    run("upload", async () => {
      const ids = await uploadImages(files, () => getUploadUrl());
      await addPhotos({ id, photos: ids.map((storageId) => ({ storageId })) });
    }, "Photos uploaded. Faces are being blurred on the server.");

  /** Asks the server to re-make the customer photo: detect again, blur everything, or blur where placed. */
  const reprocess = (storageId: Id<"_storage">, mode: "auto" | "whole" | "manual", manualHeads?: ManualHead[]) =>
    run(`blur:${storageId}`, () => requestReprocess({ id, storageId, mode, manualHeads }), "Re-blurring on the server…");

  const placeHeads = async (heads: ManualHead[]) => {
    if (picking && (await reprocess(picking.storageId, "manual", heads))) setPicking(null);
  };

  const pin = (placement: "none" | "top" | "bottom") =>
    run(`pin:${placement}`, () => setPlacement({ id, placement }), placement === "top" ? "Pinned to the top of Discover" : placement === "bottom" ? "Pinned to the bottom of Discover" : "Unpinned");
  const pinStatus =
    p.placement === "top" ? `Pinned to the top since ${formatDateTime(p.pinnedAt!)}. The most recent top pin is shown first.`
    : p.placement === "bottom" ? `Pinned to the bottom since ${formatDateTime(p.pinnedAt!)}. The most recent bottom pin is shown last.`
    : "Not pinned: sorted with the other profiles, newest first.";

  const pubActions: { status: PubStatus; label: string; variant: "primary" | "secondary" | "danger" }[] = [];
  if (p.publicationStatus !== "published") pubActions.push({ status: "published", label: "Publish", variant: "primary" });
  if (p.publicationStatus === "published") pubActions.push({ status: "hidden", label: "Hide", variant: "secondary" });
  if (p.publicationStatus === "hidden" || p.publicationStatus === "archived") pubActions.push({ status: "draft", label: "Move to draft", variant: "secondary" });
  if (p.publicationStatus !== "archived") pubActions.push({ status: "archived", label: "Archive", variant: "danger" });

  return (
    <div className="mx-auto max-w-5xl">
      <Link href="/admin/profiles" className="mb-4 inline-flex items-center gap-2 text-sm text-muted hover:text-ivory"><ArrowLeft className="size-4" /> Profiles</Link>
      <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <h1 className="font-display text-3xl sm:text-4xl">{p.displayName}</h1>
            {p.isDemo && <Badge tone="warning">Demo data</Badge>}
            {p.placement !== "none" && <Badge tone="gold"><Pin /> Pinned to {p.placement}</Badge>}
            <span title="Members of this tier or higher see this profile in full"><TierBadge tier={p.category} size="md" /></span>
            {data.consent && !data.consent.ageVerified && <Badge tone="error">Age not verified</Badge>}
          </div>
          <p className="mt-1 text-sm text-muted">{p.age} · {p.city} · created {formatDate(p.createdAt)} · {data.stats.unlockCount} unlocks · {data.stats.openReports} open reports</p>
          <div className="mt-3 flex flex-wrap gap-2"><StatusBadge status={p.publicationStatus} /><StatusBadge status={p.verificationStatus} />{data.consent && <StatusBadge status={data.consent.consentStatus} />}</div>
        </div>
        <div className="flex flex-wrap gap-2">
          {p.publicationStatus === "published" && <Button asChild variant="ghost" size="sm"><Link href={`/profiles/${p._id}`} target="_blank"><ExternalLink /> View public</Link></Button>}
          {can.canEdit && <Button asChild variant="secondary" size="sm"><Link href={`/admin/profiles/${p._id}/edit`}><Pencil /> Edit details</Link></Button>}
        </div>
      </div>

      {can.canEdit && (
        <Card className="mt-6">
          <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <h2 className="font-medium">Publication</h2>
              <p className="text-sm text-muted">{p.publishedAt ? `First published ${formatDate(p.publishedAt)}` : "Never published"}</p>
            </div>
            <div className="flex flex-wrap gap-2">
              {pubActions.map((a) => (
                <Button key={a.status} size="sm" variant={a.variant} disabled={a.status === "published" && data.publishBlockers.length > 0} onClick={() => setConfirmPub(a.status)}>{a.label}</Button>
              ))}
            </div>
          </div>
          {data.publishBlockers.length > 0 && p.publicationStatus !== "published" && (
            <div className="mt-4 rounded-xl bg-warning/10 p-4 text-sm text-warning ring-1 ring-warning/30">
              <div className="flex items-center gap-2 font-medium"><AlertTriangle className="size-4" /> Not ready to publish</div>
              <ul className="mt-2 list-disc space-y-1 pl-5">{data.publishBlockers.map((b) => <li key={b}>{b}</li>)}</ul>
            </div>
          )}
          {p.publicationStatus === "published" && (
            <div className="mt-4 rounded-xl bg-midnight/40 p-4 ring-1 ring-line">
              <Switch checked={p.featured} disabled={busy === "feature"} onCheckedChange={(v) => run("feature", () => setFeatured({ id, featured: v }), v ? "Now a free sample" : "No longer a free sample")} label="Free sample on homepage" description="Turn on for as many profiles as you like. Anyone can preview them without a membership; unlocking still needs a membership that covers the profile's category. Faces stay blurred for visitors." />
            </div>
          )}
          <div className="mt-4 flex flex-col gap-3 rounded-xl bg-midnight/40 p-4 ring-1 ring-line sm:flex-row sm:items-center sm:justify-between">
            <div>
              <p className="text-sm font-medium">Pin in Discover</p>
              <p className="mt-0.5 text-sm text-muted">{pinStatus}{p.publicationStatus !== "published" && " It takes effect once the profile is published."}</p>
            </div>
            <div className="flex flex-wrap gap-2">
              <Button size="sm" variant={p.placement === "top" ? "gold" : "secondary"} loading={busy === "pin:top"} disabled={!!busy} onClick={() => pin("top")} title={p.placement === "top" ? "Move above the other top pins" : undefined}>
                {busy !== "pin:top" && <ArrowUpToLine />} {p.placement === "top" ? "Move to #1" : "Pin to top"}
              </Button>
              {p.placement !== "none" && <Button size="sm" variant="ghost" loading={busy === "pin:none"} disabled={!!busy} onClick={() => pin("none")}>Unpin</Button>}
              <Button size="sm" variant={p.placement === "bottom" ? "gold" : "secondary"} loading={busy === "pin:bottom"} disabled={!!busy} onClick={() => pin("bottom")} title={p.placement === "bottom" ? "Move below the other bottom pins" : undefined}>
                {busy !== "pin:bottom" && <ArrowDownToLine />} {p.placement === "bottom" ? "Move to last" : "Pin to bottom"}
              </Button>
            </div>
          </div>
        </Card>
      )}

      <Card className="mt-5">
        <div className="flex items-center justify-between">
          <h2 className="font-display text-xl">Photographs</h2>
          {can.canEdit && photos.length < 12 && (
            <label className="inline-flex h-9 cursor-pointer items-center gap-2 rounded-full bg-ivory/8 px-3.5 text-sm ring-1 ring-line hover:bg-ivory/12">
              <ImagePlus className="size-4" /> {busy === "upload" ? "Uploading…" : "Add photos"}
              <input type="file" accept={ACCEPTED_IMAGES} multiple className="sr-only" disabled={busy === "upload"} onChange={(e) => {
                const files = Array.from(e.target.files ?? []).slice(0, 12 - photos.length);
                e.target.value = "";
                if (files.length) uploadNewPhotos(files);
              }} />
            </label>
          )}
        </div>
        <p className="mt-1 text-sm text-muted">
          Visitors and members whose plan doesn&apos;t include this profile see the server-blurred photo: each head is blurred from the hair to the chin and the body stays visible.
          Members whose active membership includes this profile&apos;s category see the originals. A photo stays hidden until the server has blurred it; if no face is found it&apos;s held for review. Use the eye icon to compare, and “Place” to choose the blur spot yourself.
        </p>
        {photos.length === 0 ? <p className="mt-3 text-sm text-muted">No photos yet. A monogram is shown publicly instead.</p> : (
          <div className="mt-4 grid grid-cols-1 gap-3 min-[440px]:grid-cols-2 sm:grid-cols-4">
            {photos.map((ph, i) => {
              const showingOriginal = !!ph.url && (showOriginal === ph.storageId || !ph.blurredUrl);
              return (
              <div key={ph.storageId} className={`relative overflow-hidden rounded-xl ring-1 ${ph.state === "live" ? "ring-line" : ph.state === "processing" ? "ring-gold/40" : "ring-error/50"}`}>
                <ProfilePhoto src={showingOriginal ? ph.url : ph.blurredUrl} unoptimized name={p.displayName} sizes="200px" className="aspect-[3/4] w-full" />
                {i === 0 && <span className="absolute left-1.5 top-1.5 rounded-full bg-gold px-2 py-0.5 text-[10px] font-semibold text-midnight">Main</span>}
                {ph.blurredUrl && ph.url && (
                  <button onClick={() => setShowOriginal(showOriginal === ph.storageId ? null : ph.storageId)} className="absolute right-1.5 top-1.5 grid size-10 place-items-center rounded-full bg-black/60 sm:size-7" aria-label={showOriginal === ph.storageId ? "Show customer view" : "Show original"} title={showOriginal === ph.storageId ? "Show customer view" : "Show original"}>
                    {showOriginal === ph.storageId ? <EyeOff className="size-3.5" /> : <Eye className="size-3.5" />}
                  </button>
                )}
                {showingOriginal && <span className="absolute right-1.5 top-[3.25rem] rounded-full bg-black/70 px-2 py-0.5 text-[10px] text-ivory/90 sm:top-10">Original · staff only</span>}
                <PhotoStatus state={ph.state} heads={ph.heads} mode={ph.blurMode} outdated={ph.outdated} error={ph.error} />
                {can.canEdit && (
                  <div className="absolute inset-x-0 bottom-12 flex flex-wrap justify-between gap-x-2 gap-y-0.5 bg-black/70 px-2 py-1 text-xs sm:bottom-10 sm:text-[11px] [&>button]:min-h-9 sm:[&>button]:min-h-0">
                    <button onClick={() => reprocess(ph.storageId, "auto")} disabled={!!busy || ph.state === "processing"} className="inline-flex items-center gap-1 hover:underline disabled:opacity-50" title="Detect faces again on the server"><ScanFace className="size-3" /> Re-detect</button>
                    <button onClick={() => ph.url && setPicking({ storageId: ph.storageId, url: ph.url })} disabled={!!busy || !ph.url || ph.state === "processing"} className="inline-flex items-center gap-1 hover:underline disabled:opacity-50" title="Tap each head to choose exactly where to blur"><Crosshair className="size-3" /> Place</button>
                    <button onClick={() => reprocess(ph.storageId, "whole")} disabled={!!busy || ph.state === "processing"} className="hover:underline disabled:opacity-50" title="Blur the entire photo">{busy === `blur:${ph.storageId}` ? "Sending…" : "Blur all"}</button>
                  </div>
                )}
                {can.canEdit && (
                  <div className="absolute inset-x-0 bottom-0 flex justify-between bg-black/65 p-1">
                    <button onClick={() => movePhoto(i, -1)} disabled={i === 0 || !!busy} className="grid size-10 place-items-center rounded-lg sm:size-8 disabled:opacity-30" aria-label="Move earlier"><ArrowLeft className="size-4" /></button>
                    {i !== 0 && <button onClick={() => run("reorder", () => reorderPhotos({ id, storageIds: [ph.storageId, ...order.filter((s) => s !== ph.storageId)] }), "Main photo updated")} disabled={!!busy} className="grid size-10 place-items-center rounded-lg sm:size-8" aria-label="Make main photo"><Star className="size-4" /></button>}
                    <button onClick={() => setRemoveTarget(ph.storageId)} disabled={!!busy} className="grid size-10 place-items-center rounded-lg sm:size-8 text-error" aria-label="Delete photo"><Trash2 className="size-4" /></button>
                    <button onClick={() => movePhoto(i, 1)} disabled={i === photos.length - 1 || !!busy} className="grid size-10 place-items-center rounded-lg sm:size-8 disabled:opacity-30" aria-label="Move later"><ArrowRight className="size-4" /></button>
                  </div>
                )}
              </div>
              );
            })}
          </div>
        )}
      </Card>

      <div className="mt-5 grid gap-5 lg:grid-cols-2">
        {can.canVerify && (
          <Card>
            <h2 className="font-display text-xl">Verification</h2>
            <div className="mt-4 space-y-4">
              <Field label="Status" htmlFor="v-status">
                <Select id="v-status" value={ver.status} onChange={(e) => setVer({ ...ver, status: e.target.value as VerStatus })}>
                  <option value="unverified">Unverified</option>
                  <option value="pending">Pending review</option>
                  <option value="verified">Verified</option>
                  <option value="rejected">Rejected</option>
                </Select>
              </Field>
              <Field label="Verification notes (internal)" htmlFor="v-notes"><Textarea id="v-notes" maxLength={1000} className="min-h-20" value={ver.notes} onChange={(e) => setVer({ ...ver, notes: e.target.value })} placeholder="How identity and details were checked" /></Field>
              {p.verifiedAt && <p className="text-xs text-muted">Verified {formatDateTime(p.verifiedAt)}</p>}
              <Button size="sm" loading={busy === "ver"} onClick={() => run("ver", () => setVerification({ id, status: ver.status, notes: ver.notes }), "Verification saved")}>Save verification</Button>
            </div>
          </Card>
        )}

        {can.canContacts && contact && (
          <Card>
            <h2 className="font-display text-xl">Private contact</h2>
            <p className="mt-1 text-xs text-muted">Visible to admins only. Changes are audit-logged without the numbers.</p>
            <div className="mt-4 space-y-4">
              <Field label="Phone" htmlFor="pc-phone" hint="Its first 4 digits show on the home page card, e.g. 0912*******."><Input id="pc-phone" type="tel" placeholder="+251 9..." disabled={!can.canEditContacts} value={contact.phone} onChange={(e) => setContact({ ...contact, phone: e.target.value })} /></Field>
              <Field label="WhatsApp" htmlFor="pc-wa"><Input id="pc-wa" type="tel" disabled={!can.canEditContacts} value={contact.whatsapp} onChange={(e) => setContact({ ...contact, whatsapp: e.target.value })} /></Field>
              <Field label="Alternative contact" htmlFor="pc-alt"><Input id="pc-alt" disabled={!can.canEditContacts} value={contact.alternativeContact} onChange={(e) => setContact({ ...contact, alternativeContact: e.target.value })} /></Field>
              {can.canEditContacts && <Button size="sm" loading={busy === "contact"} onClick={() => run("contact", () => updateContact({ id, ...contact }), "Contact saved")}>Save contact</Button>}
            </div>
          </Card>
        )}
      </div>

      {can.canConsent && consent && (
        <Card className="mt-5">
          <h2 className="font-display text-xl">Consent record</h2>
          <p className="mt-1 text-sm text-muted">Revoking consent (or withdrawing photo consent) immediately hides a published profile and stops contact sharing.{data.consent?.consentReviewedAt ? ` Last reviewed ${formatDateTime(data.consent.consentReviewedAt)}.` : ""}</p>
          {data.consent && !data.consent.hasPhone && !data.consent.hasWhatsapp && <p className="mt-2 text-xs text-warning">No phone or WhatsApp number recorded — customers won&apos;t be able to unlock a contact.</p>}
          <div className="mt-4"><ConsentFields value={consent} onChange={setConsent} /></div>
          <Button size="sm" className="mt-4" loading={busy === "consent"} onClick={() => run("consent", () => updateConsent({ id, ...consent }), "Consent saved")}>Save consent</Button>
        </Card>
      )}

      <MeetingSetupCard profileId={id} />

      <Card className="mt-5">
        <h2 className="font-display text-xl">History</h2>
        {!history ? <Skeleton className="mt-4 h-24" /> : history.length === 0 ? <p className="mt-2 text-sm text-muted">No changes recorded.</p> : (
          <ol className="mt-4 space-y-3 border-l border-line pl-5">
            {history.map((h) => (
              <li key={h._id} className="relative text-sm">
                <span className="absolute -left-[25px] top-1.5 size-2 rounded-full bg-rose" />
                <span className="font-medium">{humanize(h.action.replace("profile.", ""))}</span>
                <span className="text-muted"> · {h.adminName} · {formatDateTime(h.timestamp)}</span>
                {h.metadata && Object.keys(h.metadata).length > 0 && <div className="mt-0.5 break-all text-xs text-muted">{Object.entries(h.metadata as Record<string, unknown>).map(([k, v]) => `${k}: ${Array.isArray(v) ? v.join(", ") : String(v)}`).join(" · ")}</div>}
              </li>
            ))}
          </ol>
        )}
      </Card>

      {can.canDelete && (
        <Card className="mt-5 ring-1 ring-error/25">
          <h2 className="font-display text-xl">Delete permanently</h2>
          <p className="mt-1 text-sm text-muted">Retention rule: archive first. Deletion erases photos and contact details; unlock and report records are kept for accounting and moderation history.</p>
          <Button variant="danger" size="sm" className="mt-4" disabled={p.publicationStatus !== "archived"} onClick={() => setDeleteOpen(true)}><Trash2 /> Delete profile</Button>
        </Card>
      )}

      <ConfirmDialog
        open={!!confirmPub}
        onOpenChange={(o) => !o && setConfirmPub(null)}
        title={confirmPub ? `${confirmPub === "published" ? "Publish" : confirmPub === "hidden" ? "Hide" : confirmPub === "archived" ? "Archive" : "Move to draft"} this profile?` : ""}
        description={confirmPub === "published" ? "It will be visible in discovery and customers can unlock the contact. Confirm consent is documented and accurate." : "It will no longer be visible to customers."}
        tone={confirmPub === "archived" ? "danger" : "primary"}
        loading={busy === "pub"}
        onConfirm={async () => {
          if (!confirmPub) return;
          if (await run("pub", () => setPublication({ id, status: confirmPub }), "Status updated")) setConfirmPub(null);
        }}
      />
      <HeadPicker
        src={picking?.url ?? null}
        onOpenChange={(o) => !o && setPicking(null)}
        onApply={placeHeads}
        busy={!!picking && busy === `blur:${picking.storageId}`}
      />
      <ConfirmDialog open={!!removeTarget} onOpenChange={(o) => !o && setRemoveTarget(null)} title="Delete this photo?" description="It will be removed from storage permanently." tone="danger" confirmLabel="Delete photo" loading={busy === "rmphoto"}
        onConfirm={async () => { if (removeTarget && (await run("rmphoto", () => removePhoto({ id, storageId: removeTarget }), "Photo deleted"))) setRemoveTarget(null); }} />
      <ConfirmDialog open={deleteOpen} onOpenChange={setDeleteOpen} title="Delete profile permanently?" description={`Type "${p.displayName}" to confirm. This cannot be undone.`} tone="danger" confirmLabel="Delete forever" loading={busy === "delete"}
        onConfirm={async () => { if (await run("delete", () => remove({ id, confirmName: deleteName }), "Profile deleted")) router.replace("/admin/profiles"); }}>
        <Input value={deleteName} onChange={(e) => setDeleteName(e.target.value)} placeholder={p.displayName} aria-label="Display name to confirm" />
      </ConfirmDialog>
    </div>
  );
}

/** What customers get for this photo, from the server face-blur pipeline. */
function PhotoStatus({
  state,
  heads,
  mode,
  outdated,
  error,
}: {
  state: "processing" | "live" | "needs_review" | "failed";
  heads: number | null;
  mode: "auto" | "whole" | "manual";
  outdated: boolean;
  error: string | null;
}) {
  if (state === "processing") {
    return (
      <div className="absolute inset-x-2 top-1/3 rounded-lg bg-black/75 p-2 text-center text-[11px] text-gold">
        <Loader2 className="mx-auto mb-1 size-4 animate-spin" />
        Blurring faces on the server…
      </div>
    );
  }
  if (state === "needs_review" || state === "failed") {
    return (
      <div className="absolute inset-x-2 top-[22%] rounded-lg bg-black/80 p-2 text-center text-[11px] text-error">
        <ShieldAlert className="mx-auto mb-1 size-4" />
        <span className="font-semibold">{state === "needs_review" ? "Needs review" : "Processing failed"}</span> · hidden from customers
        {error && <span className="mt-0.5 block text-ivory/75">{error}</span>}
        <span className="mt-0.5 block text-ivory/75">Use Place or Blur all{state === "failed" ? ", or Re-detect to retry" : ""}.</span>
      </div>
    );
  }
  const label = mode === "whole" ? "whole photo blurred" : `${heads ?? 0} head${heads === 1 ? "" : "s"} blurred${mode === "manual" ? " (placed)" : ""}`;
  return (
    <span className="absolute left-1.5 top-[3.25rem] inline-flex max-w-[calc(100%-0.75rem)] items-center gap-1 truncate rounded-full bg-black/70 px-2 py-0.5 text-[10px] text-success sm:top-8">
      {outdated ? <RefreshCcw className="size-3" /> : <CheckCircle2 className="size-3" />} Live · {label}
      {outdated && <span className="text-gold"> · update queued</span>}
    </span>
  );
}
