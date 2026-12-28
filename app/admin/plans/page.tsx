"use client";

import { useMutation, useQuery } from "@/lib/rpc/react";
import type { FunctionReturnType } from "convex/server";
import { Pencil, Plus } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";
import { TagInput } from "@/components/admin/tag-input";
import { priceTone } from "@/components/profile/plan-price";
import { TierBadge } from "@/components/profile/tier-badge";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent } from "@/components/ui/dialog";
import { Field, Input, Select, Textarea } from "@/components/ui/input";
import { Badge, PageHeader, Skeleton, Switch } from "@/components/ui/misc";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { describeAccess, MEMBERSHIP_TIERS, TIER_LABEL, type MembershipTier } from "@/convex/lib/tiers";
import { useViewer } from "@/hooks/use-viewer";
import { errorMessage } from "@/lib/errors";
import { formatMoney, intervalLabel } from "@/lib/utils";

type Plan = FunctionReturnType<typeof api.plans.listAll>[number];
type Form = {
  id?: Id<"plans">; name: string; code: string; description: string; price: string; currency: string;
  billingInterval: "week" | "month" | "quarter" | "year"; contactAllowance: string; starsPrice: string; features: string[]; tier: MembershipTier;
  advancedFilters: boolean; prioritySupport: boolean; isPopular: boolean; isActive: boolean; displayOrder: string;
};
const blank: Form = { name: "", code: "", description: "", price: "", currency: "ETB", billingInterval: "month", contactAllowance: "", starsPrice: "", features: [], tier: "VIP", advancedFilters: false, prioritySupport: false, isPopular: false, isActive: true, displayOrder: "1" };

