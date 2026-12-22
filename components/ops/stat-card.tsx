import type { KeyboardEvent, ReactNode } from "react";
import { cn } from "@/lib/utils";
import { StatusPill, statusBgClass, statusTextClass, type Status } from "./status";

/**
 * A KPI card with its evidence attached. The plain `KpiTile` says a number; this
 * says the number, how it compares, which item is worst, the SHAPE behind it
 * (one small chart), and a legend that puts words on that chart's colours.
 *
 *   [icon] Title                         ← what is counted
 *          subtitle                      ← the scope ("last 7 days")
 *   27 of 32  [chip]                     ← value · context · state in words
 *   Worst  Name of the item     7d ago   ← the one row worth opening
 *   ▮▮▮▮▮▮▮▮▮▮▮▮▮▮▮                      ← chart (TickStrip · DayBars · SegmentBar)
 *   ─────────────────────────────────
 *   ▍24 healthy  ▍3 failing              ← legend (Legend)
 *
 * Colour stays state (STYLING.md §5.3): the chip, the chart and the legend share
 * one tone per state, and the card itself is never tinted. Everything below the
 * value is optional, so a card can be as small as a KpiTile with an icon.
 */
export function StatCard({
  icon,
  title,
  subtitle,
  value,
  context,
  badge,
  detail,
  chart,
  footer,
  onClick,
  pressed,
  className,
}: {
  icon: ReactNode;
  title: ReactNode;
  subtitle?: ReactNode;
  value: ReactNode;
  /** muted text after the value — "of 32", "+ 3 acknowledged" */
  context?: ReactNode;
  /** the state in a word or two, as a status chip */
  badge?: { status: Status; label: ReactNode } | null;
  /** one line naming the worst / latest item — see `StatDetail` */
  detail?: ReactNode;
  chart?: ReactNode;
  /** a `Legend`, or a couple of figures */
  footer?: ReactNode;
  /** makes the card a toggle (e.g. "filter the list below to this") */
  onClick?: () => void;
  pressed?: boolean;
  className?: string;
}) {
  // a clickable card is a div with button semantics, not a <button>: a button may only
  // hold phrasing content, and this one holds paragraphs and block charts
  return (
    <div
      {...(onClick
        ? {
            role: "button",
            tabIndex: 0,
            onClick,
            onKeyDown: (e: KeyboardEvent) => {
              if (e.key === "Enter" || e.key === " ") {
                e.preventDefault();
                onClick();
              }
            },
            "aria-pressed": !!pressed,
          }
        : {})}
      className={cn(
        "surface-highlight flex min-w-0 flex-col overflow-hidden rounded-xl border border-border bg-card text-left",
        onClick &&
          "cursor-pointer outline-none transition-colors hover:border-border-strong focus-visible:ring-2 focus-visible:ring-ring",
        pressed && "ring-2 ring-foreground/40",
        className,
      )}
    >
      <div className="flex flex-1 flex-col gap-3 p-4">
        <div className="flex min-w-0 items-center gap-3">
          <span
            aria-hidden
            className="flex size-8 shrink-0 items-center justify-center rounded-lg border border-border bg-elev-2 text-foreground [&_svg]:size-4"
          >
            {icon}
          </span>
          <span className="min-w-0">
            <span className="block truncate text-sm font-medium text-foreground">{title}</span>
            {subtitle != null && <span className="block truncate text-xs text-muted-foreground">{subtitle}</span>}
          </span>
        </div>

        <div className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1">
          <span className="text-[26px] leading-none font-semibold tracking-tight tabular-nums text-foreground">{value}</span>
          {context != null && <span className="text-sm text-muted-foreground tabular-nums">{context}</span>}
          {badge && <StatusPill status={badge.status}>{badge.label}</StatusPill>}
        </div>

        {detail}
        {chart && <div className="mt-auto">{chart}</div>}
      </div>
      {footer != null && (
        <div className="flex min-h-9 flex-wrap items-center gap-x-4 gap-y-1 border-t border-border bg-muted/30 px-4 py-2 text-xs text-muted-foreground">
          {footer}
        </div>
      )}
    </div>
  );
}

/** "Worst  Name of the item   7d ago" — a muted label, the item, and a right-aligned fact. */
export function StatDetail({ label, children, aside }: { label: ReactNode; children: ReactNode; aside?: ReactNode }) {
  return (
    <p className="flex min-w-0 items-center gap-2 text-[13px]">
      <span className="shrink-0 text-xs text-muted-foreground">{label}</span>
      <span className="min-w-0 flex-1 truncate text-foreground">{children}</span>
      {aside != null && <span className="shrink-0 text-xs text-muted-foreground tabular-nums">{aside}</span>}
    </p>
  );
}

