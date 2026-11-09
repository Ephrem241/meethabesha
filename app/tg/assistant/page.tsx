"use client";

import { useAction, useMutation, useQuery } from "convex/react";
import { AnimatePresence, motion } from "framer-motion";
import { RotateCcw, SendHorizontal, ShieldCheck, Sparkles } from "lucide-react";
import { useSearchParams } from "next/navigation";
import { Suspense, useEffect, useRef, useState } from "react";
import { TgProfileTile } from "@/components/tg/profile-tile";
import { useAuthorizedPhotos } from "@/hooks/use-authorized-photos";
import { useTelegram } from "@/components/tg/telegram-provider";
import { TgButton, TgHeader, TgSkeleton } from "@/components/tg/ui";
import { api } from "@/convex/_generated/api";
import type { PublicProfile } from "@/lib/types";
import { cn } from "@/lib/utils";

type Bubble = { key: string; role: "user" | "assistant"; text: string; profiles: PublicProfile[]; reasons?: Record<string, string>; pending?: boolean };

/** 6. AI matchmaker. Replies and cards come from the server (restricted tools, live access checks). */
export default function TgAssistantPage() {
  return (
    <Suspense fallback={<TgSkeleton className="h-64" />}>
      <TgAssistant />
    </Suspense>
  );
}

function TgAssistant() {
  const { t, haptic } = useTelegram();
  const params = useSearchParams();
  const history = useQuery(api.ai.data.history, {});
  const send = useAction(api.ai.assistant.sendMessage);
  const reset = useMutation(api.ai.data.resetConversation);
  const [draft, setDraft] = useState(params.get("q") ?? "");
  const [local, setLocal] = useState<Bubble[]>([]);
  const [busy, setBusy] = useState(false);
  const end = useRef<HTMLDivElement>(null);

  // Once the stored history includes the exchange, drop the optimistic copy.
  useEffect(() => {
    if (!busy) setLocal([]);
  }, [history, busy]);

  const bubbles: Bubble[] = [...(history ?? []).map((h) => ({ key: h.key, role: h.role, text: h.text, profiles: h.profiles })), ...local];
  const originals = useAuthorizedPhotos(bubbles.flatMap((b) => b.profiles.map((p) => p._id)));
  useEffect(() => {
    end.current?.scrollIntoView({ behavior: "smooth", block: "end" });
  }, [bubbles.length]);

  const submit = async (text: string) => {
    const msg = text.trim();
    if (!msg || busy) return;
    setDraft("");
    setBusy(true);
    haptic("light");
    setLocal([{ key: "u", role: "user", text: msg, profiles: [] }, { key: "a", role: "assistant", text: t("ai.thinking"), profiles: [], pending: true }]);
    try {
      const res = await send({ text: msg });
      setLocal([
        { key: "u", role: "user", text: msg, profiles: [] },
        { key: "a", role: "assistant", text: res.reply, profiles: res.cards.map((c) => c.profile), reasons: Object.fromEntries(res.cards.map((c) => [c.profile._id, c.reason])) },
      ]);
      haptic(res.status === "ok" ? "success" : "light");
    } catch {
      setLocal([{ key: "u", role: "user", text: msg, profiles: [] }, { key: "a", role: "assistant", text: t("ai.error"), profiles: [] }]);
      haptic("error");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="flex min-h-[calc(100dvh-9rem)] flex-col">
      <TgHeader
        eyebrow="AI"
        title={t("tg.ai.title")}
        action={
          bubbles.length > 0 ? (
            <TgButton variant="ghost" size="sm" onClick={() => reset({}).then(() => { setLocal([]); haptic("select"); })} aria-label={t("ai.resetButton")}>
              <RotateCcw /> <span className="sr-only sm:not-sr-only">{t("ai.resetButton")}</span>
            </TgButton>
          ) : undefined
        }
      />

      <div className="flex-1 space-y-3" aria-live="polite">
        {history === undefined ? (
          <TgSkeleton className="h-24" />
        ) : bubbles.length === 0 ? (
          <div className="rounded-[1.4rem] bg-gradient-to-br from-tg-wine to-tg-burgundy p-5 text-tg-on-accent shadow-tg-lift">
            <Sparkles className="size-6 text-tg-gold-soft" aria-hidden />
            <p className="mt-3 whitespace-pre-line text-[15px] leading-relaxed">{t("ai.intro").split("\n\n")[0]}</p>
            <div className="mt-5 flex flex-col gap-2">
              {(["ai.suggestion1", "ai.suggestion2", "ai.suggestion3"] as const).map((k) => (
                <button key={k} onClick={() => submit(t(k))} className="rounded-2xl bg-white/12 px-4 py-3 text-left text-sm backdrop-blur transition active:scale-[0.98]">{t(k)}</button>
              ))}
            </div>
          </div>
        ) : (
          <AnimatePresence initial={false}>
            {bubbles.map((b) => (
              <motion.div key={b.key} initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} className={cn("flex flex-col", b.role === "user" ? "items-end" : "items-start")}>
                <div
                  className={cn(
                    "max-w-[85%] whitespace-pre-line rounded-[1.25rem] px-4 py-3 text-[15px] leading-relaxed",
                    b.role === "user" ? "rounded-br-md bg-tg-burgundy text-tg-on-accent" : "rounded-bl-md bg-tg-surface text-tg-ink shadow-tg ring-1 ring-tg-line",
                    b.pending && "animate-pulse text-tg-muted",
                  )}
                >
                  {b.text}
                </div>
                {b.profiles.length > 0 && (
                  <div className="mt-2.5 grid w-full grid-cols-2 gap-2.5">
                    {b.profiles.map((p) => <TgProfileTile key={p._id} profile={p} reason={b.reasons?.[p._id]} originalUrl={originals[p._id]?.[0]} />)}
                  </div>
                )}
              </motion.div>
            ))}
          </AnimatePresence>
        )}
        <div ref={end} />
      </div>

      <form
        onSubmit={(e) => {
          e.preventDefault();
          void submit(draft);
        }}
        className="sticky bottom-24 mt-4 flex items-end gap-2 rounded-[1.5rem] bg-tg-surface p-2 shadow-tg-lift ring-1 ring-tg-line"
      >
        <textarea
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && !e.shiftKey) {
              e.preventDefault();
              void submit(draft);
            }
          }}
          rows={1}
          maxLength={1000}
          placeholder={t("ai.placeholder")}
          aria-label={t("ai.placeholder")}
          className="max-h-32 min-h-11 flex-1 resize-none bg-transparent px-3 py-2.5 text-[15px] text-tg-ink placeholder:text-tg-muted/70 focus:outline-none"
        />
        <TgButton type="submit" size="icon" loading={busy} disabled={!draft.trim()} aria-label={t("tg.ai.send")}>
          {!busy && <SendHorizontal />}
        </TgButton>
      </form>
      <p className="mt-2 flex items-start gap-1.5 px-2 text-[11px] leading-relaxed text-tg-muted">
        <ShieldCheck className="mt-px size-3.5 shrink-0 text-tg-success" aria-hidden /> {t("tg.ai.disclaimer")}
      </p>
    </div>
  );
}
