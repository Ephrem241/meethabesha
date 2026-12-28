"use client";

import { ArrowDown, ArrowUp, ExternalLink, Plus, RotateCcw, Trash2 } from "lucide-react";
import Link from "next/link";
import { useEffect, useState } from "react";
import { toast } from "sonner";
import { PROSE } from "@/components/site/prose-page";
import { RichText } from "@/components/site/rich-text";
import { Button } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/ui/dialog";
import { Field, Input, Textarea } from "@/components/ui/input";
import { Badge, Card, PageHeader, Skeleton } from "@/components/ui/misc";
import { api } from "@/convex/_generated/api";
import {
  sameText,
  SITE_TEXT_KEYS,
  siteTextField,
  TEXT_GROUPS,
  TEXT_LIMITS,
  type ListField,
  type SiteTextKey,
  type TextGroup,
  type TextItem,
  type TextValue,
} from "@/convex/lib/siteTexts";
import { useViewer } from "@/hooks/use-viewer";
import { errorMessage } from "@/lib/errors";
import { useMutation, useQuery } from "@/lib/rpc/react";
import { siteConfig } from "@/lib/site";
import { cn, formatDateTime } from "@/lib/utils";

const GROUPS = Object.keys(TEXT_GROUPS) as TextGroup[];

type Drafts = Partial<Record<SiteTextKey, TextValue>>;

