"use client";

// Cluster detail (PLAN_5 K1) — cluster → namespace → workload → pod → container.
//
// Each tab is the same two controls (kind, namespace) over the same generic table,
// because that is genuinely all a Kubernetes read view is. Clicking a row opens the
// detail drawer, which is where events and logs live — the drill-down ends at a
// container's last exit reason, which is the point of the whole phase.

import { useState } from "react";
import Link from "next/link";
import { useParams } from "next/navigation";
import { ArrowLeft, Boxes, Loader2, RefreshCw } from "lucide-react";

import { QueryState } from "@/components/api/QueryState";
import { ExplainWithAssistant } from "@/components/assistant/ExplainWithAssistant";
import { toast } from "@/components/api/toast";
import { AccessBindings } from "@/components/k8s/AccessBindings";
import { ClusterShell } from "@/components/k8s/ClusterShell";
import { ResourceDetailPanel } from "@/components/k8s/ResourceDetailPanel";
import { ResourceTable } from "@/components/k8s/ResourceTable";
import { ClusterStatusBadge, formatBytes, relTime, StatusBadge } from "@/components/k8s/shared";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import {
  useCluster,
  useClusterHealth,
  useClusterStream,
  useK8sNodeMetrics,
  useK8sOperations,
  useK8sOverview,
  useK8sResources,
  useProbeCluster,
} from "@/hooks/api/useK8s";
import { isApiError } from "@/lib/api";
import type { ResourceSummary } from "@/lib/api/endpoints/k8s";
import { useLayoutStore } from "@/lib/store";

/** Which kinds each tab offers. Cluster-scoped kinds get no namespace control. */
const TAB_KINDS: Record<string, string[]> = {
  workloads: ["deployments", "statefulsets", "daemonsets", "pods", "jobs", "cronjobs", "replicasets"],
  network: ["services", "ingresses", "endpoints"],
  storage: ["persistentvolumeclaims", "persistentvolumes", "storageclasses"],
  config: ["configmaps", "secrets", "serviceaccounts", "horizontalpodautoscalers", "poddisruptionbudgets"],
  nodes: ["nodes"],
  events: ["events"],
};

const CLUSTER_SCOPED = new Set(["nodes", "namespaces", "persistentvolumes", "storageclasses", "crds"]);

function Stat({ label, value, hint }: { label: string; value: string | number; hint?: string }) {
  return (
    <div className="rounded-lg border border-border/60 p-3">
      <p className="text-xs text-muted-foreground">{label}</p>
      <p className="text-lg font-semibold tabular-nums">{value}</p>
      {hint && <p className="text-xs text-muted-foreground">{hint}</p>}
    </div>
  );
}

