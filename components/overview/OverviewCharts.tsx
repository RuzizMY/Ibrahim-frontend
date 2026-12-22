"use client";

// The workspace overview's Applications and Services lists, as charts. Each row keeps
// its name, link and state chip on the first line; the second line is the evidence:
//
//   Applications   deploys per day for 14 days (shipped / failed)  ·  p95 response time
//   Services       uptime per interval over the topbar window, in time order  ·  uptime %
//
// Reads only what each module already serves — the deploy feed the page has loaded,
// `useAppMetrics` and `useServiceSummary` per row, keyed like the detail pages so a
// click reuses the answer. Rows are capped (ROWS) because each one costs a request.

import Link from "next/link";
import { StatusDot, StatusPill, TrendLine, statusBgClass, statusTone, type Status } from "@/components/ops";
import { readUptimeBuckets, type UptimeBucket } from "@/components/observe/AvailabilityStrip";
import { useAppMetricsList } from "@/hooks/api/useApplications";
import { useServiceSummaries } from "@/hooks/api/useObserve";
import type { Application, MetricPoint } from "@/lib/api/endpoints/applications";
import type { Deployment } from "@/lib/api/endpoints/deployments";
import type { MonitoredService, ObserveRange } from "@/lib/api/endpoints/observe";
import { cn } from "@/lib/utils";

export const CHART_ROWS = 6;
const DAYS = 14;
const DAY_MS = 24 * 60 * 60 * 1000;
const RIBBON_POINTS = 48;

/** Two-line row: identity + chip, then the chart line. */
function ChartRow({
  href,
  status,
  name,
  meta,
  chip,
  children,
}: {
  href: string;
  status: Status;
  name: string;
  meta?: string | null;
  chip: string;
  children: React.ReactNode;
}) {
  return (
    <li>
      <Link
        href={href}
        className="block space-y-1.5 rounded-md px-2 py-2 outline-none transition-colors hover:bg-muted/40 focus-visible:ring-2 focus-visible:ring-ring"
      >
        <span className="flex items-center gap-3 text-sm">
          <StatusDot status={status} />
          <span className="min-w-0 truncate font-medium text-foreground">{name}</span>
          {meta && <span className="hidden min-w-0 truncate text-xs text-muted-foreground sm:inline">{meta}</span>}
          <StatusPill status={status} className="ml-auto w-[74px] shrink-0 justify-center">
            {chip}
          </StatusPill>
        </span>
        <span className="flex items-center gap-3 pl-5">{children}</span>
      </Link>
    </li>
  );
}

/** A figure beside a chart: value over a muted caption, right-aligned. */
function Figure({ value, caption, className }: { value: string; caption: string; className?: string }) {
  return (
    <span className={cn("flex w-[84px] shrink-0 flex-col items-end leading-tight", className)}>
      <span className="text-[13px] font-medium tabular-nums text-foreground">{value}</span>
      <span className="text-[11px] text-muted-foreground">{caption}</span>
    </span>
  );
}

// ── Applications ──────────────────────────────────────────────────────────

const SHIPPED = new Set(["healthy", "success", "succeeded"]);
const FAILED = new Set(["failed", "rolled_back", "unhealthy"]);

/** 14 small stacked bars, one per day: shipped (ok) under failed (error), in-flight (deploy). */
function DeployBars({ days }: { days: { ok: number; error: number; deploy: number }[] }) {
  const peak = Math.max(1, ...days.map((d) => d.ok + d.error + d.deploy));
  return (
    <span aria-hidden className="flex h-6 min-w-0 flex-1 items-end gap-[3px]">
      {days.map((d, i) => {
        const total = d.ok + d.error + d.deploy;
        if (total === 0) return <span key={i} className="h-px flex-1 rounded-full bg-border" />;
        return (
          <span
            key={i}
            className="flex flex-1 flex-col-reverse overflow-hidden rounded-[2px]"
            style={{ height: `${Math.max(18, (total / peak) * 100)}%` }}
          >
            {(["ok", "deploy", "error"] as const).map((k) =>
              d[k] > 0 ? <span key={k} className={statusBgClass(k)} style={{ flexGrow: d[k] }} /> : null,
            )}
          </span>
        );
      })}
    </span>
  );
}

const fmtMs = (v: number) => (v >= 1000 ? `${(v / 1000).toFixed(2)} s` : `${Math.round(v)} ms`);

