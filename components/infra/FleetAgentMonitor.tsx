"use client";

// The overview page's Fleet Agent row — the host counterpart of the service monitor
// above it. One node in focus, framed as workspace / fleet / node; the rail beside it
// is the fleet. The dials are the same `NodeCapacityGauges` the node's own Overview
// draws, so the home page and the node page can never disagree about one host's CPU.

import { useMemo, useState } from "react";
import Link from "next/link";
import { Server } from "lucide-react";
import {
  CartesianGrid,
  Legend,
  Line,
  LineChart,
  Area,
  AreaChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";

import { QueryState } from "@/components/api/QueryState";
import { NodeCapacityGauges } from "@/components/infra/NodeWorkload";
import {
  EdgeFade,
  FocusRow,
  Frame,
  Meta,
  Panel,
  StatusMix,
  StatusPill,
  Widget,
  type Status,
} from "@/components/ops";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { useInfraNodes, useNodeMetrics } from "@/hooks/api/useInfra";
import type { InfraNode, InfraRange } from "@/lib/api/endpoints/infra";
import { useAuthStore } from "@/lib/auth-store";
import { chartAxis, chartGrid, chartLegend, chartLine, chartTooltip } from "@/lib/chart-theme";
import { formatClock, nodeStatus, normalizePoints, relativeTime } from "@/lib/infra-format";

const PAGE = 100;
const RANGES: InfraRange[] = ["15m", "1h", "6h", "24h", "7d"];
const NONE: InfraNode[] = [];

const TOOLTIP = {
  contentStyle: chartTooltip.contentStyle,
  itemStyle: chartTooltip.itemStyle,
  labelStyle: chartTooltip.labelStyle,
  cursor: chartTooltip.cursor,
} as const;

const RANK: Record<Status, number> = { error: 0, warn: 1, deploy: 2, info: 3, neutral: 3, ok: 4 };

export function FleetAgentMonitor() {
  const [focusId, setFocusId] = useState<string | null>(null);
  const [range, setRange] = useState<InfraRange>("1h");
  const workspace = useAuthStore((st) => st.workspaces.find((w) => w.id === st.activeWorkspaceId) ?? null);
  const nodes = useInfraNodes({ limit: PAGE });
  const items = nodes.data?.items ?? NONE;

  /** Worst status first, so the default focus is whatever needs looking at. */
  const ranked = useMemo(
    () =>
      [...items].sort(
        (a, b) => RANK[nodeStatus(a.status)] - RANK[nodeStatus(b.status)] || a.name.localeCompare(b.name),
      ),
    [items],
  );
  const focus = ranked.find((n) => n.id === focusId) ?? ranked[0] ?? null;

  const counts = useMemo(() => {
    const c = { ok: 0, warn: 0, error: 0, deploy: 0 };
    for (const n of items) {
      const st = nodeStatus(n.status);
      if (st in c) c[st as keyof typeof c] += 1;
    }
    return c;
  }, [items]);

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
    <div className="grid gap-3 lg:grid-cols-3">
      <Frame
        className="lg:col-span-2"
        crumbs={[workspace?.slug ?? "workspace", "fleet", focus?.name ?? "fleet agent monitor"]}
        right={
          <>
            <Select
              value={focus?.id ?? null}
              onValueChange={(v) => setFocusId(v ?? null)}
              disabled={items.length === 0}
            >
              <SelectTrigger size="sm" className="h-6 w-[140px] font-sans text-xs sm:w-[170px]">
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
              <SelectTrigger size="sm" className="h-6 w-[72px] tabular-nums text-xs">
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
          </>
        }
      >
        <QueryState {...listState} emptyText="Enroll a node on Fleet Agents to watch its capacity here.">
          {focus ? (
            <>
              <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                <StatusPill status={nodeStatus(focus.status)}>{focus.status}</StatusPill>
                <Meta
                  parts={[
                    focus.agentVersion ? `agent ${focus.agentVersion}` : null,
                    `seen ${relativeTime(focus.lastSeenAt)}`,
                    `${focus.runningContainerCount}${
                      focus.containerCount > focus.runningContainerCount ? `/${focus.containerCount}` : ""
                    } containers`,
                  ]}
                />
              </div>
              {/* the dials read the latest sample; the range below only moves the charts */}
              <div className="grid gap-3 sm:grid-cols-3">
                <NodeCapacityGauges node={focus} />
              </div>
              <NodeCharts node={focus} range={range} />
              <div className="flex justify-end">
                <Link
                  href={`/infrastructure/nodes/${focus.id}`}
                  className="tabular-nums text-[11px] text-primary hover:underline"
                >
                  open node →
                </Link>
              </div>
            </>
          ) : null}
        </QueryState>
      </Frame>

      <Widget
        title="Fleet health"
        icon={<Server />}
        meta={items.length > 0 ? `${counts.ok}/${items.length} online` : undefined}
        className="bg-card backdrop-blur-none"
      >
        <QueryState {...listState} emptyText="Enroll a node to start tracking it.">
          <>
            <StatusMix
              total={items.length}
              segments={[
                { status: "ok", label: "online", value: counts.ok },
                { status: "warn", label: "degraded", value: counts.warn },
                { status: "deploy", label: "upgrading", value: counts.deploy },
                { status: "error", label: "offline", value: counts.error },
              ]}
            />
            <EdgeFade className="-mx-1 mt-3">
              <ul className="max-h-[420px] divide-y divide-border overflow-y-auto py-2">
                {ranked.map((n) => (
                  <li key={n.id}>
                    <FocusRow
                      status={nodeStatus(n.status)}
                      name={n.name}
                      secondary={n.agentVersion ?? undefined}
                      chip={n.status}
                      active={n.id === focus?.id}
                      onSelect={() => setFocusId(n.id)}
                    />
                  </li>
                ))}
              </ul>
            </EdgeFade>
          </>
        </QueryState>
      </Widget>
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
    <div className="grid gap-3 md:grid-cols-2">
      <Panel title="Utilization" meta={`% · ${range}`}>
        <div className="h-[180px] w-full">
          {utilRows.length === 0 ? (
            <div className="flex h-full items-center justify-center tabular-nums text-[11px] text-fg-subtle">
              {loading ? "loading…" : `no samples in the last ${range}`}
            </div>
          ) : (
            <ResponsiveContainer width="100%" height="100%">
              <LineChart data={utilRows} margin={{ top: 4, right: 4, bottom: 0, left: 0 }}>
                <CartesianGrid {...chartGrid} />
                <XAxis
                  dataKey="ts"
                  type="number"
                  scale="time"
                  domain={["dataMin", "dataMax"]}
                  tickFormatter={(v: number) => formatClock(v)}
                  {...chartAxis}
                  minTickGap={28}
                />
                <YAxis domain={[0, 100]} {...chartAxis} width={32} />
                <Tooltip {...TOOLTIP} labelFormatter={(v) => formatClock(Number(v))} />
                <Legend {...chartLegend} />
                <Line type="monotone" dataKey="cpu" name="CPU" stroke="var(--chart-1)" connectNulls {...chartLine} />
                <Line type="monotone" dataKey="memory" name="Memory" stroke="var(--chart-2)" connectNulls {...chartLine} />
                <Line type="monotone" dataKey="disk" name="Disk" stroke="var(--chart-3)" connectNulls {...chartLine} />
              </LineChart>
            </ResponsiveContainer>
          )}
        </div>
      </Panel>

      <Panel title="Network" meta={`kbps · ${range}`}>
        <div className="h-[180px] w-full">
          {netRows.length === 0 ? (
            <div className="flex h-full items-center justify-center tabular-nums text-[11px] text-fg-subtle">
              {network.isLoading ? "loading…" : `no samples in the last ${range}`}
            </div>
          ) : (
            <ResponsiveContainer width="100%" height="100%">
              <AreaChart data={netRows} margin={{ top: 4, right: 4, bottom: 0, left: 0 }}>
                <defs>
                  <linearGradient id="fleetNetGrad" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="0%" stopColor="var(--primary)" stopOpacity={0.28} />
                    <stop offset="100%" stopColor="var(--primary)" stopOpacity={0} />
                  </linearGradient>
                </defs>
                <CartesianGrid {...chartGrid} />
                <XAxis
                  dataKey="ts"
                  type="number"
                  scale="time"
                  domain={["dataMin", "dataMax"]}
                  tickFormatter={(v: number) => formatClock(v)}
                  {...chartAxis}
                  minTickGap={28}
                />
                <YAxis {...chartAxis} width={38} />
                <Tooltip {...TOOLTIP} labelFormatter={(v) => formatClock(Number(v))} />
                <Area type="monotone" dataKey="value" name="Network" stroke="var(--primary)" fill="url(#fleetNetGrad)" connectNulls {...chartLine} />
              </AreaChart>
            </ResponsiveContainer>
          )}
        </div>
      </Panel>
    </div>
  );
}
