import { describe, expect, test } from "vitest";
import { PRIVACY_TEXT, SAFETY_TEXT, TERMS_TEXT } from "@/convex/lib/siteTextPages";
import { parseHighlights, parseInline, parseRichText } from "./rich-text";

const words = (text: string) => [{ type: "text", text }];

describe("rich text", () => {
  test("headings, lists, notices and paragraphs", () => {
    expect(parseRichText("> Careful\n\n## Title\nOne\ntwo\n\nThree\n- a\n- b\r\n\n-not a list")).toEqual([
      { type: "notice", content: words("Careful") },
      { type: "heading", content: words("Title") },
      { type: "paragraph", content: words("One two") },
      { type: "paragraph", content: words("Three") },
      { type: "list", items: [words("a"), words("b")] },
      { type: "paragraph", content: words("-not a list") },
    ]);
  });

  test("bold and links; unsafe links stay plain text", () => {
    expect(parseInline("A **b** [c](/safety).")).toEqual([
      { type: "text", text: "A " },
      { type: "bold", text: "b" },
      { type: "text", text: " " },
      { type: "link", text: "c", href: "/safety" },
      { type: "text", text: "." },
    ]);
    for (const href of ["javascript:alert", "//evil.example", "/\\evil.example", "http://x.example", "data:text/html,x"]) {
      expect(parseInline(`[x](${href})`)).toEqual(words(`[x](${href})`));
    }
  });

  test("gold words in headings", () => {
    expect(parseHighlights("Sample *profiles*")).toEqual([{ text: "Sample ", gold: false }, { text: "profiles", gold: true }]);
    expect(parseHighlights("5 * 3")).toEqual([{ text: "5 * 3", gold: false }]);
  });

  test("the original pages have no leftover markup", () => {
    for (const page of [SAFETY_TEXT, PRIVACY_TEXT, TERMS_TEXT]) {
      const blocks = parseRichText(page);
      expect(blocks.filter((b) => b.type === "heading").length).toBeGreaterThan(4);
      const plain = blocks.flatMap((b) => (b.type === "list" ? b.items.flat() : b.content)).map((c) => c.text).join(" ");
      expect(plain).not.toMatch(/\*\*|\]\(|##|<|&\w+;/);
    }
  });
});
