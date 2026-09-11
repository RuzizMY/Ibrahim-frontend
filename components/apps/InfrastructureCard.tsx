"use client";

// PLAN_6 A6 §20 — the infrastructure summary.
//
// One card over what the K3 fleet views and the agent registry already collect:
// clusters, nodes, utilization, applications, deploys. Every number clicks
// through to the existing depth — this is a front door, not a second dashboard.

import Link from "next/link";
import { Boxes, Layers, Rocket, Server } from "lucide-react";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { useInfrastructureSummary } from "@/hooks/api/useApplications";
import { cn } from "@/lib/utils";

export function InfrastructureCard() {
  const { data, isLoading } = useInfrastructureSummary();
  // nothing to summarize on a workspace with no infrastructure yet — an empty
  // card of zeros teaches a new user nothing
  if (isLoading || !data) return null;
  if (data.clusters.total === 0 && data.nodes.total === 0 && data.applications.total === 0) return null;

  const pct = (value: number | null): string => (value === null ? "—" : `${value}%`);

  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-sm">Infrastructure</CardTitle>
        <CardDescription>What everything is running on</CardDescription>
      </CardHeader>
      <CardContent className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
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
      </CardContent>
    </Card>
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
      className="rounded-lg border border-border/60 p-3 transition-colors hover:border-primary/50"
    >
      <div className="flex items-center gap-2 text-xs text-muted-foreground">
        <Icon className="h-3.5 w-3.5" />
        {label}
      </div>
      <p className={cn("mt-1 text-xl font-semibold tabular-nums", tone === "warning" && "text-amber-500")}>
        {value}
      </p>
      <p className="text-xs text-muted-foreground">{detail}</p>
    </Link>
  );
}
