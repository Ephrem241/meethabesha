"use client";

import { useMutation, useQuery } from "@/lib/rpc/react";
import { CheckCircle2, XCircle } from "lucide-react";
import { useEffect, useState } from "react";
import { toast } from "sonner";
import { PaymentAccountsCard } from "@/components/admin/payment-accounts";
import { Table, Td } from "@/components/admin/table";
import { Button } from "@/components/ui/button";
import { Field, Input, Select } from "@/components/ui/input";
import { Card, PageHeader, Skeleton, Switch } from "@/components/ui/misc";
import { StatusBadge } from "@/components/ui/status-badge";
import { api } from "@/convex/_generated/api";
import { errorMessage } from "@/lib/errors";

type Role = "customer" | "moderator" | "admin" | "super_admin";

export default function AdminSettingsPage() {
  const data = useQuery(api.settings.get, {});
  const staff = useQuery(api.admin.staff, {});
  const save = useMutation(api.settings.update);
  const setRole = useMutation(api.admin.setRoleByEmail);
  const [form, setForm] = useState<{ creditsRollover: boolean; supportEmail: string; pendingPaymentTtlHours: string; meetingResponseTtlHours: string } | null>(null);
  const [roleForm, setRoleForm] = useState<{ email: string; role: Role }>({ email: "", role: "moderator" });
  const [busy, setBusy] = useState<string | null>(null);

  useEffect(() => {
    if (data && !form)
      setForm({
        creditsRollover: data.settings.creditsRollover,
        supportEmail: data.settings.supportEmail,
        pendingPaymentTtlHours: String(data.settings.pendingPaymentTtlHours),
        meetingResponseTtlHours: String(data.settings.meetingResponseTtlHours),
      });
  }, [data, form]);

  if (data === undefined || !form) return <Skeleton className="h-96" />;
  const i = data.integrations;
  const Check = ({ ok, label, detail }: { ok: boolean; label: string; detail?: string }) => (
    <li className="flex items-start gap-3 py-2.5 text-sm">
      {ok ? <CheckCircle2 className="mt-0.5 size-4 shrink-0 text-success" /> : <XCircle className="mt-0.5 size-4 shrink-0 text-error" />}
      <span className="min-w-0"><span className="font-medium">{label}</span>{detail && <span className="block break-all text-xs text-muted">{detail}</span>}</span>
    </li>
  );

  return (
    <div className="mx-auto max-w-4xl space-y-5">
      <PageHeader eyebrow="Platform" title="Settings" />
      <PaymentAccountsCard />
      <Card>
        <h2 className="font-display text-xl">Billing policy</h2>
        <form className="mt-5 space-y-5" onSubmit={async (e) => {
          e.preventDefault();
          setBusy("settings");
          try { await save({ creditsRollover: form.creditsRollover, supportEmail: form.supportEmail, pendingPaymentTtlHours: Number(form.pendingPaymentTtlHours), meetingResponseTtlHours: Number(form.meetingResponseTtlHours) }); toast.success("Settings saved"); } catch (err) { toast.error(errorMessage(err)); } finally { setBusy(null); }
        }}>
          <div className="rounded-xl bg-midnight/40 p-4 ring-1 ring-line">
            <Switch checked={form.creditsRollover} onCheckedChange={(v) => setForm({ ...form, creditsRollover: v })} label="Roll over unused credits" description="When off (default), each renewal or plan change starts with exactly the plan's allowance." />
          </div>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Support email" htmlFor="st-email"><Input id="st-email" type="email" value={form.supportEmail} onChange={(e) => setForm({ ...form, supportEmail: e.target.value })} /></Field>
            <Field label="Cancel payments with no receipt after (hours)" htmlFor="st-ttl"><Input id="st-ttl" type="number" min={1} max={168} value={form.pendingPaymentTtlHours} onChange={(e) => setForm({ ...form, pendingPaymentTtlHours: e.target.value })} /></Field>
            <Field label="Meeting response links expire after (hours)" htmlFor="st-meeting-ttl" hint="How long a profile owner has to answer a meeting request (6–168).">
              <Input id="st-meeting-ttl" type="number" min={6} max={168} value={form.meetingResponseTtlHours} onChange={(e) => setForm({ ...form, meetingResponseTtlHours: e.target.value })} />
            </Field>
          </div>
          <Button type="submit" loading={busy === "settings"}>Save settings</Button>
        </form>
      </Card>

      <Card>
        <h2 className="font-display text-xl">Integrations</h2>
        <p className="mt-1 text-sm text-muted">Configured through Convex environment variables. Secrets are never shown here.</p>
        <ul className="mt-3 divide-y divide-line">
          <Check ok={i.activePaymentAccounts > 0} label={`Payment accounts: ${i.activePaymentAccounts} active`} detail={i.activePaymentAccounts > 0 ? "Customers can buy plans." : "Add a payment account above to start accepting payments."} />
          <Check ok={i.emailConfigured} label="Transactional email (Resend)" detail="Needed for password reset, payment confirmations and new-receipt alerts (sent to the support email)." />
          <Check ok={!!i.siteUrl} label="SITE_URL" detail={i.siteUrl ?? "Used for links in emails."} />
        </ul>
      </Card>

      <Card>
        <h2 className="font-display text-xl">Staff & roles</h2>
        <p className="mt-1 text-sm text-muted">The person must register an account first. Super admins manage plans, payments and settings; admins manage profiles, customers and subscriptions; moderators review profiles, consent and reports.</p>
        <form className="mt-4 flex flex-col gap-2 sm:flex-row" onSubmit={async (e) => {
          e.preventDefault();
          setBusy("role");
          try { await setRole(roleForm); toast.success("Role updated"); setRoleForm({ email: "", role: "moderator" }); } catch (err) { toast.error(errorMessage(err)); } finally { setBusy(null); }
        }}>
          <Input type="email" required placeholder="person@example.com" value={roleForm.email} onChange={(e) => setRoleForm({ ...roleForm, email: e.target.value })} aria-label="Email" />
          <Select value={roleForm.role} onChange={(e) => setRoleForm({ ...roleForm, role: e.target.value as Role })} className="sm:w-48" aria-label="Role">
            <option value="moderator">Moderator</option><option value="admin">Admin</option><option value="super_admin">Super admin</option><option value="customer">Remove staff access</option>
          </Select>
          <Button type="submit" loading={busy === "role"}>Apply</Button>
        </form>
        <div className="mt-5">
          {staff === undefined ? <Skeleton className="h-24" /> : (
            <Table head={["Name", "Email", "Role", "Status"]} empty={staff.length === 0}>
              {staff.map((s) => <tr key={s._id}><Td>{s.name || "—"}</Td><Td>{s.email}</Td><Td><StatusBadge status={s.role} /></Td><Td><StatusBadge status={s.status} /></Td></tr>)}
            </Table>
          )}
        </div>
      </Card>
    </div>
  );
}
