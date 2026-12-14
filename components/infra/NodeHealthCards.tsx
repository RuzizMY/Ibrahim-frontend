"use client";

// The top of a server's Overview: five cards that answer "is this machine OK" at a
// glance — CPU, memory and disk over the last hour, the containers on it, and whether
// the agent has stayed connected this week. Every number is read from what the agent
// already reports (node metrics, the last heartbeat, lifecycle events); a card links
// to the page that has the full story. Thresholds match the Metrics page's verdict
// (components/infra/NodeWorkload.tsx), so the two never disagree about "busy".

import Link from "next/link";
import { useState, type ReactNode } from "react";
import { Box, Cpu, HardDrive, MemoryStick, PlugZap } from "lucide-react";
import {
  DayBars,
  Legend,
  StatCard,
  StatDetail,
  TickStrip,
  TrendLine,
  type Status,
} from "@/components/ops";
import { useNodeMetrics } from "@/hooks/api/useInfra";
import { useResourceEvents } from "@/hooks/api/useTelemetry";
import { NODE_EVENT_KINDS } from "@/lib/api/endpoints/telemetry";
import type { InfraNode, NodeMetric } from "@/lib/api/endpoints/infra";
import { nodeStatus, normalizePoints, relativeTime, type ChartPoint } from "@/lib/infra-format";

const RANGE = "1h" as const;
const DAY_MS = 24 * 60 * 60 * 1000;

const pct = (v: number | null) => (v == null ? "—" : `${v < 10 ? v.toFixed(1) : Math.round(v)}%`);
const gb = (mb: number) => {
  const g = mb / 1024;
  return `${g >= 10 ? Math.round(g) : g.toFixed(1)} GB`;
};

/** used ≥ 90 error, ≥ warnAt warn, else ok — the Metrics page's thresholds */
const level = (v: number | null, warnAt: number): Status => (v == null ? "neutral" : v >= 90 ? "error" : v >= warnAt ? "warn" : "ok");

function useSeries(nodeId: string, metric: NodeMetric) {
  const q = useNodeMetrics(nodeId, { metric, range: RANGE });
  const points: ChartPoint[] = normalizePoints(q.data?.points ?? []);
  // a date_histogram pads the window's tail with zeroes: the latest REPORTED bucket is the number
  let latest: number | null = null;
  for (let i = points.length - 1; i >= 0; i -= 1) {
    if (points[i]!.value !== 0) {
      latest = points[i]!.value;
      break;
    }
  }
  if (latest == null && points.length) latest = points.at(-1)!.value;
  const peak = points.reduce<ChartPoint | null>((best, p) => (!best || p.value > best.value ? p : best), null);
  return { points, latest, peak, loading: q.isLoading };
}

function containerState(status: string, health?: string): Status {
  if (health === "unhealthy") return "error";
  if (status === "running") return health === "starting" ? "warn" : "ok";
  if (status === "restarting") return "warn";
  return "neutral";
}

const linked = (href: string, node: ReactNode) => (
  <Link href={href} className="flex min-w-0 rounded-xl outline-none focus-visible:ring-2 focus-visible:ring-ring [&>*]:flex-1">
    {node}
  </Link>
);

