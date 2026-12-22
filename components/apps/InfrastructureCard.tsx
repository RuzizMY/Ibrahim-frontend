"use client";

// PLAN_6 A6 §20 — the infrastructure summary.
//
// One strip over what the K3 fleet views and the agent registry already collect:
// clusters, nodes, utilization, applications, deploys. Every number clicks
// through to the existing depth — this is a front door, not a second dashboard.

import { Boxes, Layers, Rocket, Server } from "lucide-react";
import { HealthStrip, type HealthTone } from "@/components/ops";
import { useInfrastructureSummary } from "@/hooks/api/useApplications";

export function InfrastructureCard() {
  const { data, isLoading } = useInfrastructureSummary();
  // nothing to summarize on a workspace with no infrastructure yet — an empty
  // card of zeros teaches a new user nothing
  if (isLoading || !data) return null;
  if (data.clusters.total === 0 && data.nodes.total === 0 && data.applications.total === 0) return null;

  const pct = (value: number | null): string => (value === null ? "—" : `${value}%`);

  // Each value is coloured by what it says. "neutral" is the quiet answer —
  // nothing deployed, nothing connected, nothing reporting — which is not "ok".
  const { applications: apps, deployments: deploys, clusters, nodes, utilization } = data;
  const appsTone: HealthTone = apps.failed > 0 ? "error" : apps.deploying > 0 ? "info" : apps.total > 0 ? "ok" : "neutral";
  const deploysTone: HealthTone = deploys.failed24h > 0 ? "warn" : deploys.last24h > 0 ? "ok" : "neutral";
  const clustersTone: HealthTone =
    clusters.total === 0 ? "neutral" : clusters.connected < clusters.total ? "warn" : "ok";
  const peak = Math.max(utilization.cpuPct ?? -1, utilization.memoryPct ?? -1);
  const utilTone: HealthTone = peak < 0 ? "neutral" : peak >= 90 ? "error" : peak >= 75 ? "warn" : "ok";

  const problems = [
    apps.failed > 0 && `${apps.failed} ${apps.failed === 1 ? "application" : "applications"} failed`,
    deploys.failed24h > 0 && `${deploys.failed24h} failed ${deploys.failed24h === 1 ? "deploy" : "deploys"} today`,
    clusters.connected < clusters.total && `${clusters.total - clusters.connected} cluster unreachable`,
    nodes.offline > 0 && `${nodes.offline} agents offline`,
  ].filter(Boolean) as string[];

  return (
    <HealthStrip
      title="Infrastructure"
      meta="what everything is running on"
      sentence={problems.length ? `Needs a look: ${problems.join(" · ")}.` : "Everything this workspace runs on is reporting healthy."}
      cells={[
        {
          icon: <Layers />,
          href: "/apps",
          label: "Applications",
          value: apps.total,
          tone: appsTone,
          chip: apps.failed > 0 ? `${apps.failed} failed` : `${apps.healthy} running`,
          note:
            apps.failed > 0
              ? `${apps.healthy} running · ${apps.neverDeployed} not deployed`
              : `${apps.deploying} deploying · ${apps.neverDeployed} not deployed`,
        },
        {
          icon: <Rocket />,
          href: "/apps?tab=activity",
          label: "Deploys today",
          value: deploys.last24h,
          tone: deploysTone,
          chip: deploys.failed24h > 0 ? `${deploys.failed24h} failed` : deploys.last24h > 0 ? "all healthy" : null,
          note: deploys.last24h > 0 ? "in the last 24 hours" : "nothing shipped in 24 hours",
        },
        {
          icon: <Boxes />,
          href: "/kubernetes",
          label: "Clusters",
          value: clusters.connected,
          unit: `/ ${clusters.total}`,
          tone: clustersTone,
          chip: clusters.total > 0 ? `${clusters.nodesReady}/${clusters.nodes} nodes` : null,
          chipTone: clusters.nodesReady < clusters.nodes ? "warn" : "neutral",
          note: clusters.total > 0 ? `${clusters.pods} pods` : "none connected",
        },
        {
          icon: <Server />,
          href: "/infrastructure",
          label: "Utilization",
          value: pct(utilization.cpuPct),
          unit: utilization.cpuPct != null ? "cpu" : undefined,
          tone: utilTone,
          chip: `memory ${pct(utilization.memoryPct)}`,
          chipTone: (utilization.memoryPct ?? 0) >= 90 ? "error" : (utilization.memoryPct ?? 0) >= 75 ? "warn" : "neutral",
          note: `${nodes.online}/${nodes.total} agents online`,
        },
      ]}
    />
  );
}
