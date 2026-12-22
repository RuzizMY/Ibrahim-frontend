"use client";

// docs/ANALYTICS.md R2 — pieces every Real users view shares: the page header with its
// environment / version filters, the "no data yet" and "store unavailable" states, and
// the formatting + colouring of Web Vitals.

import Link from "next/link";
import type { ReactNode } from "react";
import { MonitorSmartphone, Plug } from "lucide-react";
import { EmptyState, Notice, PageHeader, type Status } from "@/components/ops";
import { AppTabs } from "@/components/apps/AppTabs";
import { RumTabs } from "@/components/rum/RumTabs";
import { Button } from "@/components/ui/button";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { useApplication } from "@/hooks/api/useApplications";
import { useRumOverview } from "@/hooks/api/useRum";
import { isApiError } from "@/lib/api/errors";
import { useRumFilter, useRumFilterStore, useRumScope } from "@/lib/rum-scope";

export const rumHref = (appId: string, path = "") =>
  `/apps/${encodeURIComponent(appId)}/rum${path ? `/${path}` : ""}`;

const ALL = "__all";

/** The environment / version pickers, filled from what the data actually contains. */
function RumFilters({ appId }: { appId: string }) {
  const scope = useRumScope(appId);
  const filter = useRumFilter(appId);
  const set = useRumFilterStore((s) => s.set);
  // the env list must not be narrowed by the env filter itself
  const all = useRumOverview(appId, { from: scope.from }).data;
  const envs = all?.environments ?? [];
  const versions = (all?.versions ?? []).map((v) => v.version).reverse();
  const withCurrent = (list: string[], cur?: string) => (cur && !list.includes(cur) ? [cur, ...list] : list);

  return (
    <div className="flex flex-wrap items-center gap-2">
      <Select value={filter.env ?? ALL} onValueChange={(v) => set(appId, { env: !v || v === ALL ? undefined : v })}>
        <SelectTrigger size="sm" className="h-8 min-w-36 text-xs" aria-label="Environment reported by rum.js">
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          <SelectItem value={ALL}>All environments</SelectItem>
          {withCurrent(envs, filter.env).map((e) => (
            <SelectItem key={e} value={e}>
              {e}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
      <Select
        value={filter.version ?? ALL}
        onValueChange={(v) => set(appId, { version: !v || v === ALL ? undefined : v })}
      >
        <SelectTrigger size="sm" className="h-8 min-w-36 text-xs" aria-label="Version reported by rum.js">
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          <SelectItem value={ALL}>All versions</SelectItem>
          {withCurrent(versions, filter.version).map((v) => (
            <SelectItem key={v} value={v}>
              {v}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    </div>
  );
}

export function RumPage({
  appId,
  title,
  description,
  filters = true,
  tabs = true,
  empty,
  detail,
  children,
}: {
  appId: string;
  title: string;
  /** explains the page; drawn in full only while `empty`, otherwise behind an ⓘ */
  description?: ReactNode;
  /** the page's data has loaded and is empty */
  empty?: boolean;
  /** data about this page's subject (an id, a status) — always visible under the title */
  detail?: ReactNode;
  filters?: boolean;
  /** the Real users tab row — off for setup (`rum/install`), which is a setting */
  tabs?: boolean;
  children: ReactNode;
}) {
  const app = useApplication(appId).data;
  return (
    <div className="@container w-full space-y-5 p-3 pt-2 sm:p-4 sm:pt-2">
      <AppTabs appId={appId} />
      {tabs && <RumTabs appId={appId} />}
      <PageHeader
        title={title}
        description={description}
        empty={empty}
        actions={filters ? <RumFilters appId={appId} /> : undefined}
      >
        {detail && <div className="text-[13px] text-muted-foreground">{detail}</div>}
      </PageHeader>
      {children}
    </div>
  );
}

/**
 * What a failed read means. The store being absent (a ClickHouse-only deployment) and a
 * range the server refuses are answers, not crashes, so they get words of their own.
 */
export function RumReadError({ error, onRetry }: { error: unknown; onRetry?: () => void }) {
  const code = isApiError(error) ? error.code : null;
  const message =
    code === "rum_store_unavailable"
      ? "Real-user monitoring needs the platform Elasticsearch, and this deployment does not run one."
      : code === "time_range_too_wide"
        ? "That range is wider than real-user data can be read over — pick a shorter one in the bar above."
        : code === "query_concurrency"
          ? "Too many telemetry reads are running in this workspace — this one will retry."
          : isApiError(error)
            ? error.message
            : "The read failed.";
  return (
    <Notice tone={code === "query_concurrency" ? "warn" : "error"}>
      <span className="flex flex-wrap items-center gap-3">
        {message}
        {onRetry && (
          <Button size="sm" variant="outline" className="h-7" onClick={onRetry}>
            Retry
          </Button>
        )}
      </span>
    </Notice>
  );
}

export function PartialNotice({ data }: { data?: { timedOut?: boolean; partial?: boolean } }) {
  if (!data?.partial && !data?.timedOut) return null;
  return (
    <Notice tone="warn">
      {data.timedOut
        ? "The read timed out before every shard answered — these numbers are lower than the real ones."
        : "Some shards did not answer — these numbers may be incomplete."}
    </Notice>
  );
}

export function RumEmpty({ appId, what = "real-user data" }: { appId: string; what?: string }) {
  return (
    <EmptyState
      icon={<MonitorSmartphone />}
      title={`No ${what} in this range`}
      description="Either rum.js is not on the application's pages yet, or nobody visited in this window. Widen the range, or install the snippet."
      action={
        <Button variant="outline" size="sm" render={<Link href={rumHref(appId, "install")} />}>
          <Plug /> Install
        </Button>
      }
    />
  );
}

// ---- formatting -----------------------------------------------------------------------------

export function fmtMs(ms: number | null | undefined): string {
  if (ms == null || !Number.isFinite(ms)) return "—";
  if (ms < 1000) return `${Math.round(ms)} ms`;
  if (ms < 60_000) return `${(ms / 1000).toFixed(ms < 10_000 ? 2 : 1)} s`;
  const m = Math.floor(ms / 60_000);
  const s = Math.round((ms % 60_000) / 1000);
  if (m < 60) return s ? `${m}m ${s}s` : `${m}m`;
  return `${Math.floor(m / 60)}h ${m % 60}m`;
}

export const fmtCount = (n: number | null | undefined) => (n == null ? "—" : n.toLocaleString());

export const fmtPct = (r: number | null | undefined) =>
  r == null ? "—" : `${(r * 100).toFixed(r > 0 && r < 0.1 ? 1 : 0)}%`;

/** web-vitals' own good / poor lines — the same ones rum.js rates with. */
export const VITAL_THRESHOLDS: Record<string, [number, number]> = {
  LCP: [2500, 4000],
  INP: [200, 500],
  CLS: [0.1, 0.25],
  FCP: [1800, 3000],
  TTFB: [800, 1800],
};

export const VITAL_LABELS: Record<string, string> = {
  LCP: "Largest contentful paint",
  INP: "Interaction to next paint",
  CLS: "Cumulative layout shift",
  FCP: "First contentful paint",
  TTFB: "Time to first byte",
};

export function fmtVital(name: string, value: number | null | undefined): string {
  if (value == null) return "—";
  return name === "CLS" ? value.toFixed(value < 0.01 ? 3 : 2) : fmtMs(value);
}

export function vitalTone(name: string, value: number | null | undefined): Status {
  const t = VITAL_THRESHOLDS[name];
  if (value == null || !t) return "neutral";
  return value <= t[0] ? "ok" : value <= t[1] ? "warn" : "error";
}

export const vitalWord = (tone: Status) =>
  tone === "ok" ? "good" : tone === "warn" ? "needs work" : tone === "error" ? "poor" : "no data";

/** absolute time, short */
export function fmtTime(iso: string | null | undefined, withDate = true): string {
  if (!iso) return "—";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "—";
  return d.toLocaleString(undefined, {
    ...(withDate ? { month: "short", day: "numeric" } : {}),
    hour: "2-digit",
    minute: "2-digit",
    second: withDate ? undefined : "2-digit",
  });
}