export function NodeHealthCards({ node }: { node: InfraNode }) {
  const base = `/infrastructure/nodes/${node.id}`;
  const h = node.host;
  const cpu = useSeries(node.id, "cpu");
  const memory = useSeries(node.id, "memory");
  const disk = useSeries(node.id, "disk");
  const events = useResourceEvents({
    resourceType: "node",
    resourceId: node.id,
    from: "now-7d",
    kinds: [NODE_EVENT_KINDS.disconnected, NODE_EVENT_KINDS.reboot],
  });

  const cards = "transition-colors hover:border-border-strong";
  const notReported = (loading: boolean) => (loading ? "loading…" : "not reported");

  // CPU — the run queue per core is the honest "busy", when the agent sends it
  const cores = h?.cpuCores;
  const load1 = h?.loadAvg?.[0];
  const perCore = cores && load1 != null ? load1 / cores : null;
  const cpuStatus: Status =
    perCore != null ? (perCore >= 1 ? "error" : perCore >= 0.7 ? "warn" : "ok") : level(cpu.latest, 75);
  const cpuWord = cpuStatus === "error" ? "saturated" : cpuStatus === "warn" ? "busy" : cpuStatus === "ok" ? "normal" : null;

  const memStatus = level(memory.latest, 80);
  const memUsedMb = h?.memTotalMb && memory.latest != null ? (h.memTotalMb * memory.latest) / 100 : null;

  const diskStatus = level(disk.latest, 80);

  // containers, from the last heartbeat
  const states = node.containerStates ?? [];
  const cStatus = states.map((c) => containerState(c.status, c.health));
  const count = (s: Status) => cStatus.filter((x) => x === s).length;
  const worstContainer =
    states.find((c) => containerState(c.status, c.health) === "error") ??
    states.find((c) => containerState(c.status, c.health) === "warn") ??
    null;
  const containerBadge =
    node.containerCount === 0
      ? null
      : count("error") > 0
        ? { status: "error" as Status, label: `${count("error")} unhealthy` }
        : count("warn") > 0
          ? { status: "warn" as Status, label: `${count("warn")} starting` }
          : node.runningContainerCount === node.containerCount
            ? { status: "ok" as Status, label: "all running" }
            : { status: "neutral" as Status, label: `${node.containerCount - node.runningContainerCount} stopped` };

  // connection — disconnects and reboots per day, this week
  const [now] = useState(() => Date.now());
  const startOfToday = new Date(now).setHours(0, 0, 0, 0);
  const hits = (events.data?.items ?? []).map((hit) => ({
    ts: Date.parse(String(hit.source["@timestamp"] ?? "")),
    kind: String(hit.source.kind ?? ""),
  }));
  const reboots = hits.filter((e) => e.kind === NODE_EVENT_KINDS.reboot);
  const drops = hits.filter((e) => e.kind === NODE_EVENT_KINDS.disconnected);
  const days = Array.from({ length: 7 }, (_, i) => {
    const start = startOfToday - (6 - i) * DAY_MS;
    const inDay = (e: { ts: number }) => e.ts >= start && e.ts < start + DAY_MS;
    return {
      label: i === 6 ? "Today" : new Date(start).toLocaleDateString(undefined, { weekday: "short" }),
      parts: [
        { status: "error" as Status, value: reboots.filter(inDay).length },
        { status: "warn" as Status, value: drops.filter(inDay).length },
      ],
    };
  });
  const lastIncident = [...reboots, ...drops].filter((e) => Number.isFinite(e.ts)).sort((a, b) => b.ts - a.ts)[0];
  const upDays = h?.uptimeSeconds != null ? h.uptimeSeconds / 86_400 : null;
  const upFor =
    h?.uptimeSeconds == null
      ? "—"
      : upDays! >= 1
        ? `${Math.floor(upDays!)}d`
        : h.uptimeSeconds >= 3600
          ? `${Math.floor(h.uptimeSeconds / 3600)}h`
          : `${Math.max(1, Math.floor(h.uptimeSeconds / 60))}m`;
  const status = nodeStatus(node.status);

  return (
    <div className="grid gap-3 sm:grid-cols-2 @5xl:grid-cols-3 @7xl:grid-cols-5">
      {linked(
        `${base}/metrics`,
        <StatCard
          className={cards}
          icon={<Cpu />}
          title="CPU"
          subtitle={cores ? `${cores} core${cores === 1 ? "" : "s"}, last hour` : "last hour"}
          value={pct(cpu.latest)}
          context={cpu.latest == null ? notReported(cpu.loading) : "now"}
          badge={cpuWord ? { status: cpuStatus, label: cpuWord } : null}
          detail={
            load1 != null ? (
              <StatDetail label="Load" aside={perCore != null ? `${perCore.toFixed(2)} per core` : undefined}>
                {load1.toFixed(2)}
                {h?.loadAvg?.[2] != null && <span className="text-muted-foreground"> · 15m {h.loadAvg[2]!.toFixed(2)}</span>}
              </StatDetail>
            ) : cpu.peak ? (
              <StatDetail label="Peak" aside={relativeTime(new Date(cpu.peak.ts).toISOString())}>
                {pct(cpu.peak.value)}
              </StatDetail>
            ) : undefined
          }
          chart={<TrendLine values={cpu.points.map((p) => p.value)} />}
          footer={
            cpu.peak ? (
              <span className="tabular-nums">peak {pct(cpu.peak.value)}</span>
            ) : (
              <span>No CPU samples this hour</span>
            )
          }
        />,
      )}

      {linked(
        `${base}/metrics`,
        <StatCard
          className={cards}
          icon={<MemoryStick />}
          title="Memory"
          subtitle="last hour"
          value={pct(memory.latest)}
          context={memory.latest == null ? notReported(memory.loading) : h?.memTotalMb ? `of ${gb(h.memTotalMb)}` : "used"}
          badge={memory.latest == null ? null : { status: memStatus, label: memStatus === "error" ? "nearly full" : memStatus === "warn" ? "high" : "normal" }}
          detail={
            memory.peak ? (
              <StatDetail label="Peak" aside={relativeTime(new Date(memory.peak.ts).toISOString())}>
                {pct(memory.peak.value)}
              </StatDetail>
            ) : undefined
          }
          chart={<TrendLine values={memory.points.map((p) => p.value)} />}
          footer={
            memUsedMb != null && h?.memTotalMb ? (
              <>
                <span className="tabular-nums">{gb(memUsedMb)} used</span>
                <span className="tabular-nums">{gb(h.memTotalMb - memUsedMb)} free</span>
              </>
            ) : (
              <span>Total memory not reported</span>
            )
          }
        />,
      )}

      {linked(
        `${base}/metrics`,
        <StatCard
          className={cards}
          icon={<HardDrive />}
          title="Disk"
          subtitle="root filesystem"
          value={pct(disk.latest)}
          context={disk.latest == null ? notReported(disk.loading) : h?.diskTotalGb ? `of ${Math.round(h.diskTotalGb)} GB` : "used"}
          badge={disk.latest == null ? null : { status: diskStatus, label: diskStatus === "error" ? "nearly full" : diskStatus === "warn" ? "filling up" : "room left" }}
          detail={
            h?.diskFreeGb != null ? (
              <StatDetail label="Free">{`${Math.round(h.diskFreeGb)} GB`}</StatDetail>
            ) : undefined
          }
          chart={<TrendLine values={disk.points.map((p) => p.value)} status={diskStatus === "ok" ? "neutral" : diskStatus} />}
          footer={
            disk.points.length > 1 ? (
              <span className="tabular-nums">
                {(() => {
                  const first = disk.points.find((p) => p.value !== 0)?.value;
                  const change = first != null && disk.latest != null ? disk.latest - first : null;
                  return change == null || Math.abs(change) < 0.1
                    ? "steady this hour"
                    : `${change > 0 ? "+" : "−"}${Math.abs(change).toFixed(1)} pts this hour`;
                })()}
              </span>
            ) : (
              <span>No disk samples this hour</span>
            )
          }
        />,
      )}

      {linked(
        `${base}/metrics`,
        <StatCard
          className={cards}
          icon={<Box />}
          title="Containers"
          subtitle="at the last heartbeat"
          value={String(node.runningContainerCount)}
          context={`of ${node.containerCount} running`}
          badge={containerBadge}
          detail={
            worstContainer ? (
              <StatDetail label="Worst" aside={worstContainer.health ?? worstContainer.status}>
                {worstContainer.name}
              </StatDetail>
            ) : node.containerCount === 0 ? (
              <StatDetail label="Docker">{h?.docker ? (h.docker.ok ? "running, nothing deployed" : "not running") : "not reported"}</StatDetail>
            ) : undefined
          }
          chart={<TickStrip items={cStatus} />}
          footer={
            states.length ? (
              <Legend
                keepZero
                items={[
                  { status: "ok", label: "healthy", value: count("ok") },
                  { status: "warn", label: "starting", value: count("warn") },
                  { status: "error", label: "unhealthy", value: count("error") },
                  { status: "neutral", label: "stopped", value: count("neutral") },
                ]}
              />
            ) : (
              <span>No containers reported</span>
            )
          }
        />,
      )}

      {linked(
        `${base}/agent`,
        <StatCard
          className={cards}
          icon={<PlugZap />}
          title="Connection"
          subtitle="agent, last 7 days"
          value={upFor}
          context={h?.uptimeSeconds != null ? "since boot" : notReported(false)}
          badge={{ status, label: node.status }}
          detail={
            lastIncident ? (
              <StatDetail label={lastIncident.kind === NODE_EVENT_KINDS.reboot ? "Rebooted" : "Dropped"} aside={relativeTime(new Date(lastIncident.ts).toISOString())}>
                {lastIncident.kind === NODE_EVENT_KINDS.reboot ? "host restarted" : "agent disconnected"}
              </StatDetail>
            ) : (
              <StatDetail label="Seen" aside={node.agentVersion ?? undefined}>
                {relativeTime(node.lastSeenAt)}
              </StatDetail>
            )
          }
          chart={<DayBars days={days} />}
          footer={
            <Legend
              keepZero
              items={[
                { status: "warn", label: drops.length === 1 ? "disconnect" : "disconnects", value: drops.length },
                { status: "error", label: reboots.length === 1 ? "reboot" : "reboots", value: reboots.length },
              ]}
            />
          }
        />,
      )}
    </div>
  );
}
