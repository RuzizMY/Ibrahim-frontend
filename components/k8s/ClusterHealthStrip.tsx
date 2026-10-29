"use client";

import { useMemo } from "react";
import { Boxes, Cpu, Gauge, Server } from "lucide-react";

import { formatBytes, relTime } from "@/components/k8s/shared";
import { HealthStrip, signed, thinSpark, type HealthTone } from "@/components/ops";
import type { ClusterHealth } from "@/lib/api/endpoints/k8s";

/** API server round-trip: past these the cluster is slow to answer anybody, us included. */
const LATENCY_WARN_MS = 300;
const LATENCY_ERROR_MS = 1000;

/**
 * The cluster's four headline numbers off the latest health probe, each with the
 * probe history behind it as a sparkline. A failed probe is in the history with
 * its counts at zero, so the line dips where the cluster stopped answering —
 * which is what happened, rather than a gap that hides it.
 */
export function ClusterHealthStrip({
  latest,
  history,
}: {
  latest: ClusterHealth | null | undefined;
  /** newest first, as `GET /k8s/clusters/:id/health` returns it */
  history: ClusterHealth[];
}) {
  const sparks = useMemo(() => {
    const oldestFirst = [...history].reverse();
    return {
      nodes: thinSpark(oldestFirst.map((h) => h.nodeReady)),
      pods: thinSpark(oldestFirst.map((h) => h.podRunning)),
      cpu: thinSpark(oldestFirst.map((h) => h.capacity.cpuCores ?? null)),
      latency: thinSpark(oldestFirst.map((h) => h.apiLatencyMs)),
    };
  }, [history]);

  if (!latest) {
    return (
      <HealthStrip
        title="Cluster health"
        sentence="Not probed yet — run a probe to read nodes, pods and capacity."
        cells={[
          { icon: <Server />, label: "Nodes ready", value: "—" },
          { icon: <Boxes />, label: "Pods", value: "—" },
          { icon: <Cpu />, label: "Capacity", value: "—" },
          { icon: <Gauge />, label: "API latency", value: "—" },
        ]}
      />
    );
  }

  const nodeTone: HealthTone =
    latest.nodeCount === 0 || latest.nodeReady === 0 ? "error" : latest.nodeReady < latest.nodeCount ? "warn" : "ok";
  const podTone: HealthTone = latest.podFailed > 0 ? "error" : latest.podPending > 0 ? "warn" : "ok";

  const latency = latest.apiLatencyMs;
  const latencyTone: HealthTone =
    latency == null ? "neutral" : latency >= LATENCY_ERROR_MS ? "error" : latency >= LATENCY_WARN_MS ? "warn" : "ok";
  const earlier = history.slice(1).map((h) => h.apiLatencyMs).filter((v): v is number => v != null);
  const latencyAvg = earlier.length ? earlier.reduce((a, b) => a + b, 0) / earlier.length : null;

  const cores = latest.capacity.cpuCores;
  const allocatable = latest.capacity.cpuAllocatableCores;

  const sentence = latest.error
    ? `Last probe failed ${relTime(latest.checkedAt)} ago: ${latest.error}`
    : `${latest.nodeReady} of ${latest.nodeCount} nodes ready, ${latest.podRunning} of ${latest.podCount} pods running` +
      (latency != null ? `, API answering in ${Math.round(latency)}ms` : "") +
      ` — probed ${relTime(latest.checkedAt)} ago.`;

  return (
    <HealthStrip
      title="Cluster health"
      sentence={sentence}
      cells={[
        {
          icon: <Server />,
          label: "Nodes ready",
          value: latest.nodeReady,
          unit: `/ ${latest.nodeCount}`,
          tone: nodeTone,
          spark: sparks.nodes,
          chip: latest.nodeNotReady > 0 ? `${latest.nodeNotReady} not ready` : "all ready",
          note: latest.nodeVersions.length > 1 ? "kubelet version skew" : latest.nodeVersions[0],
        },
        {
          icon: <Boxes />,
          label: "Pods",
          value: latest.podCount,
          tone: podTone,
          spark: sparks.pods,
          chip:
            latest.podFailed > 0
              ? `${latest.podFailed} failed`
              : latest.podPending > 0
                ? `${latest.podPending} pending`
                : `${latest.podRunning} running`,
          note: `${latest.podRunning} running · ${latest.podPending} pending · ${latest.namespaceCount} namespaces`,
        },
        {
          icon: <Cpu />,
          label: "Capacity",
          value: cores != null ? Math.round(cores) : "—",
          unit: cores != null ? "cores" : undefined,
          tone: "info",
          spark: sparks.cpu,
          chip: allocatable != null ? `${allocatable.toFixed(1)} allocatable` : null,
          chipTone: "neutral",
          note: `${formatBytes(latest.capacity.memoryBytes)} memory`,
        },
        {
          icon: <Gauge />,
          label: "API latency",
          value: latency != null ? Math.round(latency) : "—",
          unit: latency != null ? "ms" : undefined,
          tone: latencyTone,
          spark: sparks.latency,
          chip: latency != null && latencyAvg != null ? `${signed(latency - latencyAvg, 0)}ms` : null,
          chipTone: latency != null && latencyAvg != null && latency > latencyAvg * 1.5 ? "warn" : "neutral",
          note: latencyAvg != null ? "vs the earlier probes" : `checked ${relTime(latest.checkedAt)} ago`,
        },
      ]}
    />
  );
}
