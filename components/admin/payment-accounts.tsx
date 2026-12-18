"use client";

import { useMutation, useQuery } from "@/lib/rpc/react";
import { Landmark, Pencil, Plus, Trash2 } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { ConfirmDialog, Dialog, DialogContent } from "@/components/ui/dialog";
import { Field, Input, Textarea } from "@/components/ui/input";
import { Card, Skeleton, Switch } from "@/components/ui/misc";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { errorMessage } from "@/lib/errors";

type Form = {
  id?: Id<"paymentAccounts">;
  label: string;
  accountName: string;
  accountNumber: string;
  instructions: string;
  isActive: boolean;
  displayOrder: string;
};

/** Bank / Telebirr accounts shown to customers on the payment page. */
export function PaymentAccountsCard() {
  const accounts = useQuery(api.paymentAccounts.listAll, {});
  const upsert = useMutation(api.paymentAccounts.upsert);
  const setActive = useMutation(api.paymentAccounts.setActive);
  const remove = useMutation(api.paymentAccounts.remove);
  const [form, setForm] = useState<Form | null>(null);
  const [deleting, setDeleting] = useState<{ id: Id<"paymentAccounts">; label: string } | null>(null);
  const [busy, setBusy] = useState(false);

  const openNew = () =>
    setForm({ label: "", accountName: "", accountNumber: "", instructions: "", isActive: true, displayOrder: String((accounts?.length ?? 0) + 1) });

  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!form) return;
    setBusy(true);
    try {
      await upsert({
        id: form.id,
        label: form.label,
        accountName: form.accountName,
        accountNumber: form.accountNumber,
        instructions: form.instructions || undefined,
        isActive: form.isActive,
        displayOrder: Number(form.displayOrder),
      });
      toast.success(form.id ? "Account updated" : "Account added");
      setForm(null);
    } catch (err) {
      toast.error(errorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  const active = accounts?.filter((a) => a.isActive).length ?? 0;

  return (
    <Card>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="font-display text-xl">Payment accounts</h2>
          <p className="mt-1 text-sm text-muted">Customers transfer to these accounts and upload a receipt. Plans can only be bought while at least one account is active.</p>
        </div>
        <Button size="sm" onClick={openNew}><Plus /> Add account</Button>
      </div>

      {accounts !== undefined && active === 0 && (
        <p className="mt-4 rounded-xl bg-warning/10 p-3 text-sm text-warning ring-1 ring-warning/30">No active account — customers can&apos;t buy plans yet.</p>
      )}

      <div className="mt-4 space-y-2">
        {accounts === undefined ? (
          <Skeleton className="h-20" />
        ) : accounts.length === 0 ? (
          <p className="text-sm text-muted">No accounts yet. Add your bank or Telebirr account to start accepting payments.</p>
        ) : (
          accounts.map((a) => (
            <div key={a._id} className="flex flex-wrap items-center justify-between gap-3 rounded-xl bg-midnight/40 p-4 ring-1 ring-line">
              <div className="min-w-0">
                <div className="flex items-center gap-2 font-medium"><Landmark className="size-4 text-gold" /> {a.label}</div>
                <div className="mt-0.5 text-sm text-muted">{a.accountName} · <span className="font-mono">{a.accountNumber}</span></div>
              </div>
              <div className="flex items-center gap-1">
                <Switch
                  checked={a.isActive}
                  label={a.isActive ? "Active" : "Hidden"}
                  onCheckedChange={async (v) => {
                    try { await setActive({ id: a._id, isActive: v }); } catch (err) { toast.error(errorMessage(err)); }
                  }}
                />
                <Button size="icon" variant="ghost" aria-label={`Edit ${a.label}`} onClick={() => setForm({ ...a, displayOrder: String(a.displayOrder), id: a._id })}><Pencil /></Button>
                <Button size="icon" variant="ghost" aria-label={`Delete ${a.label}`} onClick={() => setDeleting({ id: a._id, label: a.label })}><Trash2 /></Button>
              </div>
            </div>
          ))
        )}
      </div>

      <Dialog open={!!form} onOpenChange={(o) => !o && !busy && setForm(null)}>
        <DialogContent title={form?.id ? "Edit payment account" : "Add payment account"}>
          {form && (
            <form className="space-y-4" onSubmit={save}>
              <Field label="Bank or wallet" htmlFor="pa-label" hint="e.g. Commercial Bank of Ethiopia, Telebirr">
                <Input id="pa-label" required minLength={2} maxLength={60} value={form.label} onChange={(e) => setForm({ ...form, label: e.target.value })} />
              </Field>
              <Field label="Account holder name" htmlFor="pa-name">
                <Input id="pa-name" required minLength={2} maxLength={80} value={form.accountName} onChange={(e) => setForm({ ...form, accountName: e.target.value })} />
              </Field>
              <Field label="Account or phone number" htmlFor="pa-number">
                <Input id="pa-number" required minLength={4} maxLength={40} value={form.accountNumber} onChange={(e) => setForm({ ...form, accountNumber: e.target.value })} />
              </Field>
              <Field label="Instructions (optional)" htmlFor="pa-instr" hint="Shown under the account, e.g. “Use Telebirr ‘Send money’, not merchant pay.”">
                <Textarea id="pa-instr" maxLength={300} className="min-h-20" value={form.instructions} onChange={(e) => setForm({ ...form, instructions: e.target.value })} />
              </Field>
              <div className="grid grid-cols-1 items-end gap-4 sm:grid-cols-2">
                <Field label="Display order" htmlFor="pa-order">
                  <Input id="pa-order" type="number" step={1} value={form.displayOrder} onChange={(e) => setForm({ ...form, displayOrder: e.target.value })} />
                </Field>
                <div className="pb-2.5">
                  <Switch checked={form.isActive} onCheckedChange={(v) => setForm({ ...form, isActive: v })} label="Show to customers" />
                </div>
              </div>
              <Button type="submit" className="w-full" loading={busy}>Save account</Button>
            </form>
          )}
        </DialogContent>
      </Dialog>

      <ConfirmDialog
        open={!!deleting}
        onOpenChange={(o) => !o && setDeleting(null)}
        title={`Delete ${deleting?.label ?? "account"}?`}
        description="Customers will no longer see this account. Past payments keep a record of the account they were paid to."
        confirmLabel="Delete"
        tone="danger"
        onConfirm={async () => {
          if (!deleting) return;
          try { await remove({ id: deleting.id }); toast.success("Account deleted"); setDeleting(null); } catch (err) { toast.error(errorMessage(err)); }
        }}
      />
    </Card>
  );
}
