import { ChevronDown } from "lucide-react";
import type { TextItem } from "@/convex/lib/siteTexts";

export function Faq({ items }: { items: TextItem[] }) {
  return (
    <div className="space-y-3">
      {items.map((f, i) => (
        <details
          key={i}
          className="group rounded-2xl bg-plum/60 px-5 ring-1 ring-line transition open:bg-plum open:ring-gold/30 hover:ring-ivory/15 sm:px-6"
        >
          <summary className="flex cursor-pointer list-none items-center justify-between gap-4 py-5 text-left font-medium [&::-webkit-details-marker]:hidden">
            {f.title}
            <span className="grid size-8 shrink-0 place-items-center rounded-full bg-ivory/[0.05] ring-1 ring-line transition group-open:rotate-180 group-open:bg-gold/15 group-open:ring-gold/30">
              <ChevronDown className="size-4 text-muted group-open:text-gold" />
            </span>
          </summary>
          <p className="-mt-1 whitespace-pre-line pb-5 text-sm leading-relaxed text-muted">{f.body}</p>
        </details>
      ))}
    </div>
  );
}
