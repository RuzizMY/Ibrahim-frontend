"use client";

// docs/ANALYTICS.md — Real users across the workspace: every application side by side, so
// "which app has the worst LCP" or "where are the errors" is one page instead of opening
// each app. Deliberately thin — the detail (sessions, pages, errors, replay, traffic) stays
// on each app's own Real users pages, which a row opens. One read: `GET /rum/apps`, which
// lists the apps this caller may see and aggregates ibrahim-rum* over exactly those ids.

import { useMemo, useState, type ReactNode } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { AppWindow, Gauge, MonitorSmartphone, TriangleAlert, Users } from "lucide-react";
import {
  EmptyState,
  FramePanel,
  Legend,
  PageHeader,
  StatCard,
  StatDetail,
  StatusPill,
  TickStrip,
  ValueBars,
  type Status,
  ValueSkeleton,
} from "@/components/ops";
import { QueryState } from "@/components/api/QueryState";
import {
  PartialNotice,
  RumReadError,
  VITAL_THRESHOLDS,
  fmtCount,
  fmtPct,
  fmtVital,
  rumHref,
  vitalTone,
  vitalWord,
} from "@/components/rum/shared";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { useRumWorkspaceApps } from "@/hooks/api/useRum";
import type { RumAppSummary } from "@/lib/api/endpoints/rum";
import { relativeTime } from "@/lib/infra-format";
import { rumApplies } from "@/lib/rum-scope";
import { cn } from "@/lib/utils";

const RANGES = [
  { value: "1h", label: "Last hour" },
  { value: "24h", label: "Last 24 hours" },
  { value: "7d", label: "Last 7 days" },
  { value: "30d", label: "Last 30 days" },
];

const SORTS = [
  { value: "sessions", label: "Most sessions" },
  { value: "errors", label: "Highest error share" },
  { value: "LCP", label: "Slowest LCP" },
  { value: "INP", label: "Slowest INP" },
  { value: "CLS", label: "Worst CLS" },
] as const;
type SortKey = (typeof SORTS)[number]["value"];

const vital = (a: RumAppSummary, name: "LCP" | "INP" | "CLS") => a.vitals.find((v) => v.name === name)?.p75 ?? null;

/** descending, with "no answer" (null) always last */
const desc = (x: number | null, y: number | null) => (x == null ? (y == null ? 0 : 1) : y == null ? -1 : y - x);

function sortApps(items: RumAppSummary[], key: SortKey): RumAppSummary[] {
  const out = [...items];
  out.sort((a, b) => {
    const r =
      key === "sessions" ? b.sessions - a.sessions : key === "errors" ? desc(a.errorRate, b.errorRate) : desc(vital(a, key), vital(b, key));
    return r || a.name.localeCompare(b.name);
  });
  return out;
}

function errorTone(rate: number | null): Status {
  if (rate == null) return "neutral";
  return rate >= 0.05 ? "error" : rate >= 0.01 ? "warn" : "neutral";
}

const linked = (href: string, node: ReactNode) => (
  <Link href={href} className="flex min-w-0 rounded-xl outline-none focus-visible:ring-2 focus-visible:ring-ring [&>*]:flex-1">
    {node}
  </Link>
);

const VITALS = ["LCP", "INP", "CLS"] as const;

