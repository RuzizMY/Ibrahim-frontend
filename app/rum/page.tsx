"use client";

// docs/ANALYTICS.md — Real users across the workspace: every application side by side, so
// "which app has the worst LCP" or "where are the errors" is one page instead of opening
// each app. Deliberately thin — the detail (sessions, pages, errors, replay, traffic) stays
// on each app's own Real users pages, which a row opens. One read: `GET /rum/apps`, which
// lists the apps this caller may see and aggregates ibrahim-rum* over exactly those ids.

import { useMemo, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { MonitorSmartphone } from "lucide-react";
import { EmptyState, FramePanel, KpiRow, KpiTile, PageHeader, StatusPill, type Status, ValueSkeleton } from "@/components/ops";
import { QueryState } from "@/components/api/QueryState";
import { PartialNotice, RumReadError, fmtCount, fmtPct, fmtVital, rumHref, vitalTone } from "@/components/rum/shared";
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

  return (
    <div className="@container w-full space-y-5 p-3 sm:p-4">
      <PageHeader
        title="Real users"
        description="What people experienced in their browsers, per application — measured by rum.js. Open an application for its sessions, pages, errors and replays. API and worker apps are not listed — they have no browser."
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
          <KpiRow className="md:grid-cols-4">
            <KpiTile
              label="Applications reporting"
              value={q.isLoading ? <ValueSkeleton /> : `${reporting.length} of ${items.length}`}
              hint={notInstalled > 0 ? `${notInstalled} not set up` : undefined}
            />
            <KpiTile label="Sessions" value={q.isLoading ? <ValueSkeleton /> : fmtCount(sessions)} hint={`last ${range}`} />
            <KpiTile
              label="Sessions with an error"
              status={errorTone(errorRate)}
              value={q.isLoading ? <ValueSkeleton /> : fmtPct(errorRate)}
              hint={sessions > 0 ? `${fmtCount(withError)} sessions` : undefined}
            />
            <KpiTile
              label="Slowest LCP (p75)"
              status={worstLcp ? vitalTone("LCP", vital(worstLcp, "LCP")) : undefined}
              value={q.isLoading ? <ValueSkeleton /> : worstLcp ? fmtVital("LCP", vital(worstLcp, "LCP")) : "—"}
              hint={worstLcp?.name}
            />
          </KpiRow>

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