/**
 * One tick per item, coloured by its state — the population at a glance (24
 * green, 3 red). Past `max` items the ticks are counted down proportionally, so
 * a fleet of 400 still draws as one row. With no items it draws faint ticks, so
 * an empty card keeps its shape. Decorative: the legend carries the words.
 */
export function TickStrip({ items, max = 48, className }: { items: Status[]; max?: number; className?: string }) {
  let ticks: (Status | null)[] = items;
  if (items.length > max) {
    // keep each state's share, at least one tick for any state present
    const counts = new Map<Status, number>();
    for (const s of items) counts.set(s, (counts.get(s) ?? 0) + 1);
    ticks = [];
    for (const [s, n] of counts) {
      const k = Math.max(1, Math.round((n / items.length) * max));
      for (let i = 0; i < k; i++) ticks.push(s);
    }
  }
  if (ticks.length === 0) ticks = Array.from({ length: 24 }, () => null);
  return (
    <div aria-hidden className={cn("flex h-5 items-stretch gap-[3px] overflow-hidden", className)}>
      {ticks.map((s, i) => (
        <span key={i} className={cn("w-[3px] shrink-0 rounded-full", s ? statusBgClass(s) : "bg-border")} />
      ))}
    </div>
  );
}

/**
 * Per-day bars, each a stack of states (shipped over failed), labelled at both
 * ends. Heights are relative to the busiest day; a day with nothing draws a
 * hairline so the axis stays readable.
 */
export function DayBars({
  days,
  className,
}: {
  days: { label: string; parts: { status: Status; value: number }[] }[];
  className?: string;
}) {
  const totals = days.map((d) => d.parts.reduce((n, p) => n + p.value, 0));
  const peak = Math.max(1, ...totals);
  return (
    <div aria-hidden className={cn("space-y-1", className)}>
      <div className="flex h-10 items-end gap-1">
        {days.map((d, i) => (
          <div key={i} className="flex h-full flex-1 flex-col justify-end">
            {totals[i] === 0 ? (
              <span className="h-px rounded-full bg-border" />
            ) : (
              <span
                className="flex flex-col-reverse overflow-hidden rounded-sm"
                style={{ height: `${Math.max(8, (totals[i]! / peak) * 100)}%` }}
              >
                {d.parts
                  .filter((p) => p.value > 0)
                  .map((p) => (
                    <span key={p.status} className={statusBgClass(p.status)} style={{ flexGrow: p.value }} />
                  ))}
              </span>
            )}
          </div>
        ))}
      </div>
      {days.length > 1 && (
        <div className="flex justify-between text-[11px] text-fg-subtle">
          <span>{days[0]!.label}</span>
          <span>{days[days.length - 1]!.label}</span>
        </div>
      )}
    </div>
  );
}

/** A proportion bar: each part's share of the whole, in its state's colour. */
export function SegmentBar({ parts, className }: { parts: { status: Status; value: number }[]; className?: string }) {
  const shown = parts.filter((p) => p.value > 0);
  return (
    <div aria-hidden className={cn("flex h-1.5 gap-0.5 overflow-hidden rounded-full", className)}>
      {shown.length === 0 ? (
        <span className="flex-1 bg-border" />
      ) : (
        shown.map((p) => <span key={p.status} className={statusBgClass(p.status)} style={{ flexGrow: p.value }} />)
      )}
    </div>
  );
}

/** The footer legend: a short bar in the state's colour, then "24 healthy". Zero entries are left out. */
export function Legend({
  items,
  keepZero = false,
}: {
  items: { status: Status; label: string; value: number }[];
  /** show an entry even at 0 (the first one usually — "0 firing" is the news) */
  keepZero?: boolean;
}) {
  const shown = items.filter((it, i) => it.value > 0 || (keepZero && i === 0));
  return (
    <>
      {shown.map((it) => (
        <span key={it.label} className="inline-flex items-center gap-1.5 tabular-nums">
          <span aria-hidden className={cn("h-2.5 w-[3px] rounded-full", statusBgClass(it.status))} />
          {it.value} {it.label}
        </span>
      ))}
    </>
  );
}

/** Average a long series down to `points`, keeping gaps as gaps. */
function thin(values: (number | null)[], points: number): (number | null)[] {
  if (values.length <= points) return values;
  const per = Math.ceil(values.length / points);
  const out: (number | null)[] = [];
  for (let i = 0; i < values.length; i += per) {
    const nums = values.slice(i, i + per).filter((v): v is number => v != null);
    out.push(nums.length ? nums.reduce((a, b) => a + b, 0) / nums.length : null);
  }
  return out;
}

/**
 * A metric over time as a thin line with a soft fill — the shape of a series
 * (latency, CPU) where the tick/bar charts count items. Neutral unless the
 * value is a state (STYLING.md: colour means state); gaps stay gaps. Fewer
 * than two points draws a flat hairline so the card keeps its height.
 */
