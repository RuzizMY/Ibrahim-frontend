"use client";

import Link from "next/link";
import type { ReactNode } from "react";
import { Boxes, Cpu, Gauge, MemoryStick, Server } from "lucide-react";

import { formatBytes, relTime } from "@/components/k8s/shared";
import {
  Legend,
  SegmentBar,
  StatCard,
  StatDetail,
  TickStrip,
  TrendLine,
  signed,
  type Status,
} from "@/components/ops";
import type { ClusterHealth, NodeMeasure, NodePoolsView, PoolNode } from "@/lib/api/endpoints/k8s";

/** API server round-trip: past these the cluster is slow to answer anybody, us included. */
const LATENCY_WARN_MS = 300;
const LATENCY_ERROR_MS = 1000;

const cores = (n: number): string => (n >= 10 ? String(Math.round(n)) : n.toFixed(1));
const pct = (share: number) => `${Math.round(share * 100)}%`;

/** share ≥ 0.9 error, ≥ warnAt warn, else ok */
const level = (share: number | null, warnAt: number): Status =>
  share == null ? "neutral" : share >= 0.9 ? "error" : share >= warnAt ? "warn" : "ok";

function nodeState(n: PoolNode): Status {
  if (!n.ready) return "error";
  if (n.cordoned) return "warn";
  return "ok";
}

const linked = (href: string | null, node: ReactNode) =>
  href ? (
    <Link href={href} className="flex min-w-0 rounded-xl outline-none focus-visible:ring-2 focus-visible:ring-ring [&>*]:flex-1">
      {node}
    </Link>
  ) : (
    node
  );

/** One resource (CPU or memory) summed over every machine the pool read saw. */
function resourceCard({
  which,
  nodes,
  measure,
  metrics,
  warnAt,
  format,
  capacityText,
}: {
  which: "cpu" | "memory";
  nodes: PoolNode[];
  measure: NodeMeasure | null;
  metrics: boolean;
  warnAt: number;
  format: (n: number) => string;
  /** the probe's capacity figure, shown when the live pool read has not landed */
  capacityText: string | null;
}) {
  const used = measure && measure.used != null && measure.allocatable > 0 ? measure.used / measure.allocatable : null;
  const reserved =
    measure && measure.requested != null && measure.allocatable > 0 ? measure.requested / measure.allocatable : null;
  // live usage is the answer when metrics-server reports it; otherwise what the scheduler has reserved
  const share = used ?? reserved;
  const status = level(share, warnAt);
  const unit = which === "cpu" ? " cores" : "";
  const word =
    share == null
      ? null
      : used != null
        ? status === "error"
          ? "saturated"
          : status === "warn"
            ? "busy"
            : "normal"
        : status === "error"
          ? "nearly full"
          : status === "warn"
            ? "filling up"
            : "room left";

  const shareOf = (n: PoolNode) => {
    const m = n[which];
    if (m.allocatable <= 0) return null;
    const v = used != null ? m.used : m.requested;
    return v == null ? null : v / m.allocatable;
  };
  const busiest = nodes.reduce<{ node: PoolNode; share: number } | null>((best, n) => {
    const s = shareOf(n);
    return s != null && (!best || s > best.share) ? { node: n, share: s } : best;
  }, null);
  const ticks = nodes.map((n) => level(shareOf(n), warnAt));
  const count = (s: Status) => ticks.filter((t) => t === s).length;

  return {
    value: share == null ? "—" : pct(share),
    context: !measure
      ? capacityText ?? "not reported"
      : share == null
        ? "not reported"
        : `${used != null ? "in use" : "reserved"} of ${format(measure.allocatable)}${unit}`,
    badge: word ? { status, label: word } : null,
    detail: busiest ? (
      <StatDetail label="Busiest" aside={`${pct(busiest.share)} ${used != null ? "in use" : "reserved"}`}>
        {busiest.node.name}
      </StatDetail>
    ) : capacityText && measure == null ? (
      <StatDetail label="Capacity">{capacityText}</StatDetail>
    ) : undefined,
    chart: <TickStrip items={ticks} />,
    footer: measure ? (
      <>
        {nodes.length > 0 && (
          <Legend
            items={[
              { status: "ok", label: used != null ? "normal" : "room left", value: count("ok") },
              { status: "warn", label: used != null ? "busy" : "filling up", value: count("warn") },
              { status: "error", label: used != null ? "saturated" : "nearly full", value: count("error") },
            ]}
          />
        )}
        <span className="tabular-nums">
          {measure.requested != null ? `${format(measure.requested)}${unit} reserved` : "reservations not read"}
          {used != null && reserved != null ? ` · ${pct(reserved)}` : ""}
        </span>
        {!metrics && <span>no metrics-server</span>}
      </>
    ) : (
      <span>Machine pools not read yet</span>
    ),
  };
}

function sumMeasure(nodes: PoolNode[], which: "cpu" | "memory"): NodeMeasure | null {
  if (nodes.length === 0) return null;
  let allocatable = 0;
  let requested: number | null = 0;
  let used: number | null = 0;
  for (const n of nodes) {
    const m = n[which];
    allocatable += m.allocatable;
    requested = requested == null || m.requested == null ? null : requested + m.requested;
    used = used == null || m.used == null ? null : used + m.used;
  }
  return { allocatable, requested, used };
}

