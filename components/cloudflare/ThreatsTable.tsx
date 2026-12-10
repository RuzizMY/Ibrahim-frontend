"use client";

// Firewall events for one zone (CLOUDFLARE.md C3).
//
// Read-only, deliberately. Browsing what the edge blocked must never be one click
// away from changing a rule — a bad WAF rule takes the site down, so writes are
// C4's own surface with its own confirmation.
//
// Facets first, events on request: the grouped read is cheap and answers "what is
// being blocked", while the per-request read is the expensive one and only answers
// "why was *this* visitor blocked". Clicking a facet filters both.

import { useState, type ReactNode } from "react";
import { Button } from "@/components/ui/button";
import { EmptyState, FilterChips, Frame, Panel, Pill } from "@/components/ops";
import { QueryState } from "@/components/api/QueryState";
import { useCloudflareThreats } from "@/hooks/api/useCloudflare";
import type { CfAnalyticsRange, CfThreatFacet, ThreatsQuery } from "@/lib/api/endpoints/cloudflare";
import { ANALYTICS_RANGES } from "@/lib/api/endpoints/cloudflare";
import { cn } from "@/lib/utils";
import { AlertTriangle, ShieldCheck, X } from "lucide-react";
import { INLINE_CHIPS, Notice, formatCount } from "./shared";

/** Facet → the filter key it sets. `source` is informational only — Cloudflare's
 *  firewall filter has no product dimension, so those rows are not clickable. */
const FACET_META: { id: CfThreatFacet; label: string; filter: keyof ThreatFilters | null }[] = [
  { id: "action", label: "Action", filter: "action" },
  { id: "rule", label: "Rule", filter: "ruleId" },
  { id: "country", label: "Country", filter: "country" },
  { id: "host", label: "Host", filter: "host" },
  { id: "source", label: "Product", filter: null },
];

interface ThreatFilters {
  action?: string;
  ruleId?: string;
  country?: string;
  host?: string;
}

/** Cloudflare's actions, worst to mildest — a block and a log are not the same event. */
const ACTION_TONE: Record<string, string> = {
  block: "text-error",
  drop: "text-error",
  challenge: "text-warn",
  "managed challenge": "text-warn",
  managed_challenge: "text-warn",
  jschallenge: "text-warn",
  js_challenge: "text-warn",
  skip: "text-muted-foreground",
  allow: "text-ok",
  log: "text-muted-foreground",
};

function actionTone(action: string): string {
  return ACTION_TONE[action.toLowerCase()] ?? "text-foreground";
}

/**
 * `host` pins every read to one hostname inside the zone — the same narrowing
 * `AnalyticsCharts` takes, so a surface that is about one domain (an app, a
 * monitored service) shows that domain's events instead of the whole zone's. It
 * is a floor, not a default: the Host facet cannot widen past it.
 */
