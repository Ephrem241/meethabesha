"use client";

import { useAuthActions, useMutation, useQuery } from "@/lib/rpc/react";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/ui/dialog";
import { Field, Input } from "@/components/ui/input";
import { Card, PageHeader, Switch } from "@/components/ui/misc";
import { StatusBadge } from "@/components/ui/status-badge";
import { TelegramLinkCard } from "@/components/telegram/telegram-link-card";
import { api } from "@/convex/_generated/api";
import { Download } from "lucide-react";
import { useCanInstall } from "@/components/pwa/pwa-provider";
import { browserNotificationsEnabled, setBrowserNotificationsPref } from "@/hooks/use-inquiry-notifications";
import { usePush } from "@/hooks/use-push";
import { promptInstall } from "@/lib/pwa";
import { useViewer } from "@/hooks/use-viewer";
import { errorMessage } from "@/lib/errors";
import { formatDate, humanize } from "@/lib/utils";

/** Install-as-app action (Android/Chrome) when the browser offers it. */
function InstallAppCard() {
  const installable = useCanInstall();
  if (!installable) return null;
  return (
    <Card className="mt-5 flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
      <div>
        <h2 className="font-display text-xl">Install the app</h2>
        <p className="mt-1 text-sm text-muted">Add it to your home screen for a faster, full-screen experience.</p>
      </div>
      <Button onClick={() => promptInstall()}>
        <Download /> Install app
      </Button>
    </Card>
  );
}

/**
 * Device notifications for every member: meeting request updates, plus
 * concierge replies for members with profile inquiries. Uses real Web Push
 * when this device and the server support it (works with the app closed);
 * otherwise falls back to notifications while a tab is open.
 */
function NotificationsCard() {
  const inquiries = useQuery(api.profileInquiries.showMyProfileInquiries, {}) ?? false;
  const push = usePush();
  const [on, setOn] = useState(false);
  const [busy, setBusy] = useState(false);
  const [supported, setSupported] = useState(true);
  useEffect(() => {
    setSupported(typeof Notification !== "undefined");
    setOn(browserNotificationsEnabled());
  }, []);
  const what = inquiries ? "meeting request updates and concierge replies" : "meeting request updates";
  if (push.available) {
    return (
      <Card className="mt-5">
        <h2 className="font-display text-xl">Notifications</h2>
        <div className="mt-4">
          <Switch
            id="push-notifications"
            checked={push.enabled}
            disabled={busy || push.loading}
            label="Push notifications on this device"
            description={`Get an alert on this device for ${what}, even when the app is closed. Names and message text are never included.`}
            onCheckedChange={async (next) => {
              setBusy(true);
              try {
                if (next) {
                  await push.enable();
                  setBrowserNotificationsPref(false); // push replaces the in-tab fallback
                  toast.success("Push notifications are on for this device.");
                } else {
                  await push.disable();
                }
              } catch (err) {
                toast.error(err instanceof Error ? err.message : errorMessage(err));
              } finally {
                setBusy(false);
              }
            }}
          />
        </div>
      </Card>
    );
  }
  return (
    <Card className="mt-5">
      <h2 className="font-display text-xl">Notifications</h2>
      <div className="mt-4">
        <Switch
          id="browser-notifications"
          checked={on}
          disabled={!supported}
          label="Browser notifications"
          description={
            supported
              ? `Get notified on this device for ${what} while the site is open in a tab. Names and message text are never shown.`
              : "This browser does not support notifications."
          }
          onCheckedChange={async (next) => {
            if (!next) {
              setBrowserNotificationsPref(false);
              return setOn(false);
            }
            const permission = await Notification.requestPermission();
            if (permission !== "granted") {
              toast.error("Notifications are blocked for this site in your browser settings.");
              return setOn(false);
            }
            setBrowserNotificationsPref(true);
            setOn(true);
          }}
        />
      </div>
    </Card>
  );
}

