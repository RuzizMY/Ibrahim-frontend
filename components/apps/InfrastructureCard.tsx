"use client";

// PLAN_6 A6 §20 — the infrastructure summary.
//
// One card over what the K3 fleet views and the agent registry already collect:
// clusters, nodes, utilization, applications, deploys. Every number clicks
// through to the existing depth — this is a front door, not a second dashboard.

import Link from "next/link";
import { Boxes, Layers, Rocket, Server } from "lucide-react";
import { KpiRow, KpiTile, PanelHeader } from "@/components/ops";
import { useInfrastructureSummary } from "@/hooks/api/useApplications";

export function InfrastructureCard() {
  const { data, isLoading } = useInfrastructureSummary();
  // nothing to summarize on a workspace with no infrastructure yet — an empty
  // card of zeros teaches a new user nothing
  if (isLoading || !data) return null;
  if (data.clusters.total === 0 && data.nodes.total === 0 && data.applications.total === 0) return null;

  const pct = (value: number | null): string => (value === null ? "—" : `${value}%`);

  return (
    <section className="space-y-2.5">
      <PanelHeader title="Infrastructure" meta="what everything is running on" className="px-0.5" />
      <KpiRow>
        <Stat
          icon={Layers}
          href="/apps"
          label="Applications"
          value={String(data.applications.total)}
          detail={`${data.applications.healthy} running · ${data.applications.failed} failed`}
          tone={data.applications.failed > 0 ? "warning" : undefined}
        />
        <Stat
          icon={Rocket}
          href="/apps?tab=activity"
          label="Deploys today"
          value={String(data.deployments.last24h)}
          detail={
            data.deployments.failed24h > 0 ? `${data.deployments.failed24h} failed` : "all healthy so far"
          }
          tone={data.deployments.failed24h > 0 ? "warning" : undefined}
        />
        <Stat
          icon={Boxes}
          href="/kubernetes"
          label="Clusters"
          value={`${data.clusters.connected}/${data.clusters.total}`}
          detail={`${data.clusters.nodesReady}/${data.clusters.nodes} nodes · ${data.clusters.pods} pods`}
        />
        <Stat
          icon={Server}
          href="/infrastructure"
          label="Utilization"
          value={pct(data.utilization.cpuPct)}
          detail={`memory ${pct(data.utilization.memoryPct)} · ${data.nodes.online}/${data.nodes.total} agents online`}
        />
      </KpiRow>
    </section>
  );
}

function Stat({
  icon: Icon,
  href,
  label,
  value,
  detail,
  tone,
}: {
  icon: typeof Boxes;
  href: string;
  label: string;
  value: string;
  detail: string;
  tone?: "warning";
}) {
  return (
    <Link
      href={href}
      className="group block rounded-lg transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
    >
      <KpiTile
        className="h-full transition-colors duration-200 group-hover:border-border-strong"
        status={tone === "warning" ? "warn" : undefined}
        label={
          <span className="inline-flex items-center gap-1.5">
            <Icon className="size-3.5" />
            {label}
          </span>
        }
        value={value}
        hint={detail}
      />
    </Link>
  );
}
