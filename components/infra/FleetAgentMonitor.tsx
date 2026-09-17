"use client";

// The overview page's Fleet Agent row — the host counterpart of the service monitor
// above it. One node in focus, picked from the header; the rail beside it is the
// fleet. The dials are the same `NodeCapacityGauges` the node's own Overview draws, so
// the home page and the node page can never disagree about one host's CPU.

import { useMemo, useState } from "react";
import Link from "next/link";
import { Server } from "lucide-react";
import {
  CartesianGrid,
  Cell,
  Legend,
  Line,
  LineChart,
  Area,
  AreaChart,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";

import { QueryState } from "@/components/api/QueryState";
import { NodeCapacityGauges } from "@/components/infra/NodeWorkload";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { useInfraNodes, useNodeMetrics } from "@/hooks/api/useInfra";
import type { InfraNode, InfraRange } from "@/lib/api/endpoints/infra";
import { formatClock, normalizePoints, relativeTime } from "@/lib/infra-format";

const PAGE = 100;
const RANGES: InfraRange[] = ["15m", "1h", "6h", "24h", "7d"];
const NONE: InfraNode[] = [];

const C = {
  ok: "var(--chart-2)",
  fail: "var(--destructive)",
  warn: "var(--chart-3)",
  info: "var(--chart-1)",
  muted: "var(--muted-foreground)",
} as const;

const TOOLTIP = {
  contentStyle: {
    backgroundColor: "var(--card)",
    borderColor: "var(--border)",
    borderRadius: "8px",
    fontSize: "12px",
  },
  itemStyle: { color: "var(--foreground)" },
  labelStyle: { color: "var(--muted-foreground)" },
} as const;

type Tone = "good" | "warn" | "bad";

function nodeTone(status: string): Tone {
  const s = status.toLowerCase();
  if (s === "online" || s === "ready" || s === "healthy") return "good";
  if (s.includes("offline") || s.includes("error") || s.includes("fail")) return "bad";
  return "warn";
}

const TONE_COLOUR: Record<Tone, string> = { good: C.ok, warn: C.warn, bad: C.fail };
const TONE_RANK: Record<Tone, number> = { bad: 0, warn: 1, good: 2 };

export function FleetAgentMonitor() {
  const [focusId, setFocusId] = useState<string | null>(null);
  const [range, setRange] = useState<InfraRange>("1h");
  const nodes = useInfraNodes({ limit: PAGE });
  const items = nodes.data?.items ?? NONE;

  /** Worst status first, so the default focus is whatever needs looking at. */
  const ranked = useMemo(
    () =>
      [...items].sort(
        (a, b) =>
          TONE_RANK[nodeTone(a.status)] - TONE_RANK[nodeTone(b.status)] || a.name.localeCompare(b.name),
      ),
    [items],
  );
  const focus = ranked.find((n) => n.id === focusId) ?? ranked[0] ?? null;

  const counts = useMemo(() => {
    const c = { good: 0, warn: 0, bad: 0 };
    for (const n of items) c[nodeTone(n.status)] += 1;
    return c;
  }, [items]);
  const donut = [
    { name: "Online", value: counts.good, color: C.ok },
    { name: "Degraded", value: counts.warn, color: C.warn },
    { name: "Offline", value: counts.bad, color: C.fail },
  ].filter((d) => d.value > 0);

  const listState = {
    isLoading: nodes.isLoading,
    isError: nodes.isError,
    error: nodes.error,
    isEmpty: items.length === 0,
    emptyIcon: Server,
    emptyTitle: "No Fleet Agents",
    onRetry: () => nodes.refetch(),
  };

  return (
    <div className="grid gap-4 lg:grid-cols-3">
      <Card className="lg:col-span-2">
        <CardHeader className="flex flex-row flex-wrap items-start justify-between gap-3 space-y-0 pb-3">
          <div className="min-w-0">
            <CardTitle className="flex items-center gap-2 text-base">
              <Server
                className="h-4 w-4"
                style={{ color: focus ? TONE_COLOUR[nodeTone(focus.status)] : C.muted }}
              />
              {focus ? focus.name : "Fleet Agent monitor"}
            </CardTitle>
            <CardDescription>
              {focus
                ? [
                    focus.status,
                    focus.agentVersion ? `agent ${focus.agentVersion}` : null,
                    `seen ${relativeTime(focus.lastSeenAt)}`,
                  ]
                    .filter(Boolean)
                    .join(" · ")
                : "No enrolled node yet."}
            </CardDescription>
          </div>
          <div className="flex shrink-0 items-center gap-2">
            <Select
              value={focus?.id ?? null}
              onValueChange={(v) => setFocusId(v ?? null)}
              disabled={items.length === 0}
            >
              <SelectTrigger size="sm" className="w-[190px] text-xs">
                <SelectValue placeholder="Pick a node" />
              </SelectTrigger>
              <SelectContent>
                {ranked.map((n) => (
                  <SelectItem key={n.id} value={n.id}>
                    {n.name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            <Select value={range} onValueChange={(v) => setRange((v as InfraRange) ?? "1h")}>
              <SelectTrigger size="sm" className="w-[80px] text-xs">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {RANGES.map((r) => (
                  <SelectItem key={r} value={r}>
                    {r}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
        </CardHeader>
        <CardContent className="space-y-4">
          <QueryState {...listState} emptyText="Enroll a node on Fleet Agents to watch its capacity here.">
            {focus ? (
              <>
                {/* the dials read the latest sample; the range below only moves the charts */}
                <div className="grid gap-3 sm:grid-cols-3">
                  <NodeCapacityGauges node={focus} />
                </div>
                <NodeCharts node={focus} range={range} />
                <div className="flex items-center justify-between text-xs text-muted-foreground">
                  <span className="truncate">
                    {focus.runningContainerCount} running container
                    {focus.runningContainerCount === 1 ? "" : "s"}
                    {focus.containerCount > focus.runningContainerCount
                      ? ` of ${focus.containerCount}`
                      : ""}
                  </span>
                  <Link
                    href={`/infrastructure/nodes/${focus.id}`}
                    className="shrink-0 text-primary hover:underline"
                  >
                    Open node →
                  </Link>
                </div>
              </>
            ) : null}
          </QueryState>
        </CardContent>
      </Card>

      <Card>
        <CardHeader className="pb-2">
          <CardTitle className="text-base">Fleet health</CardTitle>
          <CardDescription>
            {items.length > 0
              ? `${counts.good}/${items.length} online · pick one to inspect`
              : "Enrolled nodes by reported status."}
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-3">
          <QueryState {...listState} emptyText="Enroll a node to start tracking it.">
            <>
              <div className="h-[130px] w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <PieChart>
                    <Tooltip {...TOOLTIP} />
                    <Legend iconType="circle" iconSize={8} wrapperStyle={{ fontSize: 11, color: "var(--muted-foreground)" }} />
                    <Pie
                      data={donut}
                      dataKey="value"
                      nameKey="name"
                      innerRadius={34}
                      outerRadius={52}
                      paddingAngle={2}
                      stroke="var(--card)"
                      strokeWidth={2}
                    >
                      {donut.map((d) => (
                        <Cell key={d.name} fill={d.color} />
                      ))}
                    </Pie>
                  </PieChart>
                </ResponsiveContainer>
              </div>
              <div className="max-h-[420px] space-y-1 overflow-y-auto pr-1">
                {ranked.map((n) => {
                  const active = n.id === focus?.id;
                  return (
                    <button
                      key={n.id}
                      type="button"
                      onClick={() => setFocusId(n.id)}
                      className={`flex w-full items-center justify-between gap-2 rounded-md px-2 py-1.5 text-left transition-colors hover:bg-muted/60 ${
                        active ? "bg-muted/70 ring-1 ring-primary/40" : ""
                      }`}
                    >
                      <span className="flex min-w-0 items-center gap-2">
                        <span
                          className="h-2 w-2 shrink-0 rounded-full"
                          style={{ backgroundColor: TONE_COLOUR[nodeTone(n.status)] }}
                        />
                        <span className="truncate text-sm">{n.name}</span>
                      </span>
                      <span className="shrink-0 text-[11px] uppercase tracking-wide text-muted-foreground">
                        {n.status}
                      </span>
                    </button>
                  );
                })}
              </div>
            </>
          </QueryState>
        </CardContent>
      </Card>
    </div>
  );
}

/**
 * CPU, memory and disk share a 0–100 axis, so they share a chart; network is kbps and
 * gets its own rather than being squeezed onto a percentage scale.
 */
function NodeCharts({ node, range }: { node: InfraNode; range: InfraRange }) {
  const cpu = useNodeMetrics(node.id, { metric: "cpu", range });
  const memory = useNodeMetrics(node.id, { metric: "memory", range });
  const disk = useNodeMetrics(node.id, { metric: "disk", range });
  const network = useNodeMetrics(node.id, { metric: "network", range });

  const utilRows = useMemo(() => {
    const byTs = new Map<number, { ts: number; cpu?: number; memory?: number; disk?: number }>();
    const add = (key: "cpu" | "memory" | "disk", points: unknown[] | undefined) => {
      for (const p of normalizePoints(points ?? [])) {
        const row = byTs.get(p.ts) ?? { ts: p.ts };
        row[key] = p.value;
        byTs.set(p.ts, row);
      }
    };
    add("cpu", cpu.data?.points);
    add("memory", memory.data?.points);
    add("disk", disk.data?.points);
    return [...byTs.values()].sort((a, b) => a.ts - b.ts);
  }, [cpu.data, memory.data, disk.data]);

  const netRows = useMemo(() => normalizePoints(network.data?.points ?? []), [network.data]);
  const loading = cpu.isLoading || memory.isLoading || disk.isLoading;

  return (
    <div className="grid gap-4 md:grid-cols-2">
      <div>
        <p className="mb-1 text-xs font-medium text-muted-foreground">Utilization (%)</p>
        <div className="h-[190px] w-full">
          {utilRows.length === 0 ? (
            <div className="flex h-full items-center justify-center text-xs text-muted-foreground">
              {loading ? "loading…" : `no samples in the last ${range}`}
            </div>
          ) : (
            <ResponsiveContainer width="100%" height="100%">
              <LineChart data={utilRows} margin={{ top: 8, right: 12, bottom: 0, left: 0 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="var(--border)" vertical={false} />
                <XAxis
                  dataKey="ts"
                  type="number"
                  scale="time"
                  domain={["dataMin", "dataMax"]}
                  tickFormatter={(v: number) => formatClock(v)}
                  stroke="var(--muted-foreground)"
                  fontSize={11}
                  tickLine={false}
                  axisLine={false}
                  minTickGap={28}
                />
                <YAxis domain={[0, 100]} stroke="var(--muted-foreground)" fontSize={11} tickLine={false} axisLine={false} width={32} />
                <Tooltip {...TOOLTIP} labelFormatter={(v) => formatClock(Number(v))} />
                <Legend iconType="circle" iconSize={8} wrapperStyle={{ fontSize: 11, color: "var(--muted-foreground)" }} />
                <Line type="monotone" dataKey="cpu" name="CPU" stroke="var(--chart-1)" strokeWidth={2} dot={false} connectNulls />
                <Line type="monotone" dataKey="memory" name="Memory" stroke="var(--chart-2)" strokeWidth={2} dot={false} connectNulls />
                <Line type="monotone" dataKey="disk" name="Disk" stroke="var(--chart-3)" strokeWidth={2} dot={false} connectNulls />
              </LineChart>
            </ResponsiveContainer>
          )}
        </div>
      </div>

      <div>
        <p className="mb-1 text-xs font-medium text-muted-foreground">Network (kbps)</p>
        <div className="h-[190px] w-full">
          {netRows.length === 0 ? (
            <div className="flex h-full items-center justify-center text-xs text-muted-foreground">
              {network.isLoading ? "loading…" : `no samples in the last ${range}`}
            </div>
          ) : (
            <ResponsiveContainer width="100%" height="100%">
              <AreaChart data={netRows} margin={{ top: 8, right: 12, bottom: 0, left: 0 }}>
                <defs>
                  <linearGradient id="fleetNetGrad" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="0%" stopColor="var(--chart-4)" stopOpacity={0.3} />
                    <stop offset="100%" stopColor="var(--chart-4)" stopOpacity={0} />
                  </linearGradient>
                </defs>
                <CartesianGrid strokeDasharray="3 3" stroke="var(--border)" vertical={false} />
                <XAxis
                  dataKey="ts"
                  type="number"
                  scale="time"
                  domain={["dataMin", "dataMax"]}
                  tickFormatter={(v: number) => formatClock(v)}
                  stroke="var(--muted-foreground)"
                  fontSize={11}
                  tickLine={false}
                  axisLine={false}
                  minTickGap={28}
                />
                <YAxis stroke="var(--muted-foreground)" fontSize={11} tickLine={false} axisLine={false} width={38} />
                <Tooltip {...TOOLTIP} labelFormatter={(v) => formatClock(Number(v))} />
                <Area type="monotone" dataKey="value" name="Network" stroke="var(--chart-4)" strokeWidth={2} fill="url(#fleetNetGrad)" dot={false} connectNulls />
              </AreaChart>
            </ResponsiveContainer>
          )}
        </div>
      </div>
    </div>
  );
}
