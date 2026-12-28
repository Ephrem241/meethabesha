import { cn } from "@/lib/utils";

/** Hat drawing on a 24×20 grid; the middle of the brim is at (11, 16.5). */
export function SantaHatShape() {
  return (
    <>
      <path d="M4 15C4.5 8 8.5 2.5 13.5 2.5C18 2.5 21 6 21.5 11C19.5 8.5 18 8 16.8 8.2C18 10.5 18.3 12.5 18 15Z" fill="#D62839" />
      <path d="M16.8 8.2C15.6 6.6 14.2 5.8 12.6 5.6C14.8 8 15.8 11 15.6 15H18C18.3 12.5 18 10.5 16.8 8.2Z" fill="#A31D2C" />
      <rect x="1.5" y="13.8" width="19" height="5.4" rx="2.7" fill="#FFF8F7" />
      <circle cx="21.4" cy="11.4" r="2.5" fill="#FFF8F7" />
    </>
  );
}

/** Santa hat for the top-left of a round avatar. The avatar must be positioned (`relative`). */
export function SantaHat({ className }: { className?: string }) {
  return (
    <svg
      data-festive
      viewBox="0 0 24 20"
      className={cn("pointer-events-none absolute -left-[14%] -top-[38%] w-[78%] -rotate-[20deg] drop-shadow-sm", className)}
      aria-hidden
    >
      <SantaHatShape />
    </svg>
  );
}

// Fixed values, so the server and the browser render the same flakes.
const FLAKES = Array.from({ length: 80 }, (_, i) => ({
  left: (i * 37.7 + 3) % 100,
  top: (i * 23.3 + 5) % 100,
  size: 3 + ((i * 7) % 6),
  duration: 11 + ((i * 5) % 10),
  delay: -((i * 3.7) % 20),
  drift: ((i * 29) % 90) - 45,
  opacity: 0.45 + ((i * 3) % 5) / 10,
}));

/** Falling snow over the whole screen, behind the page content. Fewer flakes on phones; still when motion is reduced. */
export function Snowfall() {
  return (
    <div data-festive className="pointer-events-none fixed inset-0 overflow-hidden" aria-hidden>
      {FLAKES.map((f, i) => (
        <span
          key={i}
          className={cn("snowflake", i % 2 === 1 && "max-md:hidden")}
          style={
            {
              left: `${f.left}%`,
              width: f.size,
              height: f.size,
              opacity: f.opacity,
              animationDuration: `${f.duration}s`,
              animationDelay: `${f.delay}s`,
              "--rest": `${f.top}vh`,
              "--drift": `${f.drift}px`,
            } as React.CSSProperties
          }
        />
      ))}
    </div>
  );
}

const BULBS = [
  { x: 20, y: 11.5, color: "#E33D7B" },
  { x: 60, y: 16, color: "#E8B76A" },
  { x: 100, y: 11.5, color: "#20B982" },
];

/** String of lights along the top edge of a section. */
export function ChristmasLights() {
  return (
    <svg data-festive className="pointer-events-none absolute inset-x-0 top-0 h-8 w-full" aria-hidden>
      <defs>
        <pattern id="christmas-lights" width="120" height="32" patternUnits="userSpaceOnUse">
          <path d="M0 2Q60 26 120 2" fill="none" stroke="#E8B76A" strokeOpacity="0.35" />
          {BULBS.map((b) => (
            <g key={b.x} fill={b.color}>
              <circle cx={b.x} cy={b.y + 3} r="7" opacity="0.18" />
              <ellipse cx={b.x} cy={b.y + 3} rx="2.6" ry="4" />
            </g>
          ))}
        </pattern>
      </defs>
      <rect width="100%" height="32" fill="url(#christmas-lights)" />
    </svg>
  );
}
