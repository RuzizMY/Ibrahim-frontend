"use client";

import { useId, useMemo } from "react";

import type { UptimeBucket } from "@/components/observe/AvailabilityStrip";

const W = 120;
const H = 28;

/**
 * Running uptime across the window as a row-height sparkline, split at the SLO
 * target: the area above the target line is tinted ok, the area below it error,
 * so a row that dipped under its objective reads at a glance without a legend.
 * Same running figure the detail page's Availability chart ends on.
 */
export function UptimeSpark({
  buckets,
  target,
  label,
}: {
  buckets: UptimeBucket[] | undefined;
  target: number;
  label: string;
}) {
  const uid = useId().replace(/:/g, "");
  const shape = useMemo(() => {
    if (!buckets || buckets.length < 2) return null;
    const running: number[] = [];
    for (let i = 0, up = 0; i < buckets.length; i++) {
      if (buckets[i].up) up += 1;
      running.push((up / (i + 1)) * 100);
    }
    // availability sits near the top of the scale — floor just under the lowest point or the target
    const lowest = Math.min(...running, target);
    const floor = Math.max(0, lowest - Math.max(0.5, (100 - lowest) * 0.5));
    const y = (v: number) => (H * (100 - v)) / (100 - floor || 1);
    const step = W / (running.length - 1);
    const line = running.map((v, i) => `${i === 0 ? "M" : "L"}${(i * step).toFixed(2)},${y(v).toFixed(2)}`).join(" ");
    const ty = Math.min(H, Math.max(0, y(target)));
    return { line, ty, area: `${line} L${W},${ty} L0,${ty} Z`, below: running.some((v) => v < target) };
  }, [buckets, target]);

  if (!shape) return <div className="h-7 w-full rounded bg-muted/50" aria-label={`${label}: not measured yet`} />;

  return (
    <svg
      role="img"
      aria-label={`${label}, running uptime against a ${target}% target`}
      viewBox={`0 0 ${W} ${H}`}
      preserveAspectRatio="none"
      className="h-7 w-full overflow-visible"
    >
      <defs>
        <clipPath id={`${uid}-above`}>
          <rect x="0" y="0" width={W} height={shape.ty} />
        </clipPath>
        <clipPath id={`${uid}-below`}>
          <rect x="0" y={shape.ty} width={W} height={H - shape.ty} />
        </clipPath>
      </defs>
      <path d={shape.area} clipPath={`url(#${uid}-above)`} fill="var(--ok)" fillOpacity={0.16} />
      <path d={shape.area} clipPath={`url(#${uid}-below)`} fill="var(--error)" fillOpacity={0.2} />
      <line
        x1="0"
        x2={W}
        y1={shape.ty}
        y2={shape.ty}
        stroke="var(--fg-subtle)"
        strokeDasharray="2 2"
        strokeWidth={1}
        vectorEffect="non-scaling-stroke"
      />
      <path
        d={shape.line}
        fill="none"
        stroke={shape.below ? "var(--error)" : "var(--ok)"}
        strokeWidth={1.5}
        strokeLinejoin="round"
        vectorEffect="non-scaling-stroke"
      />
    </svg>
  );
}
