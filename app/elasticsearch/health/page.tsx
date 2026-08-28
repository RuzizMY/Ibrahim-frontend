"use client";

import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Activity, Server, Database, GitBranch } from "lucide-react";
import { PieChart, Pie, Cell, ResponsiveContainer, Tooltip as RechartsTooltip } from "recharts";
import { useQuery } from "@tanstack/react-query";
import { api } from "@/lib/api";
import { QueryState } from "@/components/api/QueryState";
import { useLayoutStore } from "@/lib/store";

function toRecord(value: unknown): Record<string, unknown> {
  return value && typeof value === "object" ? (value as Record<string, unknown>) : {};
}

function toNumber(value: unknown): number {
  return typeof value === "number" && Number.isFinite(value) ? value : 0;
}

function toStatus(value: unknown): "green" | "yellow" | "red" | "unknown" {
  return value === "green" || value === "yellow" || value === "red" ? value : "unknown";
}

const STATUS_STYLES: Record<string, { text: string; color: string }> = {
  green: { text: "Green", color: "text-emerald-500" },
  yellow: { text: "Yellow", color: "text-amber-500" },
  red: { text: "Red", color: "text-destructive" },
  unknown: { text: "Unknown", color: "text-muted-foreground" },
};

export default function ClusterHealthPage() {
  const { selectedSource, selectedSourceType } = useLayoutStore();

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

  const statusStyle = STATUS_STYLES[status] ?? STATUS_STYLES.unknown;

  const shardData = [
    { name: "Started", value: activeShards, color: "var(--emerald-500)" },
    { name: "Unassigned", value: unassignedShards, color: "var(--destructive)" },
    { name: "Relocating", value: relocatingShards, color: "var(--amber-500)" },
    { name: "Initializing", value: initializingShards, color: "var(--blue-500)" },
  ].filter((entry) => entry.value > 0);

  const replicaShards = Math.max(activeShards - activePrimaryShards, 0);

  return (
    <div className="p-6 space-y-6">
      <div className="flex flex-col gap-2">
        <h1 className="text-3xl font-bold tracking-tight">Cluster Health</h1>
        <p className="text-muted-foreground">Detailed metrics for the current Elasticsearch cluster.</p>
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
          <div className="space-y-6">
            <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-4">
              <Card>
                <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
                  <CardTitle className="text-sm font-medium">Status</CardTitle>
                  <Activity className={`h-4 w-4 ${statusStyle.color}`} />
                </CardHeader>
                <CardContent>
                  <div className={`text-2xl font-bold ${statusStyle.color}`}>{statusStyle.text}</div>
                  <p className="text-xs text-muted-foreground">Cluster status</p>
                </CardContent>
              </Card>
              <Card>
                <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
                  <CardTitle className="text-sm font-medium">Nodes</CardTitle>
                  <Server className="h-4 w-4 text-muted-foreground" />
                </CardHeader>
                <CardContent>
                  <div className="text-2xl font-bold">{numberOfNodes}</div>
                  <p className="text-xs text-muted-foreground">{numberOfDataNodes} data</p>
                </CardContent>
              </Card>
              <Card>
                <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
                  <CardTitle className="text-sm font-medium">Active Shards</CardTitle>
                  <Database className="h-4 w-4 text-muted-foreground" />
                </CardHeader>
                <CardContent>
                  <div className="text-2xl font-bold">{activeShards}</div>
                  <p className="text-xs text-muted-foreground">{unassignedShards} unassigned</p>
                </CardContent>
              </Card>
              <Card>
                <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
                  <CardTitle className="text-sm font-medium">Primary Shards</CardTitle>
                  <GitBranch className="h-4 w-4 text-muted-foreground" />
                </CardHeader>
                <CardContent>
                  <div className="text-2xl font-bold">{activePrimaryShards}</div>
                  <p className="text-xs text-muted-foreground">{relocatingShards} relocating</p>
                </CardContent>
              </Card>
            </div>

            <div className="grid gap-4 md:grid-cols-2">
              <Card>
                <CardHeader>
                  <CardTitle>Shard Allocation</CardTitle>
                  <CardDescription>Current state of cluster shards.</CardDescription>
                </CardHeader>
                <CardContent className="flex justify-center">
                  <div className="h-[250px] w-full max-w-[300px]">
                    <ResponsiveContainer width="100%" height="100%">
                      <PieChart>
                        <Pie
                          data={shardData}
                          cx="50%"
                          cy="50%"
                          innerRadius={60}
                          outerRadius={80}
                          paddingAngle={5}
                          dataKey="value"
                        >
                          {shardData.map((entry, index) => (
                            <Cell key={`cell-${index}`} fill={entry.color} />
                          ))}
                        </Pie>
                        <RechartsTooltip
                          contentStyle={{ backgroundColor: "var(--card)", borderColor: "var(--border)", borderRadius: "8px" }}
                          itemStyle={{ color: "var(--foreground)" }}
                        />
                      </PieChart>
                    </ResponsiveContainer>
                  </div>
                </CardContent>
              </Card>

              <Card>
                <CardHeader>
                  <CardTitle>Cluster Summary</CardTitle>
                  <CardDescription>Node and shard distribution.</CardDescription>
                </CardHeader>
                <CardContent>
                  <div className="space-y-4">
                    <div className="flex items-center justify-between">
                      <div className="flex items-center gap-2">
                        <Server className="h-4 w-4 text-muted-foreground" />
                        <span className="text-sm font-medium">Data nodes</span>
                      </div>
                      <span className="text-sm">{numberOfDataNodes}</span>
                    </div>
                    <div className="flex items-center justify-between">
                      <div className="flex items-center gap-2">
                        <GitBranch className="h-4 w-4 text-muted-foreground" />
                        <span className="text-sm font-medium">Primary shards</span>
                      </div>
                      <span className="text-sm">{activePrimaryShards}</span>
                    </div>
                    <div className="flex items-center justify-between">
                      <div className="flex items-center gap-2">
                        <Database className="h-4 w-4 text-muted-foreground" />
                        <span className="text-sm font-medium">Replica shards</span>
                      </div>
                      <span className="text-sm">{replicaShards}</span>
                    </div>
                    <div className="flex items-center justify-between">
                      <div className="flex items-center gap-2">
                        <Activity className="h-4 w-4 text-muted-foreground" />
                        <span className="text-sm font-medium">Initializing shards</span>
                      </div>
                      <span className="text-sm">{initializingShards}</span>
                    </div>
                  </div>
                </CardContent>
              </Card>
            </div>
          </div>
        </QueryState>
      )}
    </div>
  );
}
