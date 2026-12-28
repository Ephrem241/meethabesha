import Link from "next/link";
import { Fragment } from "react";
import { parseHighlights, parseRichText, type Inline } from "@/lib/rich-text";
import { cn } from "@/lib/utils";

function Words({ content }: { content: Inline[] }) {
  return content.map((c, i) => {
    if (c.type === "bold") return <strong key={i}>{c.text}</strong>;
    if (c.type === "link") return c.href.startsWith("/") ? <Link key={i} href={c.href}>{c.text}</Link> : <a key={i} href={c.href} rel="noopener">{c.text}</a>;
    return <Fragment key={i}>{c.text}</Fragment>;
  });
}

/** A long page text (format: lib/rich-text.ts). Styled by the surrounding ProsePage. */
export function RichText({ text }: { text: string }) {
  return parseRichText(text).map((b, i) => {
    if (b.type === "list") return <ul key={i}>{b.items.map((item, n) => <li key={n}><Words content={item} /></li>)}</ul>;
    if (b.type === "heading") return <h2 key={i}><Words content={b.content} /></h2>;
    if (b.type === "notice") return <p key={i} className="rounded-xl bg-warning/10 p-4 text-sm text-warning ring-1 ring-warning/30"><Words content={b.content} /></p>;
    return <p key={i}><Words content={b.content} /></p>;
  });
}

/** A heading whose *starred* words are gold. */
export function GoldText({ text, className }: { text: string; className?: string }) {
  return parseHighlights(text).map((p, i) =>
    p.gold ? <span key={i} className={cn("text-gradient-gold italic", className)}>{p.text}</span> : <Fragment key={i}>{p.text}</Fragment>,
  );
}
