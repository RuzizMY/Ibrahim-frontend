"use client";

// The health strip: four headline numbers in one tray — icon + label, the value
// coloured by its state, a sparkline of the window behind it, and a chip saying
// how far it sits from where it should be. A sentence and an action underneath.
// Used by /observe/[id] and /kubernetes/clusters/[id]; the numbers are the page's.

import type { ReactNode } from "react";
import Link from "next/link";
import { CircleHelp } from "lucide-react";
import { Line, LineChart, ResponsiveContainer, YAxis } from "recharts";

import { cn } from "@/lib/utils";

export type HealthTone = "ok" | "warn" | "error" | "info" | "neutral";

const CHIP: Record<HealthTone, string> = {
  ok: "border-ok/15 bg-ok/10 text-ok",
  warn: "border-warn/15 bg-warn/10 text-warn",
  error: "border-error/15 bg-error/10 text-error",
  info: "border-info/15 bg-info/10 text-info",
  neutral: "border-border bg-elev-2 text-foreground",
};

/** The number itself carries the state — neutral stays foreground, a measure with no verdict. */
const VALUE: Record<HealthTone, string> = {
  ok: "text-ok",
  warn: "text-warn",
  error: "text-error",
  info: "text-info",
  neutral: "text-foreground",
};

const ICON: Record<HealthTone, string> = {
  ok: "[&_svg]:text-ok",
  warn: "[&_svg]:text-warn",
  error: "[&_svg]:text-error",
  info: "[&_svg]:text-info",
  neutral: "[&_svg]:text-muted-foreground",
};

/** The sparkline follows the value, so a red number is never drawn beside a calm grey line. */
const STROKE: Record<HealthTone, string> = {
  ok: "var(--ok)",
  warn: "var(--warn)",
  error: "var(--error)",
  info: "var(--info)",
  neutral: "var(--muted-foreground)",
};

export type Spark = Array<{ v: number | null }>;

/** Enough points to show a shape, few enough that a 7-day window is not a solid smear. */
const SPARK_POINTS = 40;

/** Average a long series down to SPARK_POINTS, keeping gaps as gaps. */
export function thinSpark(values: Array<number | null>): Spark {
  if (values.length <= SPARK_POINTS) return values.map((v) => ({ v }));
  const per = Math.ceil(values.length / SPARK_POINTS);
  const out: Spark = [];
  for (let i = 0; i < values.length; i += per) {
    const nums = values.slice(i, i + per).filter((v): v is number => v != null);
    out.push({
      v: nums.length ? nums.reduce((a, b) => a + b, 0) / nums.length : null,
    });
  }
  return out;
}

/** `+1.2` / `−0.4` with a real minus sign. */
export const signed = (n: number, digits: number, unit = "") =>
  `${n >= 0 ? "+" : "−"}${Math.abs(n).toFixed(digits)}${unit}`;

function Sparkline({ data, tone }: { data: Spark; tone: HealthTone }) {
  if (data.filter((d) => d.v != null).length < 2) return null;
  return (
    <div className="h-9 w-28 shrink-0 lg:w-32" aria-hidden>
      <ResponsiveContainer width="100%" height="100%">
        <LineChart
          data={data}
          margin={{ top: 2, right: 2, bottom: 2, left: 2 }}
        >
          <YAxis hide domain={["dataMin", "dataMax"]} />
          <Line
            type="monotone"
            dataKey="v"
            stroke={STROKE[tone]}
            strokeOpacity={tone === "neutral" ? 1 : 0.8}
            strokeWidth={1.5}
            dot={false}
            connectNulls={false}
            isAnimationActive={false}
          />
        </LineChart>
      </ResponsiveContainer>
    </div>
  );
}

export interface HealthCellProps {
  icon: ReactNode;
  label: string;
  value: ReactNode;
  unit?: string;
  /** colours the value, its icon and its sparkline */
  tone?: HealthTone;
  spark?: Spark;
  chip?: string | null;
  /** defaults to the cell's tone */
  chipTone?: HealthTone;
  note?: ReactNode;
  /** the cell clicks through to where the number comes from */
  href?: string;
}

const CELL =
  "flex min-w-0 flex-col gap-3 p-4 shadow-[1px_0_0_0_var(--color-border),0_1px_0_0_var(--color-border)]";

function HealthCell({ href, ...cell }: HealthCellProps) {
  if (!href)
    return (
      <div className={CELL}>
        <CellBody {...cell} />
      </div>
    );
  return (
    <Link
      href={href}
      className={cn(
        CELL,
        "transition-colors hover:bg-muted/40 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-primary",
      )}
    >
      <CellBody {...cell} />
    </Link>
  );
}

function CellBody({
  icon,
  label,
  value,
  unit,
  tone = "neutral",
  spark,
  chip,
  chipTone,
  note,
}: Omit<HealthCellProps, "href">) {
  return (
    <>
      <div
        className={cn(
          "flex items-center gap-2 text-sm font-medium text-foreground [&_svg]:size-4",
          ICON[tone],
        )}
      >
        {icon}
        <span className="truncate">{label}</span>
      </div>
      <div className="flex items-end justify-between gap-3">
        <p className={cn("text-2xl font-semibold tabular-nums", VALUE[tone])}>
          {value}
          {unit && (
            <span className="ml-1 text-sm font-medium text-muted-foreground">
              {unit}
            </span>
          )}
        </p>
        {spark && <Sparkline data={spark} tone={tone} />}
      </div>
      <div className="flex min-w-0 items-center gap-2 text-xs">
        {chip && (
          <span
            className={cn(
              "shrink-0 rounded-md border px-1.5 py-0.5 font-medium tabular-nums",
              CHIP[chipTone ?? tone],
            )}
          >
            {chip}
          </span>
        )}
        {note != null && (
          <span className="truncate text-muted-foreground">{note}</span>
        )}
      </div>
    </>
  );
}

export function HealthStrip({
  title,
  meta,
  cells,
  sentence,
  action,
  className,
}: {
  title: ReactNode;
  /** muted text beside the title */
  meta?: ReactNode;
  cells: HealthCellProps[];
  sentence?: ReactNode;
  action?: ReactNode;
  className?: string;
}) {
  return (
    <div
      className={cn(
        "rounded-xl border border-border bg-muted/50 p-1 dark:bg-background",
        className,
      )}
    >
      <div className="surface-highlight overflow-hidden rounded-lg border border-border bg-card shadow-xs">
        <div className="flex flex-wrap items-baseline gap-x-2 px-4 pt-3.5">
          <h3 className="text-sm font-semibold text-foreground">{title}</h3>
          {meta && (
            <span className="text-xs text-muted-foreground">{meta}</span>
          )}
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4">
          {cells.map((c) => (
            <HealthCell key={c.label} {...c} />
          ))}
        </div>
      </div>
      {(sentence || action) && (
        <div className="flex flex-wrap items-center justify-between gap-2 px-3.5 py-2.5 text-xs">
          <p className="flex min-w-0 items-center gap-2 text-muted-foreground">
            <CircleHelp className="size-3.5 shrink-0" />
            <span className="truncate">{sentence}</span>
          </p>
          {action}
        </div>
      )}
    </div>
  );
}
