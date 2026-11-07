"use client";

// Cluster cost attribution and capacity forecast (docs/KUBE.md "Cost attribution
// by cluster, namespace, workload and node pool" · "Capacity forecast").
//
// Cost is requests-based: a pod pays for what it reserved, the rest of a machine
// is idle, and a machine nobody could price is named, never counted as free.
// The forecast is a trend through the daily peak requests the health probe
// records — the confidence and its reason are shown with every date.

import { useState } from "react";
import { Line, LineChart, ResponsiveContainer, Tooltip, YAxis } from "recharts";
import { Loader2 } from "lucide-react";

import { QueryState } from "@/components/api/QueryState";
import { toast } from "@/components/api/toast";
import { money } from "@/components/k8s/WorkloadInsightPanel";
import { FrameTable, Notice } from "@/components/k8s/shared";
import { Frame, Meta, Panel, ProgressBar, StatusPill, type Status } from "@/components/ops";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { useCapacityForecast, useClusterCost, useSetCostRate } from "@/hooks/api/useK8s";
import { isApiError } from "@/lib/api";
import type { PoolForecast } from "@/lib/api/endpoints/k8s";
import { chartColors, chartLine, chartTooltip } from "@/lib/chart-theme";

const CONFIDENCE_TONE: Record<PoolForecast["confidence"], Status> = { high: "ok", medium: "info", low: "neutral" };

function urgency(p: PoolForecast): Status {
  const f = p.limiting ? p[p.limiting] : null;
  if (!f || f.share == null) return "neutral";
  if (f.daysToFull === 0) return "error";
  if (p.confidence !== "low" && f.daysToFull != null && f.daysToFull <= 14) return "warn";
  return f.share >= 0.85 ? "warn" : "ok";
}

/** One line per pool: where it is, where it is heading, and how sure that is. */
export function CapacityForecastList({ clusterId, compact }: { clusterId: string; compact?: boolean }) {
  const forecast = useCapacityForecast(clusterId);
  const pools = forecast.data?.pools ?? [];
  return (
    <QueryState
      isLoading={forecast.isLoading}
      isError={forecast.isError}
      error={forecast.error}
      isEmpty={pools.length === 0}
      emptyTitle="No capacity history yet"
      emptyText="The health probe records each pool's peak requests once a day; a forecast needs three days of it."
    >
      <div className="space-y-3">
        {pools.map((p) => {
          const lim = p.limiting ? p[p.limiting] : null;
          const data = p.history.map((h) => ({ day: h.day, cpu: h.cpuShare == null ? null : h.cpuShare * 100, memory: h.memoryShare == null ? null : h.memoryShare * 100 }));
          return (
            <div key={p.pool} className="space-y-1">
              <div className="flex items-start gap-2">
                <p className="min-w-0 flex-1 text-xs text-foreground">{p.sentence}</p>
                <StatusPill status={CONFIDENCE_TONE[p.confidence]} className="shrink-0" title={p.reason}>
                  {p.confidence} confidence
                </StatusPill>
              </div>
              {lim?.share != null && <ProgressBar pct={Math.min(100, lim.share * 100)} />}
              {!compact && (
                <>
                  <p className="text-[11px] text-fg-subtle">
                    {p.reason}
                    {lim?.daysToTight != null && lim.daysToTight > 0 && p.confidence !== "low" ? ` Tight (85%) in about ${lim.daysToTight} days.` : ""}
                    {p.podsPendingPeak > 0 ? ` ${p.podsPendingPeak} pod(s) were waiting for room today.` : ""}
                  </p>
                  {data.length >= 2 && (
                    <div className="h-16">
                      <ResponsiveContainer width="100%" height="100%">
                        <LineChart data={data} margin={{ top: 4, right: 4, bottom: 0, left: 0 }}>
                          <YAxis hide domain={[0, 100]} />
                          <Tooltip {...chartTooltip} formatter={(v) => (typeof v === "number" ? `${Math.round(v)}%` : "—")} />
                          <Line {...chartLine} type="monotone" dataKey="cpu" name="CPU requested" stroke={chartColors.primary} connectNulls />
                          <Line {...chartLine} type="monotone" dataKey="memory" name="Memory requested" stroke={chartColors.subtle} connectNulls />
                        </LineChart>
                      </ResponsiveContainer>
                    </div>
                  )}
                </>
              )}
              {urgency(p) === "error" && <p className="text-[11px] text-error">Full now — new copies wait for a machine.</p>}
            </div>
          );
        })}
      </div>
    </QueryState>
  );
}

