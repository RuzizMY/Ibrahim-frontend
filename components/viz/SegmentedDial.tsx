"use client";

// The segmented speedometer: 48 ticks on a 270° arc, open at the bottom. Lit ticks
// show the value, unlit ones keep a faint trace of their colour so the scale reads
// even at 0. One drawing shared by the Fleet Agent capacity dials and Observe's
// `gauge` panel, so the two never drift into two different-looking dials.

import { cn } from "@/lib/utils";

const TICKS = 48;
// 0° is twelve o'clock, clockwise positive
const START = -135;
const SWEEP = 270;

/**
 * ok → warn → error by position, mixed from the status tokens so the dial follows
 * the theme (and light mode) instead of a hard-coded hue. warn is reached at 60%.
 * Every tick keeps the colour of its POSITION, not of the value.
 */
export function dialGradient(position: number): string {
  const t = Math.max(0, Math.min(1, position));
  if (t <= 0.6) return `color-mix(in oklab, var(--warn) ${Math.round((t / 0.6) * 100)}%, var(--ok))`;
  return `color-mix(in oklab, var(--error) ${Math.round(((t - 0.6) / 0.4) * 100)}%, var(--warn))`;
}

export function SegmentedDial({
  fraction,
  colourAt = dialGradient,
  label,
  className,
  children,
}: {
  /** 0–1, or null for "not reported" — lights nothing, rather than reading as 0 */
  fraction: number | null;
  /** colour of the tick at a position along the dial, 0–1 */
  colourAt?: (position: number) => string;
  /** accessible name for the drawing */
  label: string;
  className?: string;
  /** centred over the dial — the value, an icon, a caption */
  children?: React.ReactNode;
}) {
  const clamped = fraction == null ? null : Math.max(0, Math.min(1, fraction));
  const lit = clamped == null ? 0 : Math.round(clamped * TICKS);

  return (
    <div className={cn("relative", className)}>
      <svg viewBox="0 0 200 200" className="h-full w-full" role="img" aria-label={label}>
        {Array.from({ length: TICKS }, (_, i) => {
          const position = i / (TICKS - 1);
          const angle = ((START + SWEEP * position) * Math.PI) / 180;
          const sin = Math.sin(angle);
          const cos = Math.cos(angle);
          return (
            <line
              key={i}
              x1={100 + 68 * sin}
              y1={100 - 68 * cos}
              x2={100 + 92 * sin}
              y2={100 - 92 * cos}
              strokeWidth={5.5}
              strokeLinecap="round"
              stroke={colourAt(position)}
              strokeOpacity={i < lit ? 1 : 0.15}
            />
          );
        })}
      </svg>
      {children ? (
        <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center gap-1">
          {children}
        </div>
      ) : null}
    </div>
  );
}