export function AppChartRows({
  apps,
  deployments,
  capped,
  now,
  range,
}: {
  /** already ranked worst-first; only the first CHART_ROWS are drawn */
  apps: Application[];
  deployments: Deployment[];
  /** the deploy feed stops short of the 14-day window — say so rather than draw quiet days */
  capped: boolean;
  now: number;
  /** the topbar window the p95 is measured over */
  range: ObserveRange;
}) {
  const shown = apps.slice(0, CHART_ROWS);
  const metrics = useAppMetricsList(
    shown.map((a) => a.id),
    { range },
  );
  const startOfToday = new Date(now).setHours(0, 0, 0, 0);
  const windowStart = startOfToday - (DAYS - 1) * DAY_MS;

  return (
    <div className="@container space-y-2">
      <ul className="-mx-1">
        {shown.map((a, i) => {
          const st: Status = a.status === "never_deployed" ? "neutral" : a.status === "deploying" ? "deploy" : statusTone(a.status);
          const mine = a.serviceId ? deployments.filter((d) => d.serviceId === a.serviceId) : [];
          const days = Array.from({ length: DAYS }, () => ({ ok: 0, error: 0, deploy: 0 }));
          let shipped = 0;
          let failed = 0;
          for (const d of mine) {
            const t = new Date(d.createdAt).getTime();
            if (!(t >= windowStart)) continue;
            const day = days[Math.min(DAYS - 1, Math.floor((t - windowStart) / DAY_MS))]!;
            if (SHIPPED.has(d.status)) {
              day.ok += 1;
              shipped += 1;
            } else if (FAILED.has(d.status)) {
              day.error += 1;
              failed += 1;
            } else day.deploy += 1;
          }
          const m = metrics[i]?.data;
          const p95s = (m?.series.latency ?? []).map((p: MetricPoint) => p.p95 ?? p.value);
          let p95Now: number | null = null;
          for (let k = p95s.length - 1; k >= 0; k--) {
            if (p95s[k] != null) {
              p95Now = p95s[k]!;
              break;
            }
          }
          const latencyOff = m?.sources.latency === "none";
          const live = (a.liveEnvironments ?? []).map((e) => `${e.environment} ${e.version}`).join(", ");
          const deploys = shipped + failed;
          return (
            <ChartRow
              key={a.id}
              href={`/apps/${a.id}`}
              status={st}
              name={a.name}
              meta={live || null}
              chip={a.status === "never_deployed" ? "new" : a.status}
            >
              <DeployBars days={days} />
              <Figure
                value={deploys === 0 ? "—" : String(deploys)}
                caption={failed > 0 ? `${failed} failed` : deploys === 0 ? "no deploys" : "deploys"}
                className={failed > 0 ? "[&>span:last-child]:text-error" : undefined}
              />
              <span className="hidden w-20 shrink-0 @lg:block">
                <TrendLine values={p95s} className="h-6" />
              </span>
              <Figure
                className="hidden @lg:flex"
                value={p95Now == null ? "—" : fmtMs(p95Now)}
                caption={p95Now != null ? "p95" : metrics[i]?.isLoading ? "loading…" : latencyOff ? "not measured" : "no requests"}
              />
            </ChartRow>
          );
        })}
      </ul>
      <p className="flex flex-wrap items-center gap-x-4 gap-y-1 px-1 text-[11px] text-muted-foreground">
        <span className="inline-flex items-center gap-1.5">
          <span aria-hidden className={cn("h-2.5 w-[3px] rounded-full", statusBgClass("ok"))} />
          shipped
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span aria-hidden className={cn("h-2.5 w-[3px] rounded-full", statusBgClass("error"))} />
          failed or rolled back
        </span>
        <span>deploys per day, last {DAYS} days · p95 response time, last {range}</span>
        {capped && <span>only the newest deploys are loaded, so early days may read short</span>}
      </p>
    </div>
  );
}

// ── Services ──────────────────────────────────────────────────────────────

/**
 * Uptime per interval, in time order: a long window is folded into RIBBON_POINTS slots
 * and a slot is down if ANY interval in it was down — an outage must never average away.
 */
function UptimeRibbon({ buckets }: { buckets: UptimeBucket[] | undefined }) {
  if (!buckets || buckets.length === 0) {
    return (
      <span aria-hidden className="flex h-5 min-w-0 flex-1 items-stretch gap-[2px]">
        {Array.from({ length: 24 }, (_, i) => (
          <span key={i} className="flex-1 rounded-full bg-border" />
        ))}
      </span>
    );
  }
  const per = Math.max(1, Math.ceil(buckets.length / RIBBON_POINTS));
  const slots: boolean[] = [];
  for (let i = 0; i < buckets.length; i += per) slots.push(buckets.slice(i, i + per).every((b) => b.up));
  return (
    <span aria-hidden className="flex h-5 min-w-0 flex-1 items-stretch gap-[2px]">
      {slots.map((up, i) => (
        <span key={i} className={cn("flex-1 rounded-full", statusBgClass(up ? "ok" : "error"), up && "opacity-70")} />
      ))}
    </span>
  );
}

const num = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : null);

export function ServiceChartRows({ services, range }: { services: MonitoredService[]; range: ObserveRange }) {
  const shown = services.slice(0, CHART_ROWS);
  const summaries = useServiceSummaries(
    shown.map((s) => s.id),
    { range },
  );
  return (
    <div className="@container space-y-2">
      <ul className="-mx-1">
        {shown.map((s, i) => {
          const q = summaries[i];
          const summary = q?.data;
          const buckets = readUptimeBuckets(summary);
          const uptime = num(summary?.uptime);
          const down = (buckets ?? []).filter((b) => !b.up).length;
          const below = uptime != null && uptime < s.slo.uptimePct;
          return (
            <ChartRow key={s.id} href={`/observe/${s.id}`} status={statusTone(s.status)} name={s.name} meta={s.env} chip={s.status}>
              <UptimeRibbon buckets={buckets} />
              <Figure
                value={uptime == null ? "—" : `${uptime.toFixed(uptime >= 99.995 ? 0 : 2)}%`}
                caption={
                  uptime == null
                    ? q?.isLoading
                      ? "loading…"
                      : "not measured"
                    : down > 0
                      ? `${down} down`
                      : below
                        ? `below ${s.slo.uptimePct}%`
                        : "uptime"
                }
                className={down > 0 || below ? "[&>span:last-child]:text-error" : undefined}
              />
            </ChartRow>
          );
        })}
      </ul>
      <p className="flex flex-wrap items-center gap-x-4 gap-y-1 px-1 text-[11px] text-muted-foreground">
        <span className="inline-flex items-center gap-1.5">
          <span aria-hidden className={cn("h-2.5 w-[3px] rounded-full opacity-70", statusBgClass("ok"))} />
          up
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span aria-hidden className={cn("h-2.5 w-[3px] rounded-full", statusBgClass("error"))} />
          down
        </span>
        <span>uptime per interval, last {range}</span>
      </p>
    </div>
  );
}