export default function SettingsPage() {
  const { viewer } = useViewer();
  const update = useMutation(api.users.updateMyAccount);
  const setUsername = useMutation(api.users.setMyUsername);
  const close = useMutation(api.users.closeMyAccount);
  const reports = useQuery(api.reports.mine, {});
  const { signOut } = useAuthActions();
  const router = useRouter();
  const [name, setName] = useState("");
  const [phone, setPhone] = useState("");
  const [username, setUsernameInput] = useState("");
  const [busy, setBusy] = useState(false);
  const [closeOpen, setCloseOpen] = useState(false);
  const [confirmText, setConfirmText] = useState("");

  useEffect(() => {
    if (viewer) {
      setName(viewer.name ?? "");
      setPhone(viewer.phone ?? "");
      setUsernameInput(viewer.username ?? "");
    }
  }, [viewer]);

  if (!viewer) return null;

  return (
    <>
      <PageHeader eyebrow="Account" title="Settings" />
      <Card>
        <h2 className="font-display text-xl">Profile</h2>
        <form
          className="mt-5 grid gap-4 sm:grid-cols-2"
          onSubmit={async (e) => {
            e.preventDefault();
            setBusy(true);
            try {
              await update({ name, phone: phone || undefined });
              const u = username.trim().replace(/^@/, "").toLowerCase();
              if (u !== (viewer.username ?? "")) setUsernameInput((await setUsername({ username: u || null })) ?? "");
              toast.success("Saved");
            } catch (err) {
              toast.error(errorMessage(err));
            } finally {
              setBusy(false);
            }
          }}
        >
          <Field label="Name" htmlFor="s-name"><Input id="s-name" value={name} onChange={(e) => setName(e.target.value)} maxLength={80} /></Field>
          <Field label="Phone (optional)" htmlFor="s-phone" hint="Only used by support. Never shown to others."><Input id="s-phone" type="tel" value={phone} onChange={(e) => setPhone(e.target.value)} /></Field>
          <Field label="Email" htmlFor="s-email"><Input id="s-email" value={viewer.email ?? ""} placeholder="No email on this account" disabled /></Field>
          <Field
            label={viewer.email ? "Username (optional)" : "Username"}
            htmlFor="s-username"
            hint={viewer.email ? "Sign in with it instead of your email. Never shown to other members." : "You sign in with your username. You can change it but not remove it. Never shown to other members."}
          ><Input id="s-username" value={username} onChange={(e) => setUsernameInput(e.target.value)} autoComplete="username" autoCapitalize="none" spellCheck={false} maxLength={21} /></Field>
          <div className="sm:col-span-2"><Button type="submit" loading={busy}>Save changes</Button></div>
        </form>
      </Card>

      <TelegramLinkCard />

      <NotificationsCard />

      <InstallAppCard />

      <Card className="mt-5">
        <h2 className="font-display text-xl">My reports</h2>
        {!reports || reports.length === 0 ? (
          <p className="mt-2 text-sm text-muted">You haven&apos;t reported any profiles.</p>
        ) : (
          <ul className="mt-4 divide-y divide-line">
            {reports.map((r) => (
              <li key={r._id} className="flex flex-wrap items-center justify-between gap-2 py-3 text-sm">
                <span>{r.profileName} · <span className="text-muted">{humanize(r.reason)}</span></span>
                <span className="flex items-center gap-2 text-xs text-muted">{formatDate(r.createdAt)} <StatusBadge status={r.status} /></span>
              </li>
            ))}
          </ul>
        )}
      </Card>

      <Card className="mt-5 ring-1 ring-error/20">
        <h2 className="font-display text-xl">Close account</h2>
        <p className="mt-2 text-sm text-muted">Closing your account cancels any active subscription immediately, removes your login, name, email, favorites and profile inquiry conversations. Payment records are kept for accounting as required by law.</p>
        <Button variant="danger" className="mt-4" onClick={() => setCloseOpen(true)}>Close my account</Button>
      </Card>

      <ConfirmDialog
        open={closeOpen}
        onOpenChange={setCloseOpen}
        title="Close your account permanently?"
        description="This can't be undone. Type CLOSE to confirm."
        confirmLabel="Close account"
        tone="danger"
        loading={busy}
        onConfirm={async () => {
          if (confirmText !== "CLOSE") return toast.error("Type CLOSE to confirm.");
          setBusy(true);
          try {
            await close({ confirm: "CLOSE" });
            await signOut().catch(() => {});
            toast.success("Your account has been closed.");
            router.replace("/");
          } catch (err) {
            toast.error(errorMessage(err));
            setBusy(false);
          }
        }}
      >
        <Input value={confirmText} onChange={(e) => setConfirmText(e.target.value)} placeholder="CLOSE" aria-label="Type CLOSE to confirm" />
      </ConfirmDialog>
    </>
  );
}
