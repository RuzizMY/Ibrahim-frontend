/**
 * Y-axis ticks whose LABELS are distinct.
 *
 * Recharts picks ticks on the raw value (0, 0.25, 0.5, 0.75, 1) and a formatter
 * that rounds for display then prints 0, 0, 1, 1, 1 — a flat "1 instance" series
 * is the everyday case. Here the ticks are chosen in the DISPLAY unit (MB, ms,
 * cores, …) on a 1 · 2 · 2.5 · 5 × 10ⁿ step, and every label carries exactly as
 * many decimals as the step needs, so two ticks can never read the same.
 */

export type AxisUnit = "count" | "bytes" | "millicores" | "ms";

export interface YAxisScale {
  domain: [number, number];
  /** raw values, in the series' own unit */
  ticks: number[];
  format: (value: number) => string;
}

const BYTE_UNITS = ["B", "KB", "MB", "GB", "TB"];

/** The display unit for the largest magnitude on the axis: one unit for every tick. */
function displayUnit(unit: AxisUnit, magnitude: number): { divisor: number; suffix: string } {
  switch (unit) {
    case "bytes": {
      let i = 0;
      while (magnitude >= 1024 ** (i + 1) && i < BYTE_UNITS.length - 1) i += 1;
      return { divisor: 1024 ** i, suffix: ` ${BYTE_UNITS[i]}` };
    }
    case "millicores":
      return magnitude >= 1000 ? { divisor: 1000, suffix: " cores" } : { divisor: 1, suffix: "m" };
    case "ms":
      return magnitude >= 1000 ? { divisor: 1000, suffix: " s" } : { divisor: 1, suffix: " ms" };
    default:
      return { divisor: 1, suffix: "" };
  }
}

/** Smallest of 1 · 2 · 2.5 · 5 × 10ⁿ that is ≥ raw. */
export function niceStep(raw: number): number {
  if (!(raw > 0) || !Number.isFinite(raw)) return 1;
  const exp = Math.floor(Math.log10(raw));
  const base = 10 ** exp;
  const fraction = raw / base;
  const nice = fraction <= 1 ? 1 : fraction <= 2 ? 2 : fraction <= 2.5 ? 2.5 : fraction <= 5 ? 5 : 10;
  return nice * base;
}

/** Decimals needed to print every multiple of `step` exactly. */
export function decimalsFor(step: number): number {
  for (let d = 0; d <= 6; d += 1) {
    const scaled = step * 10 ** d;
    if (Math.abs(Math.round(scaled) - scaled) < 1e-9) return d;
  }
  return 6;
}

const clean = (n: number) => Number(n.toFixed(10));

export function yAxisScale(
  values: ReadonlyArray<number | null | undefined>,
  unit: AxisUnit,
  tickCount = 4,
): YAxisScale {
  const finite = values.filter((v): v is number => typeof v === "number" && Number.isFinite(v));
  // area charts read from a zero baseline
  const rawMax = Math.max(0, ...finite);
  const rawMin = Math.min(0, ...finite);
  const { divisor, suffix } = displayUnit(unit, Math.max(Math.abs(rawMax), Math.abs(rawMin)));

  const max = rawMax / divisor;
  const min = rawMin / divisor;
  const span = max - min;

  let step = span > 0 ? niceStep(span / tickCount) : 1;
  // a count is whole: half an instance is not a tick anybody can read
  if (unit === "count") step = Math.max(1, Math.round(step));

  const bottom = clean(Math.floor(min / step) * step);
  let top = clean(Math.ceil(max / step) * step);
  if (top <= bottom) top = clean(bottom + step);

  const ticks: number[] = [];
  for (let v = bottom; v <= top + step / 2; v = clean(v + step)) ticks.push(clean(v * divisor));

  const decimals = decimalsFor(step);
  const format = (value: number) => {
    const scaled = value / divisor;
    const text =
      unit === "count"
        ? Math.round(scaled).toLocaleString()
        : scaled.toLocaleString(undefined, { minimumFractionDigits: decimals, maximumFractionDigits: decimals });
    return `${text}${suffix}`;
  };

  return { domain: [bottom * divisor, top * divisor], ticks, format };
}
