"use client";

import { useMutation, useQuery } from "@/lib/rpc/react";
import type { FunctionReturnType } from "convex/server";
import { Pencil, Percent, Plus, Trash2 } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";
import { TierBadge } from "@/components/profile/tier-badge";
import { Button } from "@/components/ui/button";
import { ConfirmDialog, Dialog, DialogContent } from "@/components/ui/dialog";
import { Field, Input } from "@/components/ui/input";
import { Badge, EmptyState, PageHeader, Skeleton, Switch } from "@/components/ui/misc";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { MEMBERSHIP_TIERS, TIER_LABEL, type MembershipTier } from "@/convex/lib/tiers";
import { errorMessage } from "@/lib/errors";
import { formatDateTime } from "@/lib/utils";

type Discount = FunctionReturnType<typeof api.discounts.list>[number];
type Form = { id?: Id<"settings">; title: string; percent: string; tiers: MembershipTier[]; startsAt: string; endsAt: string; isActive: boolean };
const blank: Form = { title: "", percent: "", tiers: [...MEMBERSHIP_TIERS], startsAt: "", endsAt: "", isActive: true };

/** Timestamp ↔ value of a datetime-local input, in the admin's own time zone. */
function toInput(ts: number | null) {
  return ts === null ? "" : new Date(ts - new Date(ts).getTimezoneOffset() * 60_000).toISOString().slice(0, 16);
}
const fromInput = (s: string) => (s ? new Date(s).getTime() : null);

function status(d: Discount): { label: string; tone: "success" | "gold" | "neutral" } {
  const now = Date.now();
  if (d.endsAt !== null && d.endsAt <= now) return { label: "Ended", tone: "neutral" };
  if (!d.isActive) return { label: "Paused", tone: "neutral" };
  if (d.startsAt !== null && d.startsAt > now) return { label: "Scheduled", tone: "gold" };
  return { label: "Live", tone: "success" };
}

function period(d: Discount) {
  if (d.startsAt === null && d.endsAt === null) return "No end date";
  return [d.startsAt !== null && `From ${formatDateTime(d.startsAt)}`, d.endsAt !== null && `Until ${formatDateTime(d.endsAt)}`].filter(Boolean).join(" · ");
}

