"use client";

import { useEffect, useRef, useState } from "react";

/**
 * Single-series bar chart (one hue, no legend — the card title names the series).
 * Hover/focus (or a tap on touch screens) shows a tooltip; a data table is provided for accessibility.
 */
export function BarChart({ data, format, label }: { data: { date: string; value: number }[]; format: (v: number) => string; label: string }) {
  const [hover, setHover] = useState<number | null>(null);
  const svgRef = useRef<SVGSVGElement>(null);
  // Observe the wrapper: for an <svg>, ResizeObserver reports its internal (viewBox) size, not its on-screen width.
  const boxRef = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(600);
  // The SVG scales with its box, so scale label text back up to ~11px on narrow screens.
  useEffect(() => {
    const el = boxRef.current;
    if (!el) return;
    setWidth(el.getBoundingClientRect().width || 600); // right away, not only on the first observer callback
    if (typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver(([e]) => e && setWidth(e.contentRect.width || 600));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  const W = 600;
  const H = 180;
  const fontSize = Math.min(24, (11 * W) / Math.max(width, 1));
  const padB = Math.max(22, fontSize + 10);
  const padT = 8;
  const max = Math.max(1, ...data.map((d) => d.value));
  const n = data.length || 1;
  const slot = W / n;
  const gap = 2;
  const barW = Math.max(2, slot - gap);
  const y = (v: number) => H - padB - ((H - padB - padT) * v) / max;
  const short = (d: string) => new Date(`${d}T00:00:00Z`).toLocaleDateString("en-GB", { day: "numeric", month: "short", timeZone: "UTC" });
  const total = data.reduce((s, d) => s + d.value, 0);
  // Touch: tap a bar to show its value (bars are only ~10px wide on a phone).
  const pick = (clientX: number) => {
    const el = svgRef.current;
    if (!el || !data.length) return;
    const box = el.getBoundingClientRect();
    const i = Math.floor(((clientX - box.left) / box.width) * n);
    setHover(Math.max(0, Math.min(n - 1, i)));
  };

  return (
    <div>
      <div ref={boxRef} className="relative">
        <svg
          ref={svgRef}
          viewBox={`0 0 ${W} ${H}`}
          className="h-44 w-full touch-pan-y"
          role="img"
          aria-label={`${label}: ${format(total)} over the last ${data.length} days`}
          onMouseLeave={() => setHover(null)}
          onPointerDown={(e) => e.pointerType !== "mouse" && pick(e.clientX)}
          onPointerMove={(e) => e.pointerType !== "mouse" && e.buttons > 0 && pick(e.clientX)}
        >
          {[0.5, 1].map((f) => (
            <line key={f} x1={0} x2={W} y1={y(max * f)} y2={y(max * f)} stroke="rgb(255 248 247 / 0.07)" strokeDasharray="3 4" />
          ))}
          <line x1={0} x2={W} y1={H - padB} y2={H - padB} stroke="rgb(255 248 247 / 0.15)" />
          {data.map((d, i) => {
            const top = y(d.value);
            const h = Math.max(0, H - padB - top);
            const x = i * slot + gap / 2;
            const r = Math.min(4, barW / 2, h);
            return (
              <g key={d.date}>
                {h > 0 && (
                  <path
                    d={`M${x},${H - padB} V${top + r} Q${x},${top} ${x + r},${top} H${x + barW - r} Q${x + barW},${top} ${x + barW},${top + r} V${H - padB} Z`}
                    fill={hover === i ? "#e33d7b" : "#c82d69"}
                    opacity={hover === null || hover === i ? 1 : 0.55}
                  />
                )}
                <rect
                  x={i * slot} y={0} width={slot} height={H} fill="transparent" tabIndex={0}
                  aria-label={`${short(d.date)}: ${format(d.value)}`}
                  onMouseEnter={() => setHover(i)} onFocus={() => setHover(i)} onBlur={() => setHover(null)}
                />
              </g>
            );
          })}
          {[0, Math.floor(n / 2), n - 1].map((i) => data[i] && (
            <text key={i} x={i * slot + slot / 2} y={H - 6} textAnchor={i === 0 ? "start" : i === n - 1 ? "end" : "middle"} fontSize={fontSize} fill="#a9a0ae">{short(data[i].date)}</text>
          ))}
        </svg>
        {hover !== null && data[hover] && (
          <div
            className="pointer-events-none absolute -top-2 z-10 -translate-x-1/2 -translate-y-full rounded-lg bg-midnight px-2.5 py-1.5 text-xs shadow-xl ring-1 ring-line"
            style={{ left: `${Math.min(92, Math.max(8, ((hover + 0.5) / n) * 100))}%` }}
          >
            <div className="text-muted">{short(data[hover].date)}</div>
            <div className="font-medium text-ivory">{format(data[hover].value)}</div>
          </div>
        )}
      </div>
      <details className="mt-2 text-xs text-muted">
        <summary className="cursor-pointer select-none">View as table</summary>
        <div className="mt-2 max-h-48 overflow-y-auto">
          <table className="w-full">
            <thead><tr><th className="py-1 text-left font-medium">Date</th><th className="py-1 text-right font-medium">{label}</th></tr></thead>
            <tbody>{data.map((d) => <tr key={d.date}><td className="py-0.5">{d.date}</td><td className="py-0.5 text-right text-ivory/80">{format(d.value)}</td></tr>)}</tbody>
          </table>
        </div>
      </details>
    </div>
  );
}
