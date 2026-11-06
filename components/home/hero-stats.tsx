/** Stats strip under the hero (fixed marketing figures). */
const STATS = [
  { value: "100+", label: "Verified Profiles" },
  { value: "24/7", label: "Private Support" },
  { value: "2yrs+", label: "Trusted Service" },
  { value: "100%", label: "Discreet & Private" },
];

export function HeroStats() {
  return (
    <dl className="flex flex-wrap gap-px overflow-hidden rounded-2xl bg-ivory/[0.07] ring-1 ring-line">
      {STATS.map((s) => (
        <div key={s.label} className="flex min-w-[45%] flex-1 flex-col-reverse bg-midnight px-4 py-4 sm:min-w-0">
          <dt className="mt-1 text-[11px] font-medium uppercase tracking-[0.14em] text-muted">{s.label}</dt>
          <dd className="text-gradient-gold font-display text-2xl sm:text-[1.75rem]">{s.value}</dd>
        </div>
      ))}
    </dl>
  );
}
