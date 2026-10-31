/** Shared logo mark for generated PNG icons / social images (next/og). */
export function BrandMark({ size }: { size: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 32 32">
      <defs>
        <linearGradient id="r" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stopColor="#E33D7B" /><stop offset="1" stopColor="#C82D69" /></linearGradient>
        <linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stopColor="#F6D8A6" /><stop offset="1" stopColor="#E8B76A" /></linearGradient>
      </defs>
      <circle cx="12" cy="16" r="8" fill="url(#r)" />
      <circle cx="20" cy="16" r="8" fill="none" stroke="url(#g)" strokeWidth="2.2" />
    </svg>
  );
}
