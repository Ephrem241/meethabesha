"use client";

import { useAction, useMutation, useQuery } from "convex/react";
import { useEffect, useMemo, useRef, useState } from "react";
import { api } from "@/convex/_generated/api";
import type { AssistantReply } from "@/convex/ai/assistant";
import { useAuthorizedPhotos } from "@/hooks/use-authorized-photos";
import type { PublicProfile } from "@/lib/types";

export type AiBubble = {
  key: string;
  role: "user" | "assistant";
  text: string;
  profiles: PublicProfile[];
  reasons?: Record<string, string>;
  pending?: boolean;
};

/**
 * Shared live state for the AI matchmaker chat (website & Telegram Mini App).
 * Keeps optimistic non-persisted replies (e.g. disabled, quota, error) visible
 * instead of clearing them before history changes.
 */
export function useAiChat({
  initialDraft = "",
  thinkingText = "Thinking…",
  errorText = "Something went wrong. Please try again.",
  onStart,
  onReply,
  onError,
  onReset,
}: {
  initialDraft?: string;
  thinkingText?: string;
  errorText?: string;
  onStart?: () => void;
  onReply?: (res: AssistantReply) => void;
  onError?: () => void;
  onReset?: () => void;
} = {}) {
  const history = useQuery(api.ai.data.history, {});
  const send = useAction(api.ai.assistant.sendMessage);
  const reset = useMutation(api.ai.data.resetConversation);
  const [draft, setDraft] = useState(initialDraft);
  const [local, setLocal] = useState<AiBubble[]>([]);
  const [syncFromKey, setSyncFromKey] = useState<string | null | undefined>(undefined);
  const [busy, setBusy] = useState(false);
  const turnSeq = useRef(0);

  const latestKey = history?.at(-1)?.key ?? null;
  useEffect(() => {
    if (!busy && syncFromKey !== undefined && latestKey !== null && latestKey !== syncFromKey) {
      setLocal([]);
      setSyncFromKey(undefined);
    }
  }, [latestKey, busy, syncFromKey]);

  const bubbles: AiBubble[] = useMemo(
    () => [...(history ?? []).map((h) => ({ key: h.key, role: h.role, text: h.text, profiles: h.profiles })), ...local],
    [history, local],
  );
  const profileIds = useMemo(() => bubbles.flatMap((b) => b.profiles.map((p) => p._id)), [bubbles]);
  const originals = useAuthorizedPhotos(profileIds);

  const submit = async (text: string) => {
    const msg = text.trim();
    if (!msg || busy) return;
    const prevKey = latestKey;
    const turn = String(++turnSeq.current);
    setDraft("");
    setBusy(true);
    setSyncFromKey(undefined);
    onStart?.();
    setLocal((prev) => [
      ...prev.filter((b) => !b.pending),
      { key: `u-${turn}`, role: "user", text: msg, profiles: [] },
      { key: `a-${turn}`, role: "assistant", text: thinkingText, profiles: [], pending: true },
    ]);
    try {
      const res = await send({ text: msg });
      if (res.status === "ok" || res.status === "blocked") setSyncFromKey(prevKey);
      setLocal((prev) => [
        ...prev.filter((b) => !b.pending && b.key !== `u-${turn}`),
        { key: `u-${turn}`, role: "user", text: msg, profiles: [] },
        {
          key: `a-${turn}`,
          role: "assistant",
          text: res.reply,
          profiles: res.cards.map((c) => c.profile),
          reasons: Object.fromEntries(res.cards.map((c) => [c.profile._id, c.reason])),
        },
      ]);
      onReply?.(res);
    } catch {
      setLocal((prev) => [
        ...prev.filter((b) => !b.pending && b.key !== `u-${turn}`),
        { key: `u-${turn}`, role: "user", text: msg, profiles: [] },
        { key: `a-${turn}`, role: "assistant", text: errorText, profiles: [] },
      ]);
      onError?.();
    } finally {
      setBusy(false);
    }
  };

  const resetChat = async () => {
    await reset({});
    setLocal([]);
    setSyncFromKey(undefined);
    onReset?.();
  };

  return { history, draft, setDraft, bubbles, originals, busy, submit, resetChat };
}