export default function AdminPlansPage() {
  const plans = useQuery(api.plans.listAll, {});
  const { viewer } = useViewer();
  const canManage = viewer?.permissions.includes("plans.manage");
  const create = useMutation(api.plans.create);
  const update = useMutation(api.plans.update);
  const setActive = useMutation(api.plans.setActive);
  const [form, setForm] = useState<Form | null>(null);
  const [busy, setBusy] = useState(false);

  const edit = (p: Plan) => setForm({ id: p._id, name: p.name, code: p.code, description: p.description, price: String(p.price), currency: p.currency, billingInterval: p.billingInterval, contactAllowance: String(p.contactAllowance), starsPrice: p.starsPrice ? String(p.starsPrice) : "", features: p.features, tier: p.tier ?? "VIP", advancedFilters: p.perks.advancedFilters, prioritySupport: p.perks.prioritySupport, isPopular: p.isPopular, isActive: p.isActive, displayOrder: String(p.displayOrder) });

  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!form) return;
    const price = Number(form.price);
    const contactAllowance = Number(form.contactAllowance);
    const displayOrder = Number(form.displayOrder);
    if (!(price > 0)) return toast.error("Enter a valid price.");
    if (!Number.isInteger(contactAllowance) || contactAllowance < 1) return toast.error("Contact allowance must be a whole number of at least 1.");
    const starsPrice = form.starsPrice.trim() ? Number(form.starsPrice) : null;
    if (starsPrice !== null && (!Number.isInteger(starsPrice) || starsPrice < 1)) return toast.error("Stars price must be a whole number of at least 1, or empty.");
    const payload = { name: form.name, code: form.code, description: form.description, price, currency: form.currency.toUpperCase(), billingInterval: form.billingInterval, contactAllowance, starsPrice, features: form.features, tier: form.tier, advancedFilters: form.advancedFilters, prioritySupport: form.prioritySupport, isPopular: form.isPopular, isActive: form.isActive, displayOrder: Number.isInteger(displayOrder) ? displayOrder : 1 };
    setBusy(true);
    try {
      if (form.id) await update({ id: form.id, ...payload });
      else await create(payload);
      toast.success(form.id ? "Plan updated" : "Plan created");
      setForm(null);
    } catch (err) {
      toast.error(errorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <PageHeader
        eyebrow="Billing"
        title="Membership plans"
        description="One plan per tier: VIP, VVIP and Super VVIP. Each tier opens its own profiles and every tier below. Price, duration and allowance changes apply to new purchases; existing memberships keep the terms they bought."
        actions={canManage && plans && plans.length < MEMBERSHIP_TIERS.length && <Button onClick={() => setForm({ ...blank, tier: MEMBERSHIP_TIERS.find((t) => !plans.some((p) => p.tier === t)) ?? "VIP" })}><Plus /> New plan</Button>}
      />
      {!canManage && <p className="mb-4 rounded-xl bg-ivory/5 p-3 text-sm text-muted ring-1 ring-line">Only super admins can change plans and prices.</p>}
      {plans === undefined ? <Skeleton className="h-64" /> : plans.length === 0 ? (
        <p className="text-muted">No plans yet. Create one, or run <code className="text-gold">npx convex run plans:seedDefaults</code> to add VIP, VVIP and Super VVIP.</p>
      ) : (
        <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
          {plans.map((p) => (
            <div key={p._id} className="surface p-5">
              <div className="flex items-start justify-between gap-2">
                <div>
                  <div className="flex flex-wrap items-center gap-2"><h2 className="font-display text-2xl">{p.name}</h2><TierBadge tier={p.tier} />{p.isPopular && <Badge tone="rose">Popular</Badge>}{!p.isActive && <Badge>Disabled</Badge>}{!p.tier && <Badge tone="error">No tier — edit to set one</Badge>}</div>
                  <p className="text-xs text-muted">code: {p.code} · order {p.displayOrder}</p>
                </div>
                {canManage && <Button size="icon" variant="ghost" onClick={() => edit(p)} aria-label={`Edit ${p.name}`}><Pencil /></Button>}
              </div>
              <div className="mt-4 font-display text-3xl"><span className={priceTone(p.tier)}>{formatMoney(p.price, p.currency)}</span><span className="text-sm text-muted"> / {intervalLabel(p.billingInterval)}</span></div>
              {p.discount && p.salePrice !== null && <p className="mt-1 text-sm text-success">Now {formatMoney(p.salePrice, p.currency)} with “{p.discount.title}” (-{p.discount.percent}%)</p>}
              <p className="mt-1 text-sm">{p.contactAllowance} contact unlocks{p.starsPrice ? ` · ${p.starsPrice} ⭐ in Telegram` : ""}</p>
              <p className="mt-1 text-sm text-gold">Opens {describeAccess(p.tier) || "no profiles"}</p>
              <p className="mt-1 text-xs text-muted">{p.perks.advancedFilters ? "Advanced filters" : "Standard filters"} · {p.perks.prioritySupport ? "Priority support" : "Standard support"}</p>
              <p className="mt-3 text-sm text-muted">{p.activeSubscribers} active subscriber{p.activeSubscribers === 1 ? "" : "s"}</p>
              {canManage && (
                <div className="mt-4 border-t border-line pt-4">
                  <Switch checked={p.isActive} onCheckedChange={async (v) => { try { await setActive({ id: p._id, isActive: v }); toast.success(v ? "Plan enabled" : "Plan disabled"); } catch (err) { toast.error(errorMessage(err)); } }} label="Available for purchase" />
                </div>
              )}
            </div>
          ))}
        </div>
      )}

      <Dialog open={!!form} onOpenChange={(o) => !o && setForm(null)}>
        <DialogContent title={form?.id ? "Edit plan" : "New plan"} className="sm:max-w-xl">
          {form && (
            <form onSubmit={save} className="grid gap-4 sm:grid-cols-2">
              <Field label="Name" htmlFor="pl-name"><Input id="pl-name" required value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} /></Field>
              <Field label="Code" htmlFor="pl-code" hint="Lowercase, e.g. vvip"><Input id="pl-code" required value={form.code} onChange={(e) => setForm({ ...form, code: e.target.value })} /></Field>
              <Field label="Price" htmlFor="pl-price"><Input id="pl-price" required type="number" min="0.01" step="0.01" value={form.price} onChange={(e) => setForm({ ...form, price: e.target.value })} /></Field>
              <Field label="Currency" htmlFor="pl-cur"><Input id="pl-cur" required maxLength={3} value={form.currency} onChange={(e) => setForm({ ...form, currency: e.target.value })} /></Field>
              <Field label="Membership tier" htmlFor="pl-tier" hint={`Opens ${describeAccess(form.tier)} profiles`}>
                <Select id="pl-tier" value={form.tier} onChange={(e) => setForm({ ...form, tier: e.target.value as MembershipTier })}>
                  {MEMBERSHIP_TIERS.map((t) => <option key={t} value={t}>{TIER_LABEL[t]}</option>)}
                </Select>
              </Field>
              <Field label="Duration" htmlFor="pl-int">
                <Select id="pl-int" value={form.billingInterval} onChange={(e) => setForm({ ...form, billingInterval: e.target.value as Form["billingInterval"] })}>
                  <option value="week">1 week</option><option value="month">1 month</option><option value="quarter">3 months</option><option value="year">1 year</option>
                </Select>
              </Field>
              <Field label="Unique contact unlocks" htmlFor="pl-allow" hint="Per membership period"><Input id="pl-allow" required type="number" min="1" step="1" value={form.contactAllowance} onChange={(e) => setForm({ ...form, contactAllowance: e.target.value })} /></Field>
              <Field label="Telegram Stars price" htmlFor="pl-stars" hint="Price inside Telegram (⭐). Empty: not sold with Stars."><Input id="pl-stars" type="number" min="1" step="1" value={form.starsPrice} onChange={(e) => setForm({ ...form, starsPrice: e.target.value })} /></Field>
              <Field label="Display order" htmlFor="pl-order"><Input id="pl-order" type="number" step="1" value={form.displayOrder} onChange={(e) => setForm({ ...form, displayOrder: e.target.value })} /></Field>
              <Field label="Description" htmlFor="pl-desc" className="sm:col-span-2"><Textarea id="pl-desc" className="min-h-16" maxLength={300} value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} /></Field>
              <Field label="Benefits shown on plan card" htmlFor="pl-feat" className="sm:col-span-2" hint="The number of contact unlocks comes from the field above; lines like '10 unique contact unlocks' are removed."><TagInput id="pl-feat" value={form.features} onChange={(v) => setForm({ ...form, features: v })} max={12} placeholder="Press Enter after each benefit" /></Field>
              <div className="space-y-3 rounded-xl bg-midnight/40 p-4 ring-1 ring-line sm:col-span-2">
                <Switch checked={form.advancedFilters} onCheckedChange={(v) => setForm({ ...form, advancedFilters: v })} label="Advanced discovery filters" />
                <Switch checked={form.prioritySupport} onCheckedChange={(v) => setForm({ ...form, prioritySupport: v })} label="Priority support" />
                <Switch checked={form.isPopular} onCheckedChange={(v) => setForm({ ...form, isPopular: v })} label="Mark as most popular" />
                <Switch checked={form.isActive} onCheckedChange={(v) => setForm({ ...form, isActive: v })} label="Available for purchase" />
              </div>
              <div className="flex justify-end gap-2 sm:col-span-2">
                <Button type="button" variant="ghost" onClick={() => setForm(null)}>Cancel</Button>
                <Button type="submit" loading={busy}>Save plan</Button>
              </div>
            </form>
          )}
        </DialogContent>
      </Dialog>
    </>
  );
}
