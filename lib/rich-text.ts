/**
 * The small text format of the long pages edited in /admin/texts. It is parsed
 * into plain data and rendered as React elements (components/site/rich-text.tsx),
 * so saved text can never add HTML or scripts to a page.
 */
export type Inline = { type: "text" | "bold"; text: string } | { type: "link"; text: string; href: string };
export type Block = { type: "heading" | "paragraph" | "notice"; content: Inline[] } | { type: "list"; items: Inline[][] };

/** Links may go to a page of this site, an https address or an email address. */
const SAFE_LINK = /^(\/(?![/\\])|https:\/\/|mailto:)\S*$/;

export function parseInline(s: string): Inline[] {
  const out: Inline[] = [];
  let last = 0;
  for (const m of s.matchAll(/\*\*([^*]+)\*\*|\[([^\]]+)\]\(([^)\s]+)\)/g)) {
    if (m[3] && !SAFE_LINK.test(m[3])) continue; // left as typed
    if (m.index > last) out.push({ type: "text", text: s.slice(last, m.index) });
    out.push(m[1] ? { type: "bold", text: m[1] } : { type: "link", text: m[2], href: m[3] });
    last = m.index + m[0].length;
  }
  if (last < s.length) out.push({ type: "text", text: s.slice(last) });
  return out;
}

export function parseRichText(source: string): Block[] {
  const blocks: Block[] = [];
  // The block being added to, if any: consecutive lines of one kind belong together.
  let current: { kind: "paragraph" | "notice"; lines: string[] } | { kind: "list"; items: string[] } | undefined;
  const close = () => {
    if (current?.kind === "list") blocks.push({ type: "list", items: current.items.map(parseInline) });
    else if (current) blocks.push({ type: current.kind, content: parseInline(current.lines.join(" ")) });
    current = undefined;
  };
  for (const raw of source.split(/\r?\n/)) {
    const line = raw.trim();
    const [, mark, words = line] = /^(##|-|>)\s+(.+)$/.exec(line) ?? [];
    if (!line) {
      close();
    } else if (mark === "##") {
      close();
      blocks.push({ type: "heading", content: parseInline(words) });
    } else if (mark === "-") {
      if (current?.kind === "list") current.items.push(words);
      else {
        close();
        current = { kind: "list", items: [words] };
      }
    } else {
      const kind = mark ? "notice" : "paragraph";
      if (current && current.kind !== "list" && current.kind === kind) current.lines.push(words);
      else {
        close();
        current = { kind, lines: [words] };
      }
    }
  }
  close();
  return blocks;
}

/** Splits a heading into plain and *gold* parts. */
export function parseHighlights(s: string): { text: string; gold: boolean }[] {
  return s.split(/\*([^*]+)\*/).map((text, i) => ({ text, gold: i % 2 === 1 })).filter((p) => p.text);
}