export function CapacityForecastPanel({ clusterId, crumbs }: { clusterId: string; crumbs: string[] }) {
  return (
    <Frame crumbs={[...crumbs, "capacity forecast"]} right={<Meta parts={["requests vs allocatable", "daily peaks, 30 days"]} />}>
      <CapacityForecastList clusterId={clusterId} />
    </Frame>
  );
}

export function ClusterCostPanel({ clusterId, crumbs }: { clusterId: string; crumbs: string[] }) {
  const cost = useClusterCost(clusterId);
  const setRate = useSetCostRate(clusterId);
  const [editing, setEditing] = useState(false);
  const [core, setCore] = useState("");
  const [gib, setGib] = useState("");
  const [currency, setCurrency] = useState("USD");
  const c = cost.data;
  const cur = c?.currency ?? "USD";

  const openRate = () => {
    setCore(String(c?.rate?.costPerCoreHour ?? ""));
    setGib(String(c?.rate?.costPerGibHour ?? ""));
    setCurrency(c?.rate?.currency ?? "USD");
    setEditing(true);
  };
  const saveRate = async (clear = false) => {
    try {
      await setRate.mutateAsync(clear ? null : { costPerCoreHour: Number(core) || 0, costPerGibHour: Number(gib) || 0, currency: currency.toUpperCase() });
      toast.success(clear ? "Rate cleared — list prices apply" : "Rate saved");
      setEditing(false);
    } catch (err) {
      toast.error(isApiError(err) ? err.message : "Could not save the rate");
    }
  };

  return (
    <Frame
      crumbs={[...crumbs, "cost"]}
      right={
        <div className="flex items-center gap-2">
          <Meta parts={[c ? (c.basis.prices === "rate" ? "your rate" : c.basis.prices === "none" ? "unpriced" : "list price") : null, "per month"]} />
          <Button variant="outline" size="sm" onClick={openRate}>
            {c?.rate ? "Edit rate" : "Set a rate"}
          </Button>
        </div>
      }
    >
      {editing && (
        <Panel className="space-y-2">
          <p className="text-xs text-muted-foreground">
            Your own price for this cluster&apos;s capacity — for on-prem machines, or a negotiated rate. It prices every machine;
            clear it to go back to public list prices. Admins only; recorded in the audit log.
          </p>
          <div className="flex flex-wrap items-end gap-2">
            <div className="space-y-1">
              <Label className="text-[11px] font-normal text-fg-subtle">Per core-hour</Label>
              <Input type="number" min={0} step="0.001" value={core} onChange={(e) => setCore(e.target.value)} className="h-8 w-32 tabular-nums" />
            </div>
            <div className="space-y-1">
              <Label className="text-[11px] font-normal text-fg-subtle">Per GiB-hour</Label>
              <Input type="number" min={0} step="0.0001" value={gib} onChange={(e) => setGib(e.target.value)} className="h-8 w-32 tabular-nums" />
            </div>
            <div className="space-y-1">
              <Label className="text-[11px] font-normal text-fg-subtle">Currency</Label>
              <Input value={currency} onChange={(e) => setCurrency(e.target.value)} maxLength={3} className="h-8 w-20 uppercase" />
            </div>
            <Button size="sm" onClick={() => saveRate()} disabled={setRate.isPending}>
              {setRate.isPending && <Loader2 className="mr-1.5 size-3.5 animate-spin" />}
              Save
            </Button>
            {c?.rate && (
              <Button size="sm" variant="outline" onClick={() => saveRate(true)} disabled={setRate.isPending}>
                Clear rate
              </Button>
            )}
            <Button size="sm" variant="ghost" onClick={() => setEditing(false)}>
              Cancel
            </Button>
          </div>
        </Panel>
      )}
      <QueryState isLoading={cost.isLoading} isError={cost.isError} error={cost.error}>
        {c && (
          <div className="space-y-3">
            <div className="grid gap-3 sm:grid-cols-3">
              <Panel>
                <p className="text-[11px] text-fg-subtle">Cluster</p>
                <p className="text-xl font-semibold tabular-nums">{money(c.totalMonthly, cur)}</p>
              </Panel>
              <Panel>
                <p className="text-[11px] text-fg-subtle">Reserved by workloads</p>
                <p className="text-xl font-semibold tabular-nums">{money(c.allocatedMonthly, cur)}</p>
              </Panel>
              <Panel>
                <p className="text-[11px] text-fg-subtle">Idle — reserved by nobody</p>
                <p className={`text-xl font-semibold tabular-nums ${c.totalMonthly > 0 && c.idleMonthly / c.totalMonthly > 0.4 ? "text-warn" : ""}`}>
                  {money(c.idleMonthly, cur)}
                </p>
              </Panel>
            </div>
            <p className="text-[11px] text-fg-subtle">{c.basis.allocation}</p>
            {c.unpriced.length > 0 && (
              <Notice>
                {c.unpriced.length} machine{c.unpriced.length === 1 ? "" : "s"} could not be priced ({c.unpriced[0]!.reason}
                {c.unpriced.length > 1 ? ", …" : ""}). Their {c.podsUnpriced} pod(s) are left out of these totals, not counted as free —
                set a rate to price them.
              </Notice>
            )}
            {c.podsTruncated && <Notice>The pod list was cut off — reserved cost is a floor, idle is a ceiling.</Notice>}

            <div className="grid gap-3 xl:grid-cols-2">
              <CostTable
                title="By machine pool"
                rows={c.pools.map((p) => ({
                  key: p.pool,
                  label: p.pool,
                  sub: `${p.nodes} machines${p.unpricedNodes ? ` · ${p.unpricedNodes} unpriced` : ""}${p.idleShare != null ? ` · ${Math.round(p.idleShare * 100)}% idle` : ""}`,
                  monthly: p.monthly,
                }))}
                currency={cur}
              />
              <CostTable
                title="By team space"
                rows={c.namespaces.slice(0, 15).map((n) => ({ key: n.key, label: n.key, sub: `${n.pods} pods`, monthly: n.monthly }))}
                currency={cur}
              />
            </div>
            <CostTable
              title="Most expensive workloads"
              rows={c.workloads.slice(0, 15).map((w) => ({
                key: w.key,
                label: w.name,
                sub: `${w.namespace} · ${w.pods} pod${w.pods === 1 ? "" : "s"}`,
                monthly: w.monthly,
              }))}
              currency={cur}
            />
          </div>
        )}
      </QueryState>
    </Frame>
  );
}

