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

import { useState } from "react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { QueryState } from "@/components/api/QueryState";
import { useCloudflareThreats } from "@/hooks/api/useCloudflare";
import type { CfAnalyticsRange, CfThreatFacet, ThreatsQuery } from "@/lib/api/endpoints/cloudflare";
import { ANALYTICS_RANGES } from "@/lib/api/endpoints/cloudflare";
import { cn } from "@/lib/utils";
import { AlertTriangle, ShieldCheck, X } from "lucide-react";
import { CF_ACCENT, formatCount } from "./shared";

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
  block: "text-destructive",
  drop: "text-destructive",
  challenge: "text-amber-500",
  "managed challenge": "text-amber-500",
  managed_challenge: "text-amber-500",
  jschallenge: "text-amber-500",
  js_challenge: "text-amber-500",
  skip: "text-muted-foreground",
  allow: "text-emerald-500",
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
}: {
  accountId: string;
  zoneId: string;
  host?: string;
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
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex gap-0.5 rounded-md bg-muted p-0.5">
          {ANALYTICS_RANGES.map((r) => (
            <button
              key={r}
              onClick={() => setRange(r)}
              className={cn(
                "rounded px-2.5 py-1 text-xs transition-all",
                range === r ? "bg-background text-foreground shadow-sm" : "text-muted-foreground",
              )}
            >
              {r}
            </button>
          ))}
        </div>
        <Button size="sm" variant={showEvents ? "secondary" : "outline"} onClick={() => setShowEvents((v) => !v)}>
          {showEvents ? "Hide individual events" : "Show individual events"}
        </Button>
      </div>

      {activeFilters.length > 0 && (
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-xs text-muted-foreground">Filtered by</span>
          {activeFilters.map(([key, value]) => (
            <button key={key} onClick={() => setFilters((p) => ({ ...p, [key]: undefined }))}>
              <Badge variant="outline" className="gap-1 border-border/60">
                <span className="text-muted-foreground">{key}</span>
                <span className="font-mono">{value}</span>
                <X className="h-3 w-3" />
              </Badge>
            </button>
          ))}
          <Button size="sm" variant="ghost" onClick={() => setFilters({})}>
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
          <div className="space-y-6">
            {data.clamped && (
              <div className="flex items-start gap-2 rounded-lg border border-amber-500/30 bg-amber-500/8 px-3 py-2 text-xs text-amber-500">
                <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                <span>
                  {data.clamped.plan} keeps {data.clamped.retentionDays} days of firewall events, so{" "}
                  {data.clamped.requested} is not available — showing {data.clamped.granted}.
                </span>
              </div>
            )}

            <Card>
              <CardContent className="flex flex-wrap items-baseline gap-3 p-4">
                <span className="text-2xl font-bold tracking-tight">{formatCount(data.total)}</span>
                <span className="text-sm text-muted-foreground">
                  firewall events in the last {data.range}
                  {host ? ` on ${host}` : ""}
                  {activeFilters.length > 0 ? " matching this filter" : ""}
                </span>
              </CardContent>
            </Card>

            {data.total === 0 ? (
              <Card>
                <CardContent className="flex flex-col items-center gap-2 py-14 text-center">
                  <ShieldCheck className="h-7 w-7 text-emerald-500" />
                  <p className="text-sm font-medium">Nothing was challenged or blocked</p>
                  <p className="max-w-sm text-xs text-muted-foreground">
                    Either {host ?? "this zone"} saw no hostile traffic in the window, or no firewall
                    rule matched. Rules are edited on the zone&apos;s Firewall tab.
                  </p>
                </CardContent>
              </Card>
            ) : (
              <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
                {facetMeta.map((facet) => (
                  <Card key={facet.id}>
                    <CardHeader className="pb-2">
                      <CardTitle className="text-sm">{facet.label}</CardTitle>
                      {facet.filter === null && (
                        <CardDescription className="text-[11px]">
                          Which Cloudflare product acted.
                        </CardDescription>
                      )}
                    </CardHeader>
                    <CardContent className="space-y-1 pt-0">
                      {(data.facets[facet.id] ?? []).length === 0 && (
                        <p className="py-3 text-xs text-muted-foreground">No data</p>
                      )}
                      {(data.facets[facet.id] ?? []).map((row) => {
                        const filterKey = facet.filter;
                        const isActive = filterKey ? filters[filterKey] === row.key : false;
                        const content = (
                          <>
                            <div
                              className="absolute inset-y-0 left-0 rounded-sm"
                              style={{ width: `${row.share * 100}%`, background: `${CF_ACCENT}1f` }}
                            />
                            <span
                              className={cn(
                                "relative flex-1 truncate px-2 py-1 text-xs",
                                facet.id === "action" ? actionTone(row.key) : "",
                                facet.id === "rule" || facet.id === "host" ? "font-mono" : "",
                              )}
                            >
                              {row.label}
                            </span>
                            <span className="relative shrink-0 px-2 text-xs font-medium">
                              {formatCount(row.count)}
                            </span>
                          </>
                        );
                        return filterKey ? (
                          <button
                            key={row.key}
                            onClick={() => toggleFilter(filterKey, row.key)}
                            className={cn(
                              "relative flex w-full items-center rounded-sm text-left",
                              isActive && "ring-1 ring-inset",
                            )}
                            style={isActive ? { borderColor: CF_ACCENT, color: CF_ACCENT } : undefined}
                          >
                            {content}
                          </button>
                        ) : (
                          <div key={row.key} className="relative flex w-full items-center rounded-sm">
                            {content}
                          </div>
                        );
                      })}
                    </CardContent>
                  </Card>
                ))}
              </div>
            )}

            {showEvents && (
              <Card>
                <CardHeader className="pb-2">
                  <CardTitle className="text-sm">Events</CardTitle>
                  <CardDescription className="text-xs">
                    Newest first. The Ray ID is the handle Cloudflare support asks for.
                  </CardDescription>
                </CardHeader>
                <CardContent className="p-0">
                  <div className="overflow-x-auto">
                    <table className="w-full text-xs">
                      <thead className="text-muted-foreground">
                        <tr className="border-b border-border/60">
                          <th className="px-4 py-2 text-left font-medium">When</th>
                          <th className="px-4 py-2 text-left font-medium">Action</th>
                          <th className="px-4 py-2 text-left font-medium">Client</th>
                          <th className="px-4 py-2 text-left font-medium">Request</th>
                          <th className="px-4 py-2 text-left font-medium">Rule</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-border/40">
                        {(data.events ?? []).map((e, i) => (
                          <tr key={`${e.rayId ?? "ray"}-${i}`} className="align-top">
                            <td className="whitespace-nowrap px-4 py-2 text-muted-foreground">
                              {e.ts ? new Date(e.ts).toLocaleTimeString() : "—"}
                            </td>
                            <td className={cn("whitespace-nowrap px-4 py-2", actionTone(e.action))}>
                              {e.action.replace(/_/g, " ")}
                            </td>
                            <td className="px-4 py-2">
                              <span className="font-mono">{e.clientIp || "—"}</span>
                              {e.country && (
                                <span className="ml-1.5 text-muted-foreground">{e.country}</span>
                              )}
                              {e.userAgent && (
                                <p className="max-w-[22rem] truncate text-[11px] text-muted-foreground">
                                  {e.userAgent}
                                </p>
                              )}
                            </td>
                            <td className="px-4 py-2">
                              <span className="text-muted-foreground">{e.method ?? ""}</span>{" "}
                              <span className="font-mono">{e.host ?? ""}{e.path ?? ""}</span>
                            </td>
                            <td className="px-4 py-2">
                              <span className="font-mono text-muted-foreground">{e.ruleId ?? "—"}</span>
                              <p className="text-[11px] text-muted-foreground">{e.source}</p>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                    {(data.events ?? []).length === 0 && (
                      <p className="px-4 py-6 text-center text-xs text-muted-foreground">
                        No events matched.
                      </p>
                    )}
                    {data.truncated && (
                      <p className="px-4 py-3 text-[11px] text-muted-foreground">
                        Showing the newest {(data.events ?? []).length} events — narrow the range or
                        add a filter to see further back.
                      </p>
                    )}
                  </div>
                </CardContent>
              </Card>
            )}
          </div>
        )}
      </QueryState>
    </div>
  );
}
