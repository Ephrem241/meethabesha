"use client";

import { useMutation, useQuery } from "convex/react";
import { Check, Send, ShieldCheck, Unlink, X } from "lucide-react";
import { useEffect, useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/ui/dialog";
import { Card, Switch } from "@/components/ui/misc";
import { api } from "@/convex/_generated/api";
import { errorMessage } from "@/lib/errors";
import { formatDate } from "@/lib/utils";

function useCountdown(until: number | null) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!until) return;
    const id = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(id);
  }, [until]);
  if (!until) return null;
  const s = Math.max(0, Math.floor((until - now) / 1000));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
}

/**
 * Dashboard → Settings → Telegram. Linking takes two authenticated steps: this
 * page creates a single-use code, the bot claims it, and the user confirms the
 * Telegram account shown here. A leaked code alone links nothing.
 */
export function TelegramLinkCard() {
  const link = useQuery(api.telegram.linking.myLink, {});
  const createToken = useMutation(api.telegram.linking.createLinkToken);
  const confirm = useMutation(api.telegram.linking.confirmLink);
  const cancel = useMutation(api.telegram.linking.cancelLink);
  const unlink = useMutation(api.telegram.linking.unlink);
  const updateTg = useMutation(api.telegram.linking.updateTelegramSettings);
  const confirmAdult = useMutation(api.users.confirmAdult);
  const [code, setCode] = useState<{ deepLink: string | null; startParam: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [unlinkOpen, setUnlinkOpen] = useState(false);
  const countdown = useCountdown(link?.pending?.expiresAt ?? null);

  if (link === undefined) return null;

  const run = async (fn: () => Promise<unknown>, ok?: string) => {
    setBusy(true);
    try {
      await fn();
      if (ok) toast.success(ok);
    } catch (e) {
      toast.error(errorMessage(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Card className="mt-5">
      <div className="flex items-start gap-4">
        <span className="grid size-11 shrink-0 place-items-center rounded-2xl bg-[#229ED9]/15 text-[#5fc3f0] ring-1 ring-[#229ED9]/30"><Send className="size-5" /></span>
        <div className="min-w-0 flex-1">
          <h2 className="font-display text-xl">Telegram</h2>
          <p className="mt-1 text-sm text-muted">Browse, unlock and chat with the AI matchmaker in Telegram. Your membership and unlocks are shared with this account.</p>
        </div>
      </div>

      <div className="mt-5">
        {link.linked ? (
          <div className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl bg-midnight/50 p-4 ring-1 ring-line">
              <div>
                <div className="flex items-center gap-2 font-medium"><Check className="size-4 text-success" /> Connected{link.linked.username ? ` as @${link.linked.username}` : link.linked.firstName ? ` as ${link.linked.firstName}` : ""}</div>
                <div className="mt-0.5 text-xs text-muted">Since {formatDate(link.linked.linkedAt)}{link.linked.botBlocked ? " · The bot is blocked in Telegram" : ""}</div>
              </div>
              <Button variant="danger" size="sm" onClick={() => setUnlinkOpen(true)}><Unlink /> Unlink</Button>
            </div>
            <Switch
              id="tg-notifications"
              label="Telegram notifications"
              description="Payment and membership updates from the bot."
              checked={link.linked.notifications}
              onCheckedChange={(v) => run(() => updateTg({ notifications: v }))}
            />
          </div>
        ) : !link.adultConfirmed ? (
          <div className="space-y-3">
            <p className="text-sm text-muted">Telegram features are for adults only. Please confirm you are 21 or older.</p>
            <Button onClick={() => run(() => confirmAdult({ confirm: true }), "Thank you.")} loading={busy}><ShieldCheck /> I am 21 or older</Button>
          </div>
        ) : link.pending?.claimed ? (
          <div className="rounded-2xl bg-gold/10 p-4 ring-1 ring-gold/30">
            <p className="font-medium">Is this your Telegram account?</p>
            <p className="mt-1 text-sm text-muted">
              <span className="text-ivory">{link.pending.claimedName}</span>
              {link.pending.claimedUsername ? ` (@${link.pending.claimedUsername})` : ""} wants to connect to your account. Only confirm if it&apos;s you. {countdown ? `Expires in ${countdown}.` : ""}
            </p>
            <div className="mt-4 flex flex-wrap gap-2">
              <Button onClick={() => run(() => confirm({ tokenId: link.pending!.tokenId }), "Telegram connected.")} loading={busy}><Check /> Yes, connect</Button>
              <Button variant="ghost" onClick={() => run(() => cancel({ tokenId: link.pending!.tokenId }))}><X /> No, cancel</Button>
            </div>
          </div>
        ) : link.pending ? (
          <div className="space-y-3">
            <p className="text-sm text-muted">Open the bot and tap <strong className="text-ivory">Start</strong>. Then come back here to confirm. {countdown ? `The code expires in ${countdown}.` : ""}</p>
            <div className="flex flex-wrap gap-2">
              {code?.deepLink && (
                <Button asChild><a href={code.deepLink} target="_blank" rel="noopener noreferrer"><Send /> Open Telegram</a></Button>
              )}
              {!code?.deepLink && code && <code className="rounded-xl bg-midnight/60 px-3 py-2 text-xs ring-1 ring-line">/start {code.startParam}</code>}
              {!code && <Button onClick={() => run(async () => setCode(await createToken({})))} loading={busy}>New code</Button>}
              <Button variant="ghost" onClick={() => run(async () => { await cancel({ tokenId: link.pending!.tokenId }); setCode(null); })}>Cancel</Button>
            </div>
          </div>
        ) : (
          <Button onClick={() => run(async () => setCode(await createToken({})))} loading={busy}><Send /> Connect Telegram</Button>
        )}
      </div>

      <ConfirmDialog
        open={unlinkOpen}
        onOpenChange={setUnlinkOpen}
        title="Unlink Telegram?"
        description="You'll be signed out of the Telegram app. Your membership and unlocks stay on this account."
        confirmLabel="Unlink"
        tone="danger"
        loading={busy}
        onConfirm={() => run(async () => { await unlink({}); setUnlinkOpen(false); }, "Telegram unlinked.")}
      />
    </Card>
  );
}