export default function AdminDiscountsPage() {
  const discounts = useQuery(api.discounts.list, {});
  const create = useMutation(api.discounts.create);
  const update = useMutation(api.discounts.update);
  const setActive = useMutation(api.discounts.setActive);
  const remove = useMutation(api.discounts.remove);
  const [form, setForm] = useState<Form | null>(null);
  const [deleting, setDeleting] = useState<Discount | null>(null);
  const [busy, setBusy] = useState(false);

  const edit = (d: Discount) =>
    setForm({ id: d._id, title: d.title, percent: String(d.percent), tiers: d.tiers.length ? d.tiers : [...MEMBERSHIP_TIERS], startsAt: toInput(d.startsAt), endsAt: toInput(d.endsAt), isActive: d.isActive });

  /** Runs a change and reports it. */
  const run = async (action: () => Promise<unknown>, done: string) => {
    setBusy(true);
    try {
      await action();
      toast.success(done);
      return true;
    } catch (err) {
      toast.error(errorMessage(err));
      return false;
    } finally {
      setBusy(false);
    }
  };

  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!form) return;
    if (form.tiers.length === 0) return void toast.error("Choose at least one membership.");
    const input = {
      title: form.title,
      percent: Number(form.percent),
      // All tiers is stored as "every plan".
      tiers: form.tiers.length === MEMBERSHIP_TIERS.length ? [] : form.tiers,
      startsAt: fromInput(form.startsAt),
      endsAt: fromInput(form.endsAt),
      isActive: form.isActive,
    };
    const { id } = form;
    if (await run(() => (id ? update({ id, ...input }) : create(input)), id ? "Discount updated" : "Discount posted")) setForm(null);
  };

  return (
    <>
      <PageHeader
        eyebrow="Billing"
        title="Discounts"
        description="Lower the price of memberships for a while. Customers see the old price crossed out and pay the new one, on the website and in Telegram. If several discounts cover the same membership, the largest applies."
        actions={<Button onClick={() => setForm(blank)}><Plus /> New discount</Button>}
      />
      {discounts === undefined ? <Skeleton className="h-64" /> : discounts.length === 0 ? (
        <EmptyState icon={<Percent />} title="No discounts yet" description="Post one and it shows on the plans page right away, or on the date you choose." />
      ) : (
        <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
          {discounts.map((d) => {
            const s = status(d);
            return (
              <div key={d._id} className="surface flex flex-col p-5">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <Badge tone={s.tone}>{s.label}</Badge>
                    <h2 className="mt-2 break-words font-display text-xl">{d.title}</h2>
                  </div>
                  <div className="flex shrink-0">
                    <Button size="icon" variant="ghost" onClick={() => edit(d)} aria-label={`Edit ${d.title}`}><Pencil /></Button>
                    <Button size="icon" variant="ghost" onClick={() => setDeleting(d)} aria-label={`Delete ${d.title}`}><Trash2 /></Button>
                  </div>
                </div>
                <div className="text-gradient-gold mt-3 font-display text-4xl">-{d.percent}%</div>
                <div className="mt-3 flex flex-wrap gap-1.5">{(d.tiers.length ? d.tiers : MEMBERSHIP_TIERS).map((t) => <TierBadge key={t} tier={t} />)}</div>
                <p className="mb-4 mt-3 text-sm text-muted">{period(d)}</p>
                <div className="mt-auto border-t border-line pt-4">
                  <Switch checked={d.isActive} disabled={busy} onCheckedChange={(v) => void run(() => setActive({ id: d._id, isActive: v }), v ? "Discount turned on" : "Discount paused")} label="Turned on" />
                </div>
              </div>
            );
          })}
        </div>
      )}

      <Dialog open={!!form} onOpenChange={(o) => !o && !busy && setForm(null)}>
        <DialogContent title={form?.id ? "Edit discount" : "New discount"}>
          {form && (
            <form onSubmit={save} className="space-y-4">
              <Field label="Title" htmlFor="dc-title" hint="Customers see this, e.g. “Genna sale”.">
                <Input id="dc-title" required minLength={2} maxLength={60} value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })} />
              </Field>
              <Field label="Percent off" htmlFor="dc-percent" hint="1 to 90. Prices are rounded to a whole Birr or Star.">
                <Input id="dc-percent" required type="number" min={1} max={90} step={1} value={form.percent} onChange={(e) => setForm({ ...form, percent: e.target.value })} />
              </Field>
              <fieldset>
                <legend className="mb-1.5 text-[13px] font-medium tracking-wide text-ivory/85">Memberships</legend>
                <div className="flex flex-wrap gap-x-5">
                  {MEMBERSHIP_TIERS.map((t) => (
                    <label key={t} className="flex min-h-11 cursor-pointer items-center gap-2 text-sm">
                      <input
                        type="checkbox"
                        className="size-4 accent-rose"
                        checked={form.tiers.includes(t)}
                        onChange={(e) => setForm({ ...form, tiers: e.target.checked ? [...form.tiers, t] : form.tiers.filter((x) => x !== t) })}
                      />
                      {TIER_LABEL[t]}
                    </label>
                  ))}
                </div>
              </fieldset>
              <div className="grid gap-4 sm:grid-cols-2">
                <Field label="Starts (optional)" htmlFor="dc-start" hint="Empty: right away">
                  <Input id="dc-start" type="datetime-local" value={form.startsAt} onChange={(e) => setForm({ ...form, startsAt: e.target.value })} />
                </Field>
                <Field label="Ends (optional)" htmlFor="dc-end" hint="Empty: until you stop it">
                  <Input id="dc-end" type="datetime-local" value={form.endsAt} onChange={(e) => setForm({ ...form, endsAt: e.target.value })} />
                </Field>
              </div>
              <Switch checked={form.isActive} onCheckedChange={(v) => setForm({ ...form, isActive: v })} label="Turned on" />
              <Button type="submit" className="w-full" loading={busy}>{form.id ? "Save discount" : "Post discount"}</Button>
            </form>
          )}
        </DialogContent>
      </Dialog>

      <ConfirmDialog
        open={!!deleting}
        onOpenChange={(o) => !o && setDeleting(null)}
        title={`Delete ${deleting?.title ?? "discount"}?`}
        description="Prices go back to normal right away. Payments already started keep their amount."
        confirmLabel="Delete"
        tone="danger"
        loading={busy}
        onConfirm={async () => {
          if (deleting && (await run(() => remove({ id: deleting._id }), "Discount deleted"))) setDeleting(null);
        }}
      />
    </>
  );
}