export function ThreatsTable({
  accountId,
  zoneId,
  host,
  crumbs,
}: {
  accountId: string;
  zoneId: string;
  host?: string;
  /** Frame breadcrumb; defaults to `cloudflare / threats`. */
  crumbs?: ReactNode[];
}) {
  const [range, setRange] = useState<CfAnalyticsRange>("24h");
  const [filters, setFilters] = useState<ThreatFilters>({});
  const [showEvents, setShowEvents] = useState(false);

  const args: ThreatsQuery = {
    range,
    mode: showEvents ? "raw" : "grouped",
    limit: 100,
    ...filters,
    ...(host ? { host } : {}),
  };
  const query = useCloudflareThreats(accountId, zoneId, args);
  const data = query.data;

  const activeFilters = Object.entries(filters).filter(([, v]) => !!v) as [keyof ThreatFilters, string][];
  // With a pinned host the Host facet is one row of itself — the read is already
  // narrowed, so the card teaches nothing and its filter cannot widen anything.
  const facetMeta = host ? FACET_META.filter((f) => f.id !== "host") : FACET_META;

  const toggleFilter = (key: keyof ThreatFilters, value: string) => {
    setFilters((prev) => ({ ...prev, [key]: prev[key] === value ? undefined : value }));
  };

  return (
    <Frame
      crumbs={crumbs ?? ["cloudflare", host ?? "zone", "Threats"]}
      right={
        <Button size="xs" variant={showEvents ? "secondary" : "outline"} onClick={() => setShowEvents((v) => !v)}>
          {showEvents ? "Hide individual events" : "Show individual events"}
        </Button>
      }
    >
      <FilterChips
        options={ANALYTICS_RANGES.map((r) => ({ value: r, label: r }))}
        value={range}
        onChange={setRange}
        className={INLINE_CHIPS}
      />

      {activeFilters.length > 0 && (
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-[11px] text-fg-subtle">Filtered by</span>
          {activeFilters.map(([key, value]) => (
            <button key={key} type="button" onClick={() => setFilters((p) => ({ ...p, [key]: undefined }))}>
              <Pill className="gap-1 text-[11px] hover:border-border-strong">
                <span className="text-fg-subtle">{key}</span>
                <span className="text-foreground">{value}</span>
                <X className="h-3 w-3" />
              </Pill>
            </button>
          ))}
          <Button size="xs" variant="ghost" onClick={() => setFilters({})}>
            Clear
          </Button>
        </div>
      )}

      <QueryState
        isLoading={query.isLoading}
        isError={query.isError}
        error={query.error}
        onRetry={() => query.refetch()}
      >
        {data && (
          <div className="space-y-3">
            {data.clamped && (
              <Notice tone="warn" icon={<AlertTriangle />}>
                {data.clamped.plan} keeps {data.clamped.retentionDays} days of firewall events, so{" "}
                {data.clamped.requested} is not available — showing {data.clamped.granted}.
              </Notice>
            )}

            <div className="flex flex-wrap items-baseline gap-2">
              <span className="text-2xl font-semibold tracking-tight tabular-nums text-foreground">
                {formatCount(data.total)}
              </span>
              <span className="text-[13px] text-muted-foreground">
                firewall events in the last {data.range}
                {host ? ` on ${host}` : ""}
                {activeFilters.length > 0 ? " matching this filter" : ""}
              </span>
            </div>

            {data.total === 0 ? (
              <EmptyState
                icon={<ShieldCheck />}
                title="Nothing was challenged or blocked"
                description={
                  <>
                    Either {host ?? "this zone"} saw no hostile traffic in the window, or no firewall
                    rule matched. Rules are edited on the zone&apos;s Firewall tab.
                  </>
                }
              />
            ) : (
              <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
                {facetMeta.map((facet) => (
                  <Panel
                    key={facet.id}
                    title={facet.label}
                    meta={facet.filter === null ? "which Cloudflare product acted" : undefined}
                  >
                    <div className="space-y-0.5">
                      {(data.facets[facet.id] ?? []).length === 0 && (
                        <p className="py-3 text-xs text-fg-subtle">No data</p>
                      )}
                      {(data.facets[facet.id] ?? []).map((row) => {
                        const filterKey = facet.filter;
                        const isActive = filterKey ? filters[filterKey] === row.key : false;
                        const content = (
                          <>
                            <div
                              className="absolute inset-y-0 left-0 rounded-sm bg-elev-3"
                              style={{ width: `${row.share * 100}%` }}
                            />
                            <span
                              className={cn(
                                "relative flex-1 truncate px-2 py-1 text-xs",
                                facet.id === "action" ? actionTone(row.key) : "text-muted-foreground",
                                isActive && facet.id !== "action" && "text-foreground",
                              )}
                            >
                              {row.label}
                            </span>
                            <span className="relative shrink-0 px-2 tabular-nums text-xs text-foreground">
                              {formatCount(row.count)}
                            </span>
                          </>
                        );
                        return filterKey ? (
                          <button
                            key={row.key}
                            type="button"
                            onClick={() => toggleFilter(filterKey, row.key)}
                            className={cn(
                              "relative flex w-full items-center rounded-sm text-left transition-colors duration-200 hover:bg-elev-3/60",
                              isActive && "ring-1 ring-inset ring-primary/60",
                            )}
                          >
                            {content}
                          </button>
                        ) : (
                          <div key={row.key} className="relative flex w-full items-center rounded-sm">
                            {content}
                          </div>
                        );
                      })}
                    </div>
                  </Panel>
                ))}
              </div>
            )}

            {showEvents && (
              <Panel
                title="Events"
                meta="newest first · the Ray ID is the handle Cloudflare support asks for"
              >
                <div className="-mx-3.5 -mb-3.5 overflow-x-auto border-t border-border">
                  <table className="w-full text-xs">
                    <thead>
                      <tr className="border-b border-border text-left text-[11px] text-fg-subtle">
                        <th className="px-3 py-2 font-normal sm:px-4">when</th>
                        <th className="px-3 py-2 font-normal sm:px-4">action</th>
                        <th className="px-3 py-2 font-normal sm:px-4">client</th>
                        <th className="px-3 py-2 font-normal sm:px-4">request</th>
                        <th className="px-3 py-2 font-normal sm:px-4">rule</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-border">
                      {(data.events ?? []).map((e, i) => (
                        <tr key={`${e.rayId ?? "ray"}-${i}`} className="align-top hover:bg-elev-3">
                          <td className="whitespace-nowrap px-3 py-2 tabular-nums text-fg-subtle sm:px-4">
                            {e.ts ? new Date(e.ts).toLocaleTimeString() : "—"}
                          </td>
                          <td className={cn("whitespace-nowrap px-3 py-2 sm:px-4", actionTone(e.action))}>
                            {e.action.replace(/_/g, " ")}
                          </td>
                          <td className="px-3 py-2 sm:px-4">
                            <span className="tabular-nums text-foreground">{e.clientIp || "—"}</span>
                            {e.country && <span className="ml-1.5 text-fg-subtle">{e.country}</span>}
                            {e.userAgent && (
                              <p className="max-w-[22rem] truncate text-[11px] text-fg-subtle">{e.userAgent}</p>
                            )}
                          </td>
                          <td className="px-3 py-2 sm:px-4">
                            <span className="text-fg-subtle">{e.method ?? ""}</span>{" "}
                            <span className="break-all text-foreground">
                              {e.host ?? ""}
                              {e.path ?? ""}
                            </span>
                          </td>
                          <td className="px-3 py-2 sm:px-4">
                            <span className="tabular-nums text-muted-foreground">{e.ruleId ?? "—"}</span>
                            <p className="text-[11px] text-fg-subtle">{e.source}</p>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                  {(data.events ?? []).length === 0 && (
                    <p className="px-4 py-6 text-center text-xs text-fg-subtle">No events matched.</p>
                  )}
                  {data.truncated && (
                    <p className="border-t border-border px-3 py-2 tabular-nums text-[11px] text-fg-subtle sm:px-4">
                      Showing the newest {(data.events ?? []).length} events — narrow the range or add a
                      filter to see further back.
                    </p>
                  )}
                </div>
              </Panel>
            )}
          </div>
        )}
      </QueryState>
    </Frame>
  );
}