function CostTable({ title, rows, currency }: { title: string; rows: Array<{ key: string; label: string; sub: string; monthly: number }>; currency: string }) {
  const max = Math.max(1, ...rows.map((r) => r.monthly));
  return (
    <Panel title={title} className="p-0">
      <FrameTable className="mx-0 sm:mx-0">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead className="pl-4">name</TableHead>
              <TableHead className="w-1/3" />
              <TableHead className="pr-4 text-right">per month</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {rows.map((r) => (
              <TableRow key={r.key}>
                <TableCell className="pl-4 text-xs">
                  <span className="block text-foreground">{r.label}</span>
                  <span className="block text-[11px] text-fg-subtle">{r.sub}</span>
                </TableCell>
                <TableCell>
                  <div className="h-1.5 w-full overflow-hidden rounded-full bg-elev-3">
                    <div className="h-full rounded-full bg-primary/60" style={{ width: `${(r.monthly / max) * 100}%` }} />
                  </div>
                </TableCell>
                <TableCell className="pr-4 text-right tabular-nums text-xs text-foreground">{money(r.monthly, currency)}</TableCell>
              </TableRow>
            ))}
            {rows.length === 0 && (
              <TableRow>
                <TableCell colSpan={3} className="py-4 text-center text-xs text-fg-subtle">
                  Nothing priced
                </TableCell>
              </TableRow>
            )}
          </TableBody>
        </Table>
      </FrameTable>
    </Panel>
  );
}
