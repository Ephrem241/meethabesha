import { cn } from "@/lib/utils";

/** Typography of long texts, also used by the preview in /admin/texts. */
export const PROSE =
  "space-y-6 text-[15.5px] leading-[1.8] text-ivory/75 [&_a:hover]:underline [&_a]:text-gold [&_a]:underline-offset-4 [&_h2]:mt-12 [&_h2]:flex [&_h2]:items-center [&_h2]:gap-3 [&_h2]:font-display [&_h2]:text-2xl [&_h2]:text-ivory [&_h2]:before:h-5 [&_h2]:before:w-0.5 [&_h2]:before:rounded-full [&_h2]:before:bg-gradient-to-b [&_h2]:before:from-gold-soft [&_h2]:before:to-gold [&_h2]:before:content-[''] [&_li]:ml-5 [&_li]:list-disc [&_li]:pl-1 [&_li]:marker:text-gold [&_strong]:text-ivory [&_ul]:space-y-2.5";

export function ProsePage({ eyebrow, title, updated, children }: { eyebrow: string; title: string; updated?: string; children: React.ReactNode }) {
  return (
    <div className="relative">
      <div className="pointer-events-none absolute inset-x-0 top-0 h-80 bg-[radial-gradient(ellipse_60%_100%_at_50%_0%,rgba(200,45,105,0.16),transparent_70%)]" aria-hidden />
      <article className="relative mx-auto max-w-3xl px-4 py-12 sm:px-6 sm:py-20">
        <header className="border-b border-line pb-10 text-center">
          <p className="eyebrow flex items-center justify-center gap-3">
            <span className="h-px w-8 bg-gradient-to-l from-gold to-transparent" aria-hidden />
            {eyebrow}
            <span className="h-px w-8 bg-gradient-to-r from-gold to-transparent" aria-hidden />
          </p>
          <h1 className="mt-4 font-display text-4xl leading-tight sm:text-[3.4rem]">{title}</h1>
          {updated && <p className="mt-4 text-sm text-muted">Last updated {updated}</p>}
        </header>
        <div className={cn("mt-10", PROSE)}>
          {children}
        </div>
      </article>
    </div>
  );
}
