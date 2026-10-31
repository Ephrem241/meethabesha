"use client";

import { X } from "lucide-react";
import { useState } from "react";

export function TagInput({ id, value, onChange, placeholder, max = 20 }: { id?: string; value: string[]; onChange: (v: string[]) => void; placeholder?: string; max?: number }) {
  const [draft, setDraft] = useState("");
  const add = (raw: string) => {
    const parts = raw.split(",").map((s) => s.trim()).filter(Boolean);
    const next = [...value];
    for (const p of parts) if (!next.some((v) => v.toLowerCase() === p.toLowerCase()) && next.length < max) next.push(p.slice(0, 40));
    onChange(next);
    setDraft("");
  };
  return (
    <div className="flex min-h-11 flex-wrap items-center gap-1.5 rounded-xl bg-midnight/60 px-2 py-1.5 ring-1 ring-inset ring-line focus-within:ring-2 focus-within:ring-gold/70">
      {value.map((t) => (
        <span key={t} className="inline-flex items-center gap-1 rounded-full bg-ivory/10 py-0.5 pl-2.5 pr-1 text-xs">
          {t}
          <button type="button" onClick={() => onChange(value.filter((v) => v !== t))} className="grid size-4 place-items-center rounded-full hover:bg-ivory/15" aria-label={`Remove ${t}`}><X className="size-3" /></button>
        </span>
      ))}
      <input
        id={id}
        value={draft}
        onChange={(e) => (e.target.value.endsWith(",") ? add(e.target.value) : setDraft(e.target.value))}
        onKeyDown={(e) => {
          if (e.key === "Enter") { e.preventDefault(); if (draft.trim()) add(draft); }
          if (e.key === "Backspace" && !draft && value.length) onChange(value.slice(0, -1));
        }}
        onBlur={() => draft.trim() && add(draft)}
        placeholder={value.length ? "" : placeholder}
        className="min-w-24 flex-1 bg-transparent px-1.5 py-1 text-sm outline-none placeholder:text-muted/70"
      />
    </div>
  );
}
