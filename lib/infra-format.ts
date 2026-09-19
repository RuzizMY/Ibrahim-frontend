// Formatting shared by the infrastructure list and the node detail page. Lives
// here rather than in either file so the two can never disagree about what
// "online" is coloured or how a metric point is shaped.

import type { Status } from "@/components/ops/status";

export interface ChartPoint {
  /** epoch ms — kept so a chart can space points by time, not by array index */
  ts: number;
  /** short axis label (HH:MM, or the date once the range spans days) */
  t: string;
  value: number;
}

export function relativeTime(iso: string | null | undefined): string {
  if (!iso) return "never";
  const then = new Date(iso).getTime();
  if (Number.isNaN(then)) return "unknown";
  const diff = Date.now() - then;
  const sec = Math.round(diff / 1000);
  if (sec < 0) return "in the future";
  if (sec < 60) return `${sec}s ago`;
  const min = Math.round(sec / 60);
  if (min < 60) return `${min}m ago`;
  const hr = Math.round(min / 60);
  if (hr < 24) return `${hr}h ago`;
  const day = Math.round(hr / 24);
  return `${day}d ago`;
}

/** A node's reported status → frame status tone. Upgrading is a deploy in flight. */
export function nodeStatus(status: string): Status {
  const s = status.toLowerCase();
  if (s === "online" || s === "ready" || s === "healthy") return "ok";
  if (s === "upgrading") return "deploy";
  if (s.includes("offline") || s.includes("error") || s.includes("fail")) return "error";
  return "warn";
}

export function statusColor(status: string): string {
  const s = status.toLowerCase();
  if (s.includes("error") || s.includes("fail") || s.includes("offline")) {
    return "border-destructive text-destructive";
  }
  if (s === "online" || s === "ready" || s === "healthy") {
    return "border-ok text-ok";
  }
  return "border-warn text-warn";
}

/** Epoch seconds, epoch ms or an ISO string → epoch ms. NaN when unparseable. */
function toMs(t: unknown): number {
  if (t == null || t === "") return Number.NaN;
  if (typeof t === "number") return t < 1e12 ? t * 1000 : t;
  const raw = String(t);
  if (/^\d+$/.test(raw)) {
    const n = Number(raw);
    return n < 1e12 ? n * 1000 : n;
  }
  return new Date(raw).getTime();
}

export function formatClock(ms: number): string {
  if (Number.isNaN(ms)) return "";
  return new Date(ms).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
}

export function formatStamp(ms: number): string {
  if (Number.isNaN(ms)) return "";
  return new Date(ms).toLocaleString([], {
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  });
}

/**
 * The metrics endpoint returns `{time,value}` today and has returned `[t,v]`
 * tuples and `{t,value}` before; all three are accepted so a series never
 * silently renders with a blank time axis.
 */
export function normalizePoints(points: unknown[]): ChartPoint[] {
  const out: ChartPoint[] = [];
  for (const raw of points) {
    let t: unknown = "";
    let value: unknown = 0;
    if (Array.isArray(raw)) {
      [t, value] = raw as [unknown, unknown];
    } else if (raw && typeof raw === "object") {
      const p = raw as Record<string, unknown>;
      t = p.time ?? p.timestamp ?? p.t ?? p.ts ?? p["@timestamp"] ?? "";
      value = p.value ?? p.v ?? 0;
    } else {
      continue;
    }
    const ms = toMs(t);
    const n = typeof value === "number" ? value : Number(value);
    out.push({
      ts: Number.isNaN(ms) ? 0 : ms,
      t: formatClock(ms),
      value: Number.isFinite(n) ? n : 0,
    });
  }
  return out;
}
