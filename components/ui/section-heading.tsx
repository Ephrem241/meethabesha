import { cn } from "@/lib/utils";

/** Eyebrow + display title (+ optional description and action) used to open page sections. */
export function SectionHeading({
  eyebrow,
  title,
  description,
  action,
  align = "center",
  className,
}: {
  eyebrow: string;
  title: React.ReactNode;
  description?: React.ReactNode;
  action?: React.ReactNode;
  align?: "center" | "left";
  className?: string;
}) {
  if (align === "left") {
    return (
      <div className={cn("flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between", className)}>
        <div className="max-w-2xl">
          <p className="eyebrow flex items-center gap-3">
            <span className="h-px w-8 bg-gradient-to-r from-gold to-transparent" aria-hidden />
            {eyebrow}
          </p>
          <h2 className="mt-3 font-display text-3xl leading-tight sm:text-[2.6rem]">{title}</h2>
          {description && <p className="mt-3 leading-relaxed text-muted">{description}</p>}
        </div>
        {action && <div className="shrink-0">{action}</div>}
      </div>
    );
  }
  return (
    <div className={cn("mx-auto max-w-2xl text-center", className)}>
      <p className="eyebrow flex items-center justify-center gap-3">
        <span className="h-px w-8 bg-gradient-to-l from-gold to-transparent" aria-hidden />
        {eyebrow}
        <span className="h-px w-8 bg-gradient-to-r from-gold to-transparent" aria-hidden />
      </p>
      <h2 className="mt-3 font-display text-3xl leading-tight sm:text-[2.6rem]">{title}</h2>
      {description && <p className="mt-3 leading-relaxed text-muted">{description}</p>}
      {action && <div className="mt-6">{action}</div>}
    </div>
  );
}