export default function AdminTextsPage() {
  const { viewer } = useViewer();
  const allowed = !!viewer?.permissions.includes("content.manage");
  const saved = useQuery(api.siteTexts.list, allowed ? {} : "skip");
  const save = useMutation(api.siteTexts.save);
  const reset = useMutation(api.siteTexts.reset);
  const [group, setGroup] = useState<TextGroup>("hero");
  // Unsaved edits, kept while switching between groups.
  const [drafts, setDrafts] = useState<Drafts>({});
  const [busy, setBusy] = useState<SiteTextKey | null>(null);
  const [resetting, setResetting] = useState<SiteTextKey | null>(null);

  const savedValue = (key: SiteTextKey): TextValue => saved?.find((s) => s.key === key)?.value ?? siteTextField(key).value;
  const isDirty = (key: SiteTextKey) => drafts[key] !== undefined && !sameText(drafts[key], savedValue(key));
  const anyDirty = SITE_TEXT_KEYS.some(isDirty);

  useEffect(() => {
    if (!anyDirty) return;
    const warn = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [anyDirty]);

  if (viewer && !allowed) return <p className="text-muted">You don&apos;t have permission to edit site texts.</p>;
  if (saved === undefined) return <Skeleton className="h-96" />;

  const setDraft = (key: SiteTextKey, value: TextValue | undefined) => setDrafts((d) => ({ ...d, [key]: value }));

  const run = async (key: SiteTextKey, work: () => Promise<unknown>, done: string) => {
    setBusy(key);
    try {
      await work();
      setDraft(key, undefined);
      setResetting(null);
      toast.success(done);
    } catch (err) {
      toast.error(errorMessage(err));
    } finally {
      setBusy(null);
    }
  };

  return (
    <div className="mx-auto max-w-4xl space-y-5">
      <PageHeader
        eyebrow="Content"
        title="Site texts"
        description={`Change the words on the website. Saved changes show right away. {site} becomes "${siteConfig.name}".`}
        actions={<Button asChild variant="secondary"><Link href={TEXT_GROUPS[group].path} target="_blank">View on site <ExternalLink /></Link></Button>}
      />

      <nav className="flex flex-wrap gap-2" aria-label="Text groups">
        {GROUPS.map((g) => {
          const unsaved = SITE_TEXT_KEYS.some((k) => siteTextField(k).group === g && isDirty(k));
          return (
            <Button key={g} size="sm" variant={g === group ? "gold" : "secondary"} aria-current={g === group ? "true" : undefined} onClick={() => setGroup(g)}>
              {TEXT_GROUPS[g].label}
              {unsaved && <span className="size-2 rounded-full bg-rose" role="img" aria-label="Unsaved changes" />}
            </Button>
          );
        })}
      </nav>

      {SITE_TEXT_KEYS.filter((k) => siteTextField(k).group === group).map((key) => {
        const field = siteTextField(key);
        const change = saved.find((s) => s.key === key);
        const value = drafts[key] ?? savedValue(key);
        const dirty = isDirty(key);
        const id = `text-${key.replace(".", "-")}`;
        return (
          <Card key={key}>
            <form
              onSubmit={(e) => {
                e.preventDefault();
                void run(key, () => save({ key, value }), "Text saved");
              }}
            >
              {field.kind === "list" ? (
                <ListEditor id={id} field={field} items={value as TextItem[]} onChange={(v) => setDraft(key, v)} />
              ) : (
                <Field label={field.label} htmlFor={id} hint={field.hint}>
                  {field.kind === "line" ? (
                    <Input id={id} required maxLength={TEXT_LIMITS.line} value={value as string} onChange={(e) => setDraft(key, e.target.value)} />
                  ) : (
                    <Textarea
                      id={id}
                      required
                      maxLength={TEXT_LIMITS[field.kind]}
                      value={value as string}
                      onChange={(e) => setDraft(key, e.target.value)}
                      className={cn(field.kind === "page" && "min-h-[28rem]")}
                    />
                  )}
                </Field>
              )}
              {field.kind === "page" && <PageHelp text={value as string} />}

              <div className="mt-4 flex flex-wrap items-center gap-2">
                <Button type="submit" size="sm" disabled={!dirty} loading={busy === key && resetting !== key}>Save</Button>
                {dirty && <Button size="sm" variant="ghost" type="button" disabled={busy === key} onClick={() => setDraft(key, undefined)}>Discard</Button>}
                {change && <Button size="sm" variant="ghost" type="button" disabled={busy === key} onClick={() => setResetting(key)}><RotateCcw /> Reset to original</Button>}
                <span className="ml-auto text-xs text-muted">
                  {dirty ? (
                    <span className="text-gold">Unsaved changes</span>
                  ) : change ? (
                    <><Badge tone="gold" className="mr-2">Changed</Badge>{formatDateTime(change.updatedAt)}{change.updatedBy && ` · ${change.updatedBy}`}</>
                  ) : (
                    "Original text"
                  )}
                </span>
              </div>
            </form>
          </Card>
        );
      })}

      <ConfirmDialog
        open={!!resetting}
        onOpenChange={(o) => !o && setResetting(null)}
        title="Reset to the original text?"
        description={resetting ? `Your version of "${siteTextField(resetting).label}" will be deleted.` : undefined}
        confirmLabel="Reset"
        tone="danger"
        loading={!!resetting && busy === resetting}
        onConfirm={() => resetting && void run(resetting, () => reset({ key: resetting }), "Original text restored")}
      />
    </div>
  );
}

function ListEditor({ id, field, items, onChange }: { id: string; field: ListField; items: TextItem[]; onChange: (items: TextItem[]) => void }) {
  const edit = (i: number, change: Partial<TextItem>) => onChange(items.map((item, n) => (n === i ? { ...item, ...change } : item)));
  const move = (i: number, d: -1 | 1) => {
    const next = [...items];
    [next[i], next[i + d]] = [next[i + d], next[i]];
    onChange(next);
  };
  return (
    <div>
      <h2 className="font-display text-xl">{field.label} <span className="text-sm text-muted">({items.length})</span></h2>
      {items.length === 0 && <p className="mt-3 text-sm text-muted">Nothing here. Once saved, this part is hidden on the site.</p>}
      <ol className="mt-4 space-y-3">
        {items.map((item, i) => {
          const name = `${field.itemLabel} ${i + 1}`;
          return (
            <li key={i} className="rounded-xl bg-midnight/40 p-4 ring-1 ring-line">
              <div className="mb-2 flex items-center gap-1">
                <span className="flex-1 text-sm capitalize text-muted">{name}</span>
                <Button type="button" variant="ghost" size="icon" aria-label={`Move ${name} up`} disabled={i === 0} onClick={() => move(i, -1)}><ArrowUp /></Button>
                <Button type="button" variant="ghost" size="icon" aria-label={`Move ${name} down`} disabled={i === items.length - 1} onClick={() => move(i, 1)}><ArrowDown /></Button>
                <Button type="button" variant="ghost" size="icon" aria-label={`Delete ${name}`} onClick={() => onChange(items.filter((_, n) => n !== i))}><Trash2 /></Button>
              </div>
              <div className="space-y-3">
                <Field label={field.titleLabel} htmlFor={`${id}-${i}-title`}>
                  <Input id={`${id}-${i}-title`} required maxLength={TEXT_LIMITS.itemTitle} value={item.title} onChange={(e) => edit(i, { title: e.target.value })} />
                </Field>
                <Field label={field.bodyLabel} htmlFor={`${id}-${i}-body`}>
                  <Textarea id={`${id}-${i}-body`} required className="min-h-20" maxLength={TEXT_LIMITS.itemBody} value={item.body} onChange={(e) => edit(i, { body: e.target.value })} />
                </Field>
              </div>
            </li>
          );
        })}
      </ol>
      <Button type="button" variant="secondary" size="sm" className="mt-3" disabled={items.length >= TEXT_LIMITS.items} onClick={() => onChange([...items, { title: "", body: "" }])}>
        <Plus /> Add {field.itemLabel}
      </Button>
    </div>
  );
}

function PageHelp({ text }: { text: string }) {
  return (
    <div className="mt-3 space-y-3 text-sm text-muted">
      <p>
        Start a line with <code>## </code> for a heading, <code>- </code> for a list item or <code>&gt; </code> for a highlighted notice. Leave an empty line between
        paragraphs. Write <code>**bold**</code> for bold and <code>[link text](/safety)</code> for a link.
      </p>
      <details className="rounded-xl bg-midnight/40 px-4 py-3 ring-1 ring-line">
        <summary className="cursor-pointer font-medium text-ivory">Preview</summary>
        <div className={cn("mt-4", PROSE)}><RichText text={text.replaceAll("{site}", siteConfig.name)} /></div>
      </details>
    </div>
  );
}