export function TrendLine({
  values,
  status = "neutral",
  points = 48,
  className,
}: {
  values: (number | null)[];
  status?: Status;
  points?: number;
  className?: string;
}) {
  const data = thin(values, points);
  const defined = data.flatMap((v, i) => (v == null ? [] : [{ i, v }]));
  const tone = status === "neutral" ? "text-muted-foreground" : statusTextClass(status);
  if (defined.length === 0) {
    return <div aria-hidden className={cn("flex h-10 items-end", className)}><span className="h-px w-full bg-border" /></div>;
  }
  const nums = defined.map((d) => d.v);
  const min = Math.min(...nums);
  const max = Math.max(...nums);
  // a flat series sits in the middle, not on the floor
  const span = max - min;
  const W = 100;
  const H = 40;
  const x = (i: number) => (data.length === 1 ? W / 2 : (i / (data.length - 1)) * W);
  const y = (v: number) => (span === 0 ? H / 2 : H - 2 - ((v - min) / span) * (H - 4));
  const pt = (d: { i: number; v: number }) => `${x(d.i).toFixed(2)},${y(d.v).toFixed(2)}`;

  // Solid where neighbouring buckets both reported; a FAINT DASHED bridge across a
  // gap (an empty bucket is "no data", not zero — but the shape should still read as
  // one line); a lone point is a short tick, since a path of one point draws nothing.
  const solid: string[] = [];
  const bridges: string[] = [];
  let run: { i: number; v: number }[] = [];
  const flush = () => {
    if (run.length > 1) solid.push(run.map((d, k) => `${k ? "L" : "M"}${pt(d)}`).join(" "));
    run = [];
  };
  const tick = 1.6; // half-width of a lone point, in viewBox units
  defined.forEach((d, k) => {
    const prev = defined[k - 1];
    if (prev && d.i !== prev.i + 1) {
      flush();
      bridges.push(`M${pt(prev)} L${pt(d)}`);
    }
    run.push(d);
  });
  flush();
  const lone = defined.filter((d, k) => {
    const prev = defined[k - 1];
    const next = defined[k + 1];
    return (!prev || prev.i !== d.i - 1) && (!next || next.i !== d.i + 1);
  });
  const first = defined[0]!;
  const lastPt = defined[defined.length - 1]!;
  const area =
    defined.length > 1
      ? `M${pt(first)} ${defined.slice(1).map((d) => `L${pt(d)}`).join(" ")} L${x(lastPt.i).toFixed(2)},${H} L${x(first.i).toFixed(2)},${H} Z`
      : null;
  const stroke = { fill: "none", stroke: "currentColor", vectorEffect: "non-scaling-stroke" as const, strokeLinejoin: "round" as const, strokeLinecap: "round" as const };
  return (
    <svg aria-hidden viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" className={cn("h-10 w-full", tone, className)}>
      {area && <path d={area} fill="currentColor" fillOpacity={0.08} />}
      {bridges.map((d, k) => (
        <path key={`b${k}`} d={d} {...stroke} strokeWidth={1} strokeOpacity={0.45} strokeDasharray="2 3" />
      ))}
      {solid.map((d, k) => (
        <path key={`s${k}`} d={d} {...stroke} strokeWidth={1.5} />
      ))}
      {lone.map((d) => (
        <path
          key={`p${d.i}`}
          d={`M${Math.max(0, x(d.i) - tick).toFixed(2)},${y(d.v).toFixed(2)} L${Math.min(W, x(d.i) + tick).toFixed(2)},${y(d.v).toFixed(2)}`}
          {...stroke}
          strokeWidth={2}
        />
      ))}
    </svg>
  );
}

/**
 * A count over time as bars (failures per bucket). Bars are drawn in `status`
 * only where the value is above zero; a zero bucket is a hairline, so "nothing
 * failed" reads as a flat, quiet row.
 */
export function ValueBars({
  values,
  status = "neutral",
  points = 32,
  className,
}: {
  values: (number | null)[];
  status?: Status;
  points?: number;
  className?: string;
}) {
  const data = thin(values, points);
  const peak = Math.max(1, ...data.map((v) => v ?? 0));
  const shown = data.length ? data : Array.from({ length: 24 }, () => null);
  return (
    <div aria-hidden className={cn("flex h-10 items-end gap-[2px]", className)}>
      {shown.map((v, i) =>
        v == null || v <= 0 ? (
          <span key={i} className="h-px flex-1 rounded-full bg-border" />
        ) : (
          <span
            key={i}
            className={cn("flex-1 rounded-sm", statusBgClass(status))}
            style={{ height: `${Math.max(10, (v / peak) * 100)}%` }}
          />
        ),
      )}
    </div>
  );
}
