"use client";

import type { ReactNode } from "react";
import { Activity, Server, Database, GitBranch } from "lucide-react";
import { useQuery } from "@tanstack/react-query";
import { api } from "@/lib/api";
import { QueryState } from "@/components/api/QueryState";
import { useLayoutStore } from "@/lib/store";
import { useWorkspaceSlug } from "@/lib/auth-store";
import {
  Eyebrow,
  Frame,
  KpiRow,
  KpiTile,
  Panel,
  StatusMix,
  StatusPill,
  statusTone,
  type Status,
} from "@/components/ops";
import { useSourceCrumb } from "@/components/query/DiscoverFrame";

function toRecord(value: unknown): Record<string, unknown> {
  return value && typeof value === "object" ? (value as Record<string, unknown>) : {};
}

function toNumber(value: unknown): number {
  return typeof value === "number" && Number.isFinite(value) ? value : 0;
}

function toStatus(value: unknown): "green" | "yellow" | "red" | "unknown" {
  return value === "green" || value === "yellow" || value === "red" ? value : "unknown";
}

/** A label → value line inside a summary panel. */
function SummaryRow({ icon, label, value }: { icon: ReactNode; label: string; value: number }) {
  return (
    <li className="flex h-9 items-center gap-2.5 text-xs">
      <span className="text-fg-subtle [&_svg]:size-3.5">{icon}</span>
      <span className="text-muted-foreground">{label}</span>
      <span className="ml-auto tabular-nums text-foreground">{value.toLocaleString()}</span>
    </li>
  );
}

export default function ClusterHealthPage() {
  const { selectedSource, selectedSourceType } = useLayoutStore();
  const workspaceSlug = useWorkspaceSlug();
  const sourceName = useSourceCrumb(selectedSource);

  const query = useQuery({
    queryKey: ["es-health", selectedSource],
    queryFn: () => api.query.es.health(selectedSource!),
    enabled: !!selectedSource && selectedSourceType === "elasticsearch",
  });

  const health = toRecord(query.data);
  const status = toStatus(health.status);
  const numberOfNodes = toNumber(health.number_of_nodes);
  const numberOfDataNodes = toNumber(health.number_of_data_nodes);
  const activeShards = toNumber(health.active_shards);
  const activePrimaryShards = toNumber(health.active_primary_shards);
  const unassignedShards = toNumber(health.unassigned_shards);
  const relocatingShards = toNumber(health.relocating_shards);
  const initializingShards = toNumber(health.initializing_shards);

  const tone = statusTone(status);

  const shardSegments: { status: Status; label: string; value: number }[] = [
    { status: "ok", label: "started", value: activeShards },
    { status: "error", label: "unassigned", value: unassignedShards },
    { status: "warn", label: "relocating", value: relocatingShards },
    { status: "info", label: "initializing", value: initializingShards },
  ];

  const replicaShards = Math.max(activeShards - activePrimaryShards, 0);

  return (
    <div className="@container mx-auto w-full max-w-7xl space-y-5 p-4 lg:p-6">
      <div className="pb-3">
        <Eyebrow>data · elasticsearch</Eyebrow>
        <h1 className="mt-1.5 text-2xl font-semibold tracking-tight">Cluster Health</h1>
        <p className="mt-1 text-[13px] text-muted-foreground">Detailed metrics for the current Elasticsearch cluster.</p>
      </div>

      {!selectedSource || selectedSourceType !== "elasticsearch" ? (
        <QueryState
          isLoading={false}
          isEmpty
          emptyIcon={Database}
          emptyTitle="No source selected"
          emptyText="Select an Elasticsearch source from the sidebar"
        >
          {null}
        </QueryState>
      ) : (
        <QueryState
          isLoading={query.isLoading}
          isError={query.isError}
          error={query.error}
          isEmpty={!query.data}
          emptyIcon={Database}
          emptyTitle="No health data"
          emptyText="The cluster returned no health information."
          onRetry={() => query.refetch()}
        >
          <div className="space-y-3">
            <KpiRow>
              <KpiTile
                label="Cluster status"
                status={tone}
                value={<StatusPill status={tone} className="h-6 px-2.5 text-sm">{status}</StatusPill>}
              />
              <KpiTile label="Nodes" value={numberOfNodes} hint={`${numberOfDataNodes} data`} />
              <KpiTile
                label="Active shards"
                status={unassignedShards > 0 ? "error" : undefined}
                value={activeShards}
                hint={`${unassignedShards} unassigned`}
              />
              <KpiTile label="Primary shards" value={activePrimaryShards} hint={`${relocatingShards} relocating`} />
            </KpiRow>

            <Frame
              crumbs={[workspaceSlug, "elasticsearch", sourceName, "health"]}
              right={<StatusPill status={tone}>{status}</StatusPill>}
            >
              <div className="grid gap-3 md:grid-cols-2">
                <Panel title="Shard allocation" meta="current state of cluster shards">
                  <StatusMix segments={shardSegments} />
                </Panel>
                <Panel title="Cluster summary" meta="node and shard distribution">
                  <ul className="-my-1 divide-y divide-border">
                    <SummaryRow icon={<Server />} label="Data nodes" value={numberOfDataNodes} />
                    <SummaryRow icon={<GitBranch />} label="Primary shards" value={activePrimaryShards} />
                    <SummaryRow icon={<Database />} label="Replica shards" value={replicaShards} />
                    <SummaryRow icon={<Activity />} label="Initializing shards" value={initializingShards} />
                  </ul>
                </Panel>
              </div>
            </Frame>
          </div>
        </QueryState>
      )}
    </div>
  );
}