export default function RumWorkspacePage() {
  const [range, setRange] = useState("24h");
  const [sort, setSort] = useState<SortKey>("sessions");
  const q = useRumWorkspaceApps({ from: `now-${range}` });
  // RUM is browser data: an API or a worker can never report, so it is not listed as "not set up"
  const items = useMemo(() => (q.data?.items ?? []).filter((a) => rumApplies(a.kind) !== "no"), [q.data]);
  const sorted = useMemo(() => sortApps(items, sort), [items, sort]);

  const reporting = items.filter((a) => a.sessions > 0);
  const notInstalled = items.filter((a) => !a.installed).length;
  const sessions = reporting.reduce((n, a) => n + a.sessions, 0);
  const withError = reporting.reduce((n, a) => n + a.sessionsWithError, 0);
  // sessions are per-app distinct, so the sum is the workspace's session count
  const errorRate = sessions > 0 ? withError / sessions : null;
  const worstLcp = reporting
    .filter((a) => vital(a, "LCP") != null)
    .sort((a, b) => desc(vital(a, "LCP"), vital(b, "LCP")))[0];

  const loading = q.isLoading;
  const cards = "transition-colors hover:border-border-strong";
  const pageViews = reporting.reduce((n, a) => n + a.pageViews, 0);
  const errors = reporting.reduce((n, a) => n + a.errors, 0);
  const bySessions = [...reporting].sort((a, b) => b.sessions - a.sessions);
  const busiest = bySessions[0];
  // set up next: an app with no key, else an app with a key that sent nothing in range
  const silent = items.find((a) => !a.installed) ?? items.find((a) => a.installed && a.sessions === 0);
  const appState = (a: RumAppSummary): Status => (!a.installed ? "neutral" : a.sessions > 0 ? "ok" : "info");
  const appStates = items.map(appState);
  const countApps = (s: Status) => appStates.filter((x) => x === s).length;

  // error share per reporting app: under 1% is fine
  const shareTone = (rate: number | null): Status => (rate == null ? "neutral" : errorTone(rate) === "neutral" ? "ok" : errorTone(rate));
  const shareStates = reporting.map((a) => shareTone(a.errorRate));
  const worstErrors = reporting
    .filter((a) => a.errorRate != null && a.sessionsWithError > 0)
    .sort((a, b) => desc(a.errorRate, b.errorRate))[0];
  const overallTone = shareTone(errorRate);

  // Web Vitals: every app × LCP/INP/CLS against web-vitals' good / poor lines
  const vitalStates = reporting.flatMap((a) => VITALS.map((n) => vitalTone(n, vital(a, n)))).filter((t) => t !== "neutral");
  const lcpTone = worstLcp ? vitalTone("LCP", vital(worstLcp, "LCP")) : "neutral";

  return (
    <div className="@container w-full space-y-5 p-3 sm:p-4">
      <PageHeader
        title="Real users"
        description="What people experienced in their browsers, per application — measured by rum.js. Open an application for its sessions, pages, errors and replays. API and worker apps are not listed — they have no browser."
        empty={!loading && !q.error && reporting.length === 0}
        actions={
          <>
            <Select value={sort} onValueChange={(v) => setSort((v as SortKey | null) ?? "sessions")}>
              <SelectTrigger size="sm" className="h-8 min-w-40 text-xs" aria-label="Sort applications">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {SORTS.map((s) => (
                  <SelectItem key={s.value} value={s.value}>
                    {s.label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            <Select value={range} onValueChange={(v) => setRange(v ?? "24h")}>
              <SelectTrigger size="sm" className="h-8 min-w-36 text-xs" aria-label="Time range">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {RANGES.map((r) => (
                  <SelectItem key={r.value} value={r.value}>
                    {r.label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </>
        }
      />

      {q.isError ? (
        <RumReadError error={q.error} onRetry={() => q.refetch()} />
      ) : (
        <>
          <PartialNotice data={q.data} />
          <div className="grid gap-3 sm:grid-cols-2 @5xl:grid-cols-4">
            <StatCard
              icon={<AppWindow />}
              title="Applications reporting"
              subtitle="apps with a browser"
              value={loading ? <ValueSkeleton /> : String(reporting.length)}
              context={loading ? undefined : `of ${items.length}`}
              badge={
                loading || items.length === 0
                  ? null
                  : notInstalled > 0
                    ? { status: "neutral", label: `${notInstalled} not set up` }
                    : reporting.length === items.length
                      ? { status: "ok", label: "all reporting" }
                      : { status: "info", label: `${items.length - reporting.length} quiet` }
              }
              detail={
                silent ? (
                  <StatDetail label={silent.installed ? "Quiet" : "Set up next"} aside={silent.installed ? "no data in range" : "not set up"}>
                    <Link href={rumHref(silent.id, silent.installed ? "overview" : "install")} className="hover:underline">
                      {silent.name}
                    </Link>
                  </StatDetail>
                ) : undefined
              }
              chart={<TickStrip items={appStates} />}
              footer={
                <Legend
                  items={[
                    { status: "ok", label: "reporting", value: countApps("ok") },
                    { status: "info", label: "no data in range", value: countApps("info") },
                    { status: "neutral", label: "not set up", value: countApps("neutral") },
                  ]}
                />
              }
            />

            {(() => {
              const card = (
                <StatCard
                  className={busiest ? cards : undefined}
                  icon={<Users />}
                  title="Sessions"
                  subtitle={`last ${range}, by application`}
                  value={loading ? <ValueSkeleton /> : sessions > 0 ? fmtCount(sessions) : "—"}
                  context={loading ? undefined : sessions > 0 ? `across ${reporting.length} app${reporting.length === 1 ? "" : "s"}` : "not reported"}
                  detail={
                    busiest ? (
                      <StatDetail label="Busiest" aside={`${fmtCount(busiest.sessions)} sessions`}>
                        {busiest.name}
                      </StatDetail>
                    ) : undefined
                  }
                  chart={<ValueBars values={bySessions.map((a) => a.sessions)} />}
                  footer={
                    sessions > 0 ? (
                      <>
                        <span className="tabular-nums">{fmtCount(pageViews)} page views</span>
                        <span className="tabular-nums">{fmtCount(errors)} errors</span>
                      </>
                    ) : (
                      <span>No sessions in range</span>
                    )
                  }
                />
              );
              return busiest ? linked(rumHref(busiest.id, "sessions"), card) : card;
            })()}

            {(() => {
              const card = (
                <StatCard
                  className={worstErrors ? cards : undefined}
                  icon={<TriangleAlert />}
                  title="Sessions with an error"
                  subtitle="share of sessions, per application"
                  value={loading ? <ValueSkeleton /> : fmtPct(errorRate)}
                  context={loading ? undefined : sessions > 0 ? `${fmtCount(withError)} of ${fmtCount(sessions)}` : "not reported"}
                  badge={
                    errorRate == null
                      ? null
                      : { status: overallTone, label: overallTone === "error" ? "high" : overallTone === "warn" ? "elevated" : "low" }
                  }
                  detail={
                    worstErrors ? (
                      <StatDetail label="Worst" aside={fmtPct(worstErrors.errorRate)}>
                        {worstErrors.name}
                      </StatDetail>
                    ) : undefined
                  }
                  chart={<TickStrip items={shareStates} />}
                  footer={
                    reporting.length ? (
                      <Legend
                        items={[
                          { status: "ok", label: "under 1%", value: shareStates.filter((x) => x === "ok").length },
                          { status: "warn", label: "1–5%", value: shareStates.filter((x) => x === "warn").length },
                          { status: "error", label: "over 5%", value: shareStates.filter((x) => x === "error").length },
                        ]}
                      />
                    ) : (
                      <span>No sessions in range</span>
                    )
                  }
                />
              );
              return worstErrors ? linked(rumHref(worstErrors.id, "errors"), card) : card;
            })()}

            {(() => {
              const card = (
                <StatCard
                  className={worstLcp ? cards : undefined}
                  icon={<Gauge />}
                  title="Slowest LCP (p75)"
                  subtitle="LCP · INP · CLS across apps"
                  value={loading ? <ValueSkeleton /> : worstLcp ? fmtVital("LCP", vital(worstLcp, "LCP")) : "—"}
                  context={
                    loading
                      ? undefined
                      : worstLcp
                        ? `good ≤ ${fmtVital("LCP", VITAL_THRESHOLDS.LCP![0])}`
                        : "not reported"
                  }
                  badge={worstLcp ? { status: lcpTone, label: vitalWord(lcpTone) } : null}
                  detail={
                    worstLcp ? (
                      <StatDetail label="Worst" aside={`poor > ${fmtVital("LCP", VITAL_THRESHOLDS.LCP![1])}`}>
                        {worstLcp.name}
                      </StatDetail>
                    ) : undefined
                  }
                  chart={<TickStrip items={vitalStates} />}
                  footer={
                    vitalStates.length ? (
                      <Legend
                        items={[
                          { status: "ok", label: "good", value: vitalStates.filter((x) => x === "ok").length },
                          { status: "warn", label: "needs work", value: vitalStates.filter((x) => x === "warn").length },
                          { status: "error", label: "poor", value: vitalStates.filter((x) => x === "error").length },
                        ]}
                      />
                    ) : (
                      <span>No Web Vitals in range</span>
                    )
                  }
                />
              );
              return worstLcp ? linked(rumHref(worstLcp.id, "pages"), card) : card;
            })()}
          </div>

          <FramePanel>
            <QueryState isLoading={q.isLoading} isError={false}>
              {items.length === 0 ? (
                <div className="p-4">
                  <EmptyState
                    icon={<MonitorSmartphone />}
                    title="No applications"
                    description="Real-user monitoring is set up per application. Create one, then add rum.js to its pages."
                  />
                </div>
              ) : (
                <div className="overflow-auto">
                  <table className="w-full min-w-[860px] table-fixed border-separate border-spacing-0 text-sm">
                    <colgroup>
                      <col />
                      <col className="w-[100px]" />
                      <col className="w-[100px]" />
                      <col className="w-[150px]" />
                      <col className="w-[90px]" />
                      <col className="w-[90px]" />
                      <col className="w-[80px]" />
                      <col className="w-[110px]" />
                    </colgroup>
                    <thead className="sticky top-0 z-10 bg-card">
                      <tr className="text-left text-xs font-medium text-muted-foreground [&>th]:h-8 [&>th]:border-b [&>th]:border-border [&>th]:px-2 [&>th]:font-medium [&>th:first-child]:pl-4 [&>th:last-child]:pr-4">
                        <th>Application</th>
                        <th className="text-right">Sessions</th>
                        <th className="text-right">Page views</th>
                        <th>With an error</th>
                        <th className="text-right">LCP p75</th>
                        <th className="text-right">INP p75</th>
                        <th className="text-right">CLS p75</th>
                        <th className="text-right">Last seen</th>
                      </tr>
                    </thead>
                    <tbody>
                      {sorted.map((a) => (
                        <AppRow key={a.id} app={a} />
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </QueryState>
          </FramePanel>
          {q.data?.truncated && (
            <p className="text-xs text-muted-foreground">Showing the first 500 applications by name.</p>
          )}
        </>
      )}
    </div>
  );
}

function AppRow({ app }: { app: RumAppSummary }) {
  const router = useRouter();
  const href = app.installed ? rumHref(app.id, "overview") : rumHref(app.id, "install");
  const noData = app.sessions === 0;
  return (
    <tr
      onClick={() => router.push(href)}
      className="cursor-pointer tabular-nums transition-colors hover:bg-muted/40 [&>td]:border-b [&>td]:border-border [&>td]:px-2 [&>td]:py-1.5 [&>td]:align-middle [&>td:first-child]:pl-4 [&>td:last-child]:pr-4 [&:last-child>td]:border-b-0"
    >
      <td className="truncate">
        <Link href={href} onClick={(e) => e.stopPropagation()} className="font-medium hover:underline">
          {app.name}
        </Link>
        {!app.installed ? (
          <StatusPill status="neutral" className="ml-2">
            not set up
          </StatusPill>
        ) : noData ? (
          <span className="ml-2 text-xs text-muted-foreground">no data in range</span>
        ) : null}
      </td>
      <td className="text-right">{noData ? "—" : fmtCount(app.sessions)}</td>
      <td className="text-right">{noData ? "—" : fmtCount(app.pageViews)}</td>
      <td>
        {app.errorRate == null ? (
          <span className="text-muted-foreground">—</span>
        ) : (
          <span className={cn(errorTone(app.errorRate) === "error" && "text-error", errorTone(app.errorRate) === "warn" && "text-warn")}>
            {fmtPct(app.errorRate)}
            <span className="ml-1.5 text-xs text-muted-foreground">{fmtCount(app.sessionsWithError)}</span>
          </span>
        )}
      </td>
      {(["LCP", "INP", "CLS"] as const).map((name) => {
        const v = vital(app, name);
        const tone = vitalTone(name, v);
        return (
          <td
            key={name}
            className={cn("text-right", tone === "error" && "text-error", tone === "warn" && "text-warn", v == null && "text-muted-foreground")}
          >
            {fmtVital(name, v)}
          </td>
        );
      })}
      <td className="text-right text-xs text-muted-foreground">{app.lastSeen ? relativeTime(app.lastSeen) : "—"}</td>
    </tr>
  );
}