/**
 * The cluster's headline cards off the latest health probe, with the live machine
 * pool read (when the page has it) for per-machine readiness and CPU/memory against
 * what is allocatable. A failed probe is in the latency history with its counts at
 * zero, so the line dips where the cluster stopped answering — which is what
 * happened, rather than a gap that hides it.
 */
export function ClusterHealthStrip({
  clusterId,
  latest,
  history,
  pools,
}: {
  clusterId?: string;
  latest: ClusterHealth | null | undefined;
  /** newest first, as `GET /k8s/clusters/:id/health` returns it */
  history: ClusterHealth[];
  /** the live node-pool read (`useClusterIssues().pools`) — per-machine state and usage */
  pools?: NodePoolsView;
}) {
  const href = (view: string) => (clusterId ? `/kubernetes/clusters/${clusterId}?view=${view}` : null);
  const cardCls = clusterId ? "transition-colors hover:border-border-strong" : undefined;
  const nodes = (pools?.pools ?? []).flatMap((p) => p.nodes);
  const oldestFirst = [...history].reverse();

  const sentence = !latest
    ? "Not probed yet — run a probe to read nodes, pods and capacity."
    : latest.error
      ? `Last probe failed ${relTime(latest.checkedAt)} ago: ${latest.error}`
      : `${latest.nodeReady} of ${latest.nodeCount} nodes ready, ${latest.podRunning} of ${latest.podCount} pods running` +
        (latest.apiLatencyMs != null ? `, API answering in ${Math.round(latest.apiLatencyMs)}ms` : "") +
        ` — probed ${relTime(latest.checkedAt)} ago.`;

  // ---- nodes
  const nodeTicks: Status[] = nodes.length
    ? nodes.map(nodeState)
    : latest
      ? [
          ...Array.from({ length: latest.nodeReady }, () => "ok" as Status),
          ...Array.from({ length: latest.nodeNotReady }, () => "error" as Status),
        ]
      : [];
  const nodeCount = (s: Status) => nodeTicks.filter((t) => t === s).length;
  const worstNode = nodes.find((n) => !n.ready) ?? nodes.find((n) => n.cordoned) ?? null;
  const nodeBadge: { status: Status; label: string } | null = !latest
    ? null
    : latest.nodeCount === 0 || latest.nodeReady === 0
      ? { status: "error", label: latest.nodeCount === 0 ? "no nodes" : "none ready" }
      : latest.nodeNotReady > 0
        ? { status: "warn", label: `${latest.nodeNotReady} not ready` }
        : { status: "ok", label: "all ready" };

  // ---- pods
  const other = latest ? Math.max(0, latest.podCount - latest.podRunning - latest.podPending - latest.podFailed) : 0;
  const podBadge: { status: Status; label: string } | null = !latest
    ? null
    : latest.podFailed > 0
      ? { status: "error", label: `${latest.podFailed} failed` }
      : latest.podPending > 0
        ? { status: "warn", label: `${latest.podPending} pending` }
        : { status: "ok", label: "all running" };

  // ---- cpu / memory
  const capCores = latest?.capacity.cpuCores;
  const capAlloc = latest?.capacity.cpuAllocatableCores;
  const cpu = resourceCard({
    which: "cpu",
    nodes,
    measure: sumMeasure(nodes, "cpu"),
    metrics: pools?.metrics ?? false,
    warnAt: 0.75,
    format: cores,
    capacityText:
      capCores != null
        ? `${Math.round(capCores)} cores${capAlloc != null ? `, ${capAlloc.toFixed(1)} allocatable` : ""}`
        : null,
  });
  const memory = resourceCard({
    which: "memory",
    nodes,
    measure: sumMeasure(nodes, "memory"),
    metrics: pools?.metrics ?? false,
    warnAt: 0.8,
    format: (n) => formatBytes(n),
    capacityText: latest?.capacity.memoryBytes
      ? `${formatBytes(latest.capacity.memoryBytes)}${
          latest.capacity.memoryAllocatableBytes ? `, ${formatBytes(latest.capacity.memoryAllocatableBytes)} allocatable` : ""
        }`
      : null,
  });

  // ---- api latency
  const latency = latest?.apiLatencyMs ?? null;
  const latencyStatus: Status =
    latency == null ? "neutral" : latency >= LATENCY_ERROR_MS ? "error" : latency >= LATENCY_WARN_MS ? "warn" : "ok";
  const earlier = history.slice(1).map((h) => h.apiLatencyMs).filter((v): v is number => v != null);
  const latencyAvg = earlier.length ? earlier.reduce((a, b) => a + b, 0) / earlier.length : null;
  const failedProbes = history.filter((h) => h.error).length;

  return (
    <div className="space-y-2">
      <p className="text-[13px] text-muted-foreground">{sentence}</p>
      <div className="grid gap-3 sm:grid-cols-2 @5xl:grid-cols-3 @7xl:grid-cols-5">
        {linked(
          href("infrastructure"),
          <StatCard
            className={cardCls}
            icon={<Server />}
            title="Nodes"
            subtitle={nodes.length ? "read live" : "at the last probe"}
            value={latest ? String(latest.nodeReady) : "—"}
            context={latest ? `of ${latest.nodeCount} ready` : "not probed yet"}
            badge={nodeBadge}
            detail={
              worstNode ? (
                <StatDetail label={worstNode.ready ? "Cordoned" : "Not ready"} aside={worstNode.notReadyReason ?? undefined}>
                  {worstNode.name}
                </StatDetail>
              ) : latest && latest.nodeVersions.length ? (
                <StatDetail label="Kubelet" aside={latest.nodeVersions.length > 1 ? "version skew" : undefined}>
                  {latest.nodeVersions.join(", ")}
                </StatDetail>
              ) : undefined
            }
            chart={<TickStrip items={nodeTicks} />}
            footer={
              latest ? (
                <Legend
                  keepZero
                  items={[
                    { status: "ok", label: "ready", value: nodeCount("ok") },
                    { status: "warn", label: "cordoned", value: nodeCount("warn") },
                    { status: "error", label: "not ready", value: nodeCount("error") },
                  ]}
                />
              ) : (
                <span>No nodes read</span>
              )
            }
          />,
        )}

        {linked(
          href("workloads"),
          <StatCard
            className={cardCls}
            icon={<Boxes />}
            title="Pods"
            subtitle="at the last probe"
            value={latest ? String(latest.podRunning) : "—"}
            context={latest ? `of ${latest.podCount} running` : "not probed yet"}
            badge={podBadge}
            detail={
              latest ? (
                <StatDetail label="Spaces" aside={`${latest.podCount} pods`}>
                  {latest.namespaceCount} namespace{latest.namespaceCount === 1 ? "" : "s"}
                </StatDetail>
              ) : undefined
            }
            chart={
              <SegmentBar
                parts={
                  latest
                    ? [
                        { status: "ok", value: latest.podRunning },
                        { status: "warn", value: latest.podPending },
                        { status: "error", value: latest.podFailed },
                        { status: "neutral", value: other },
                      ]
                    : []
                }
              />
            }
            footer={
              latest ? (
                <Legend
                  keepZero
                  items={[
                    { status: "ok", label: "running", value: latest.podRunning },
                    { status: "warn", label: "pending", value: latest.podPending },
                    { status: "error", label: "failed", value: latest.podFailed },
                    { status: "neutral", label: "finished", value: other },
                  ]}
                />
              ) : (
                <span>No pods read</span>
              )
            }
          />,
        )}

        {linked(
          href("infrastructure"),
          <StatCard
            className={cardCls}
            icon={<Cpu />}
            title="CPU"
            subtitle="across every machine"
            value={cpu.value}
            context={cpu.context}
            badge={cpu.badge}
            detail={cpu.detail}
            chart={cpu.chart}
            footer={cpu.footer}
          />,
        )}

        {linked(
          href("infrastructure"),
          <StatCard
            className={cardCls}
            icon={<MemoryStick />}
            title="Memory"
            subtitle="across every machine"
            value={memory.value}
            context={memory.context}
            badge={memory.badge}
            detail={memory.detail}
            chart={memory.chart}
            footer={memory.footer}
          />,
        )}

        <StatCard
          icon={<Gauge />}
          title="API latency"
          subtitle={`last ${history.length} probe${history.length === 1 ? "" : "s"}`}
          value={latency != null ? `${Math.round(latency)}ms` : "—"}
          context={latency == null ? (latest ? "not reported" : "not probed yet") : "now"}
          badge={
            latency == null
              ? null
              : {
                  status: latencyStatus,
                  label: latencyStatus === "error" ? "very slow" : latencyStatus === "warn" ? "slow" : "normal",
                }
          }
          detail={
            latest?.error ? (
              <StatDetail label="Failed" aside={`${relTime(latest.checkedAt)} ago`}>
                {latest.error}
              </StatDetail>
            ) : latency != null && latencyAvg != null ? (
              <StatDetail label="Average" aside={`${signed(latency - latencyAvg, 0)}ms now`}>
                {Math.round(latencyAvg)}ms over the earlier probes
              </StatDetail>
            ) : latest ? (
              <StatDetail label="Checked">{`${relTime(latest.checkedAt)} ago`}</StatDetail>
            ) : undefined
          }
          chart={
            <TrendLine
              values={oldestFirst.map((h) => h.apiLatencyMs)}
              status={latencyStatus === "ok" ? "neutral" : latencyStatus}
            />
          }
          footer={
            latest ? (
              <>
                <Legend
                  keepZero
                  items={[{ status: "error", label: failedProbes === 1 ? "failed probe" : "failed probes", value: failedProbes }]}
                />
                <span className="tabular-nums">checked {relTime(latest.checkedAt)} ago</span>
              </>
            ) : (
              <span>No probes yet</span>
            )
          }
        />
      </div>
    </div>
  );
}