function ResourceBrowser({
  clusterId,
  kinds,
  namespaces,
  onSelect,
}: {
  clusterId: string;
  kinds: string[];
  namespaces: string[];
  onSelect: (row: ResourceSummary) => void;
}) {
  const [kind, setKind] = useState(kinds[0]!);
  const [namespace, setNamespace] = useState("");
  const [labelSelector, setLabelSelector] = useState("");

  const clusterScoped = CLUSTER_SCOPED.has(kind);
  const query = {
    ...(clusterScoped || !namespace ? {} : { namespace }),
    ...(labelSelector ? { labelSelector } : {}),
    limit: 500,
  };
  const resources = useK8sResources(clusterId, kind, query);
  const items = resources.data?.items ?? [];

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-end gap-3">
        <div className="w-52 space-y-1">
          <Label className="text-xs text-muted-foreground">Kind</Label>
          <Select
            value={kind}
            onValueChange={(v) => {
              setKind(v ?? kind);
              setLabelSelector("");
            }}
          >
            <SelectTrigger size="sm">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {kinds.map((k) => (
                <SelectItem key={k} value={k}>
                  {k}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>

        {!clusterScoped && (
          <div className="w-52 space-y-1">
            <Label className="text-xs text-muted-foreground">Namespace</Label>
            <Select value={namespace} onValueChange={(v) => setNamespace(v ?? "")}>
              <SelectTrigger size="sm">
                <SelectValue placeholder="All namespaces" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="">All namespaces</SelectItem>
                {namespaces.map((ns) => (
                  <SelectItem key={ns} value={ns}>
                    {ns}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
        )}

        <div className="w-64 space-y-1">
          <Label className="text-xs text-muted-foreground">Label selector</Label>
          <Input
            value={labelSelector}
            onChange={(e) => setLabelSelector(e.target.value)}
            placeholder="app=payments"
            className="h-8 font-mono text-xs"
          />
        </div>

        <Button variant="ghost" size="icon" onClick={() => resources.refetch()} title="Refresh">
          {resources.isFetching ? (
            <Loader2 className="h-4 w-4 animate-spin" />
          ) : (
            <RefreshCw className="h-4 w-4" />
          )}
        </Button>

        <span className="ml-auto text-xs text-muted-foreground tabular-nums">{items.length} objects</span>
      </div>

      <ResourceTable
        kind={kind}
        items={items}
        isLoading={resources.isLoading}
        isError={resources.isError}
        error={resources.error}
        showNamespace={!clusterScoped && !namespace}
        onSelect={onSelect}
      />
    </div>
  );
}

export default function ClusterDetailPage() {
  const params = useParams<{ id: string }>();
  const clusterId = params.id;
  const { setRightPanel } = useLayoutStore();
  const [tab, setTab] = useState("overview");
  const [shellTarget, setShellTarget] = useState<{ namespace: string; pod: string; container?: string } | null>(null);

  const cluster = useCluster(clusterId);
  const overview = useK8sOverview(clusterId);
  const health = useClusterHealth(clusterId, 20);
  const nodeMetrics = useK8sNodeMetrics(clusterId);
  const operations = useK8sOperations({ clusterId, limit: 100 });
  const probe = useProbeCluster();

  useClusterStream(clusterId);

  const namespaces = (overview.data?.items ?? []).map((n) => n.name);
  const latest = cluster.data?.health;

  // opening a shell from a pod jumps to the Shell tab prefilled — the alternative
  // is retyping a namespace and pod name you are already looking at
  const openShell = (target: { namespace: string; pod: string; container?: string }) => {
    setShellTarget(target);
    setTab("shell");
  };

  const openDetail = (row: ResourceSummary) => {
    setRightPanel(
      `${row.kind.replace(/s$/, "")} · ${row.name}`,
      <ResourceDetailPanel
        clusterId={clusterId}
        kind={row.kind}
        namespace={row.namespace ?? ""}
        name={row.name}
        onOpenShell={openShell}
        onNavigate={(next) =>
          setRightPanel(
            `${next.kind.replace(/s$/, "")} · ${next.name}`,
            <ResourceDetailPanel
              clusterId={clusterId}
              kind={next.kind}
              namespace={next.namespace}
              name={next.name}
              onOpenShell={openShell}
            />,
          )
        }
      />,
    );
  };

  return (
    <div className="p-6 space-y-6">
      <div className="flex items-start justify-between gap-4">
        <div className="space-y-1">
          <Link
            href="/kubernetes"
            className="inline-flex items-center gap-1 text-xs text-muted-foreground hover:text-foreground"
          >
            <ArrowLeft className="h-3 w-3" />
            All clusters
          </Link>
          <div className="flex items-center gap-2">
            <h1 className="text-xl font-semibold">{cluster.data?.name ?? "Cluster"}</h1>
            {cluster.data && <ClusterStatusBadge status={cluster.data.status} />}
          </div>
          <p className="text-sm text-muted-foreground">
            {cluster.data?.distribution} · {cluster.data?.provider}
            {cluster.data?.region ? ` · ${cluster.data.region}` : ""}
            {cluster.data?.version ? ` · ${cluster.data.version}` : ""}
          </p>
        </div>
        <div className="flex shrink-0 items-center gap-2">
        {/* PLAN_9 N7 — read-only by construction: the cluster drawer can list objects
            and read events, and has no operation to run */}
        <ExplainWithAssistant
          scope={{ kind: "cluster", id: clusterId, label: cluster.data?.name ?? "Cluster" }}
          seed="What is unhealthy in this cluster?"
        />
        <Button
          variant="outline"
          onClick={async () => {
            try {
              await probe.mutateAsync(clusterId);
              toast.success("Health refreshed");
            } catch (err) {
              toast.error(isApiError(err) ? err.message : "Probe failed");
            }
          }}
          disabled={probe.isPending}
        >
          {probe.isPending ? (
            <Loader2 className="mr-2 h-4 w-4 animate-spin" />
          ) : (
            <RefreshCw className="mr-2 h-4 w-4" />
          )}
          Probe
        </Button>
        </div>
      </div>

      {cluster.data?.lastError && (
        <div className="rounded-lg border border-destructive/40 bg-destructive/10 p-3 text-sm text-destructive">
          {cluster.data.lastError}
        </div>
      )}

      <Tabs value={tab} onValueChange={(v) => setTab(v ?? "overview")}>
        <TabsList>
          <TabsTrigger value="overview">Overview</TabsTrigger>
          <TabsTrigger value="workloads">Workloads</TabsTrigger>
          <TabsTrigger value="nodes">Nodes</TabsTrigger>
          <TabsTrigger value="network">Network</TabsTrigger>
          <TabsTrigger value="storage">Storage</TabsTrigger>
          <TabsTrigger value="config">Config</TabsTrigger>
          <TabsTrigger value="events">Events</TabsTrigger>
          <TabsTrigger value="operations">Operations</TabsTrigger>
          <TabsTrigger value="shell">Shell</TabsTrigger>
          <TabsTrigger value="access">Access</TabsTrigger>
        </TabsList>

        <TabsContent value="overview" className="space-y-4 pt-4">
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <Stat
              label="Nodes ready"
              value={latest ? `${latest.nodeReady}/${latest.nodeCount}` : "—"}
              hint={latest?.nodeVersions.join(", ")}
            />
            <Stat
              label="Pods"
              value={latest?.podCount ?? "—"}
              hint={
                latest
                  ? `${latest.podRunning} running · ${latest.podPending} pending · ${latest.podFailed} failed`
                  : undefined
              }
            />
            <Stat
              label="Capacity"
              value={latest ? `${Math.round(latest.capacity.cpuCores ?? 0)} cores` : "—"}
              hint={formatBytes(latest?.capacity.memoryBytes)}
            />
            <Stat
              label="API latency"
              value={latest?.apiLatencyMs != null ? `${Math.round(latest.apiLatencyMs)} ms` : "—"}
              hint={latest ? `checked ${relTime(latest.checkedAt)} ago` : undefined}
            />
          </div>

          {latest && latest.nodeVersions.length > 1 && (
            <div className="rounded-lg border border-amber-500/40 bg-amber-500/10 p-3 text-sm text-amber-500">
              Kubelet version skew across nodes: {latest.nodeVersions.join(", ")}
            </div>
          )}

          <Card>
            <CardHeader>
              <CardTitle>Namespaces</CardTitle>
              <CardDescription>Workload and pod counts per namespace, live from the API server.</CardDescription>
            </CardHeader>
            <CardContent>
              <QueryState
                isLoading={overview.isLoading}
                isError={overview.isError}
                error={overview.error}
                isEmpty={(overview.data?.items.length ?? 0) === 0}
                emptyIcon={Boxes}
                emptyTitle="No namespaces visible"
                emptyText="The credential may not be allowed to list namespaces."
              >
                <div className="overflow-x-auto">
                  <Table>
                    <TableHeader>
                      <TableRow>
                        <TableHead>Namespace</TableHead>
                        <TableHead>Phase</TableHead>
                        <TableHead>Deployments</TableHead>
                        <TableHead>Pods</TableHead>
                        <TableHead>Unhealthy</TableHead>
                        <TableHead className="text-right">Age</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {(overview.data?.items ?? []).map((ns) => (
                        <TableRow key={ns.name}>
                          <TableCell className="font-medium">{ns.name}</TableCell>
                          <TableCell className="text-muted-foreground">{ns.phase ?? "—"}</TableCell>
                          <TableCell className="tabular-nums">{ns.deployments}</TableCell>
                          <TableCell className="tabular-nums">{ns.pods}</TableCell>
                          <TableCell className="tabular-nums">
                            <span className={ns.unhealthy > 0 ? "text-amber-500" : "text-muted-foreground"}>
                              {ns.unhealthy}
                            </span>
                          </TableCell>
                          <TableCell className="text-right text-muted-foreground tabular-nums">
                            {relTime(ns.createdAt)}
                          </TableCell>
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                </div>
              </QueryState>
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle>Probe history</CardTitle>
              <CardDescription>Newest first. A failed probe is recorded, not skipped.</CardDescription>
            </CardHeader>
            <CardContent>
              <QueryState
                isLoading={health.isLoading}
                isError={health.isError}
                error={health.error}
                isEmpty={(health.data?.items.length ?? 0) === 0}
                emptyTitle="No probes yet"
              >
                <div className="overflow-x-auto">
                  <Table>
                    <TableHeader>
                      <TableRow>
                        <TableHead>When</TableHead>
                        <TableHead>Status</TableHead>
                        <TableHead>Nodes</TableHead>
                        <TableHead>Pods</TableHead>
                        <TableHead>Latency</TableHead>
                        <TableHead>Error</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {(health.data?.items ?? []).map((h) => (
                        <TableRow key={h.id}>
                          <TableCell className="text-muted-foreground tabular-nums">
                            {relTime(h.checkedAt)} ago
                          </TableCell>
                          <TableCell>
                            <ClusterStatusBadge status={h.status} />
                          </TableCell>
                          <TableCell className="tabular-nums">
                            {h.nodeReady}/{h.nodeCount}
                          </TableCell>
                          <TableCell className="tabular-nums">{h.podCount}</TableCell>
                          <TableCell className="tabular-nums">
                            {h.apiLatencyMs != null ? `${Math.round(h.apiLatencyMs)} ms` : "—"}
                          </TableCell>
                          <TableCell className="max-w-xs truncate text-xs text-destructive">{h.error ?? ""}</TableCell>
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                </div>
              </QueryState>
            </CardContent>
          </Card>
        </TabsContent>

        {Object.entries(TAB_KINDS).map(([key, kinds]) => (
          <TabsContent key={key} value={key} className="pt-4">
            <ResourceBrowser
              clusterId={clusterId}
              kinds={kinds}
              namespaces={namespaces}
              onSelect={openDetail}
            />
          </TabsContent>
        ))}

        <TabsContent value="operations" className="pt-4">
          <Card>
            <CardHeader>
              <CardTitle>Operations</CardTitle>
              <CardDescription>
                Every mutating verb run against this cluster, successful or not. Also mirrored into the workspace audit
                log.
              </CardDescription>
            </CardHeader>
            <CardContent>
              <QueryState
                isLoading={operations.isLoading}
                isError={operations.isError}
                error={operations.error}
                isEmpty={(operations.data?.items.length ?? 0) === 0}
                emptyTitle="No operations yet"
                emptyText="Restart, scale, drain and the other verbs land here as they run."
              >
                <div className="overflow-x-auto">
                  <Table>
                    <TableHeader>
                      <TableRow>
                        <TableHead>When</TableHead>
                        <TableHead>Verb</TableHead>
                        <TableHead>Object</TableHead>
                        <TableHead>Actor</TableHead>
                        <TableHead>Status</TableHead>
                        <TableHead>Took</TableHead>
                        <TableHead>Error</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {(operations.data?.items ?? []).map((op) => (
                        <TableRow key={op.id}>
                          <TableCell className="text-muted-foreground tabular-nums">
                            {relTime(op.createdAt)} ago
                          </TableCell>
                          <TableCell className="font-medium">{op.verb}</TableCell>
                          <TableCell className="font-mono text-xs">
                            {op.kind}/{op.name}
                            {op.namespace ? ` · ${op.namespace}` : ""}
                          </TableCell>
                          <TableCell className="text-muted-foreground">{op.actorType}</TableCell>
                          <TableCell>
                            <StatusBadge status={op.status === "ok" ? "Complete" : "Failed"} />
                          </TableCell>
                          <TableCell className="tabular-nums text-muted-foreground">
                            {op.durationMs != null ? `${op.durationMs} ms` : "—"}
                          </TableCell>
                          <TableCell className="max-w-xs truncate text-xs text-destructive" title={op.error ?? ""}>
                            {op.error ?? ""}
                          </TableCell>
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                </div>
              </QueryState>
            </CardContent>
          </Card>
        </TabsContent>

        <TabsContent value="access" className="pt-4">
          <Card>
            <CardHeader>
              <CardTitle>Access</CardTitle>
              <CardDescription>
                Bindings narrow who may run which verb where. They sit on top of the workspace role, never instead of
                it — a viewer can never be granted write.
              </CardDescription>
            </CardHeader>
            <CardContent>
              <AccessBindings clusterId={clusterId} />
            </CardContent>
          </Card>
        </TabsContent>

        <TabsContent value="shell" className="pt-4">
          <Card>
            <CardHeader>
              <CardTitle>Shell</CardTitle>
              <CardDescription>
                A pod exec, or a server-side kubectl interpreter whose every mutating command is permission-checked and
                logged. Type <span className="font-mono">help</span> for the command set.
              </CardDescription>
            </CardHeader>
            <CardContent>
              <ClusterShell
                key={shellTarget ? `${shellTarget.namespace}/${shellTarget.pod}` : "default"}
                clusterId={clusterId}
                namespaces={namespaces}
                {...(shellTarget ? { initial: shellTarget } : {})}
              />
            </CardContent>
          </Card>
        </TabsContent>
      </Tabs>

      {nodeMetrics.data && !nodeMetrics.data.available && (
        <p className="text-xs text-muted-foreground">
          metrics-server is not installed on this cluster — CPU and memory usage are unavailable.
        </p>
      )}
    </div>
  );
}
