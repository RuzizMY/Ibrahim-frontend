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
import { ArrowLeft, Boxes, FileCode2, Loader2, Plus, RefreshCw } from "lucide-react";

import { QueryState } from "@/components/api/QueryState";
import { ExplainWithAssistant } from "@/components/assistant/ExplainWithAssistant";
import { toast } from "@/components/api/toast";
import { AccessBindings } from "@/components/k8s/AccessBindings";
import { ApplyManifestDialog, type OpenObjectTarget } from "@/components/k8s/ApplyManifestDialog";
import { ClusterBaseline } from "@/components/k8s/BlueprintStatus";
import { ClusterSetupPanel } from "@/components/k8s/ClusterSetupPanel";
import { HelmReleases } from "@/components/k8s/HelmReleases";
import { NodePools } from "@/components/k8s/NodePools";
import { CreateResourceDialog } from "@/components/k8s/CreateResourceDialog";
import { ClusterShell } from "@/components/k8s/ClusterShell";
import { ResourceDetailPanel } from "@/components/k8s/ResourceDetailPanel";
import { ResourceTable } from "@/components/k8s/ResourceTable";
import { TrafficPaths } from "@/components/k8s/TrafficPaths";
import {
  ClusterStatusBadge,
  formatBytes,
  FrameTable,
  Notice,
  relTime,
  StatusBadge,
  useWorkspaceSlug,
} from "@/components/k8s/shared";
import { Eyebrow, Frame, KpiRow, KpiTile, Meta } from "@/components/ops";
import { Button } from "@/components/ui/button";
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
import type { CreatableKind } from "@/lib/k8s-manifests";
import { useLayoutStore } from "@/lib/store";

/** Which kinds each tab offers. Cluster-scoped kinds get no namespace control. */
const TAB_KINDS: Record<string, string[]> = {
  workloads: ["deployments", "statefulsets", "daemonsets", "pods", "jobs", "cronjobs", "replicasets"],
  network: ["services", "ingresses", "networkpolicies", "endpoints"],
  storage: ["persistentvolumeclaims", "persistentvolumes", "storageclasses"],
  config: ["configmaps", "secrets", "serviceaccounts", "horizontalpodautoscalers", "poddisruptionbudgets"],
  nodes: ["nodes"],
  events: ["events"],
};

const CLUSTER_SCOPED = new Set(["nodes", "namespaces", "persistentvolumes", "storageclasses", "crds"]);

function ResourceBrowser({
  clusterId,
  kinds,
  namespaces,
  onSelect,
  crumbs,
}: {
  clusterId: string;
  kinds: string[];
  namespaces: string[];
  onSelect: (row: ResourceSummary) => void;
  /** workspace / kubernetes / cluster — the kind is appended here */
  crumbs: string[];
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
    <Frame
      crumbs={[...crumbs, kind]}
      right={<Meta parts={[`${items.length} objects`, namespace || (clusterScoped ? "cluster-scoped" : "all namespaces")]} />}
    >
      <div className="flex flex-wrap items-end gap-3">
        <div className="w-52 space-y-1">
          <Label className="text-[11px] font-normal text-fg-subtle">Kind</Label>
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
            <Label className="text-[11px] font-normal text-fg-subtle">Namespace</Label>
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
          <Label className="text-[11px] font-normal text-fg-subtle">Label selector</Label>
          <Input
            value={labelSelector}
            onChange={(e) => setLabelSelector(e.target.value)}
            placeholder="app=payments"
            className="h-8 font-mono text-xs"
          />
        </div>

        <Button variant="ghost" size="icon-sm" onClick={() => resources.refetch()} title="Refresh">
          {resources.isFetching ? (
            <Loader2 className="size-3.5 animate-spin" />
          ) : (
            <RefreshCw className="size-3.5" />
          )}
        </Button>
      </div>

      <FrameTable>
        <ResourceTable
          kind={kind}
          items={items}
          isLoading={resources.isLoading}
          isError={resources.isError}
          error={resources.error}
          showNamespace={!clusterScoped && !namespace}
          onSelect={onSelect}
        />
      </FrameTable>
    </Frame>
  );
}

export default function ClusterDetailPage() {
  const params = useParams<{ id: string }>();
  const clusterId = params.id;
  const { setRightPanel } = useLayoutStore();
  const workspaceSlug = useWorkspaceSlug();
  const [tab, setTab] = useState("overview");
  const [shellTarget, setShellTarget] = useState<{ namespace: string; pod: string; container?: string } | null>(null);
  // `true` opens the kind picker; a kind opens straight on its form
  const [creating, setCreating] = useState<CreatableKind | boolean>(false);
  // what the apply dialog opens with — blank for "Apply manifest", generated for a wizard
  const [applying, setApplying] = useState<{ manifest: string; namespace?: string; title?: string } | null>(null);

  const cluster = useCluster(clusterId);
  const overview = useK8sOverview(clusterId);
  const health = useClusterHealth(clusterId, 20);
  const nodeMetrics = useK8sNodeMetrics(clusterId);
  const operations = useK8sOperations({ clusterId, limit: 100 });
  const probe = useProbeCluster();

  useClusterStream(clusterId);

  const namespaces = (overview.data?.items ?? []).map((n) => n.name);
  const latest = cluster.data?.health;
  const clusterName = cluster.data?.name ?? "cluster";
  const crumbs = [workspaceSlug, "kubernetes", clusterName];

  // opening a shell from a pod jumps to the Shell tab prefilled — the alternative
  // is retyping a namespace and pod name you are already looking at
  const openShell = (target: { namespace: string; pod: string; container?: string }) => {
    setShellTarget(target);
    setTab("shell");
  };

  const openObject = (target: OpenObjectTarget) =>
    openDetail({ kind: target.kind, namespace: target.namespace || null, name: target.name });

  const openDetail = (row: Pick<ResourceSummary, "kind" | "namespace" | "name">) => {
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
    <div className="@container mx-auto w-full max-w-7xl space-y-5 p-4 lg:p-6">
      <div className="flex flex-wrap items-end justify-between gap-3 pb-3">
        <div className="min-w-0">
          <Eyebrow>
            <Link href="/kubernetes" className="inline-flex items-center gap-1 hover:text-primary/80">
              <ArrowLeft className="size-3" />
              kubernetes
            </Link>
            <span className="text-fg-subtle">· cluster</span>
          </Eyebrow>
          <div className="mt-1.5 flex items-center gap-2.5">
            <h1 className="min-w-0 truncate text-2xl font-semibold tracking-tight">{cluster.data?.name ?? "Cluster"}</h1>
            {cluster.data && <ClusterStatusBadge status={cluster.data.status} />}
          </div>
          <Meta
            className="mt-1 block text-[13px] text-muted-foreground"
            parts={[
              cluster.data?.distribution,
              cluster.data?.provider,
              cluster.data?.region,
              cluster.data?.version,
            ]}
          />
        </div>
        <div className="flex flex-wrap items-center gap-2 md:shrink-0">
          {/* PLAN_9 N7 — read-only by construction: the cluster drawer can list objects
              and read events, and has no operation to run */}
          <ExplainWithAssistant
            scope={{ kind: "cluster", id: clusterId, label: cluster.data?.name ?? "Cluster" }}
            seed="What is unhealthy in this cluster?"
          />
          <Button variant="outline" onClick={() => setApplying({ manifest: "" })}>
            <FileCode2 className="mr-2 size-4" />
            Apply manifest
          </Button>
          <Button onClick={() => setCreating(true)}>
            <Plus className="mr-2 size-4" />
            Create
          </Button>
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
              <Loader2 className="mr-2 size-4 animate-spin" />
            ) : (
              <RefreshCw className="mr-2 size-4" />
            )}
            Probe
          </Button>
        </div>
      </div>

      {cluster.data?.lastError && <Notice tone="error">{cluster.data.lastError}</Notice>}

      <Tabs value={tab} onValueChange={(v) => setTab(v ?? "overview")}>
        <TabsList>
          <TabsTrigger value="overview">Overview</TabsTrigger>
          <TabsTrigger value="workloads">Workloads</TabsTrigger>
          <TabsTrigger value="nodes">Nodes</TabsTrigger>
          <TabsTrigger value="network">Network</TabsTrigger>
          <TabsTrigger value="storage">Storage</TabsTrigger>
          <TabsTrigger value="config">Config</TabsTrigger>
          <TabsTrigger value="helm">Helm</TabsTrigger>
          <TabsTrigger value="events">Events</TabsTrigger>
          <TabsTrigger value="operations">Operations</TabsTrigger>
          <TabsTrigger value="shell">Shell</TabsTrigger>
          <TabsTrigger value="access">Access</TabsTrigger>
        </TabsList>

        <TabsContent value="overview" className="space-y-3 pt-3">
          <KpiRow>
            <KpiTile
              label="Nodes ready"
              status={latest ? (latest.nodeReady < latest.nodeCount ? "warn" : "ok") : undefined}
              value={latest ? latest.nodeReady : "—"}
              unit={latest ? `/ ${latest.nodeCount}` : undefined}
              hint={latest?.nodeVersions.join(", ")}
            />
            <KpiTile
              label="Pods"
              status={latest ? (latest.podFailed > 0 ? "error" : latest.podPending > 0 ? "warn" : "ok") : undefined}
              value={latest?.podCount ?? "—"}
              hint={
                latest
                  ? `${latest.podRunning} running · ${latest.podPending} pending · ${latest.podFailed} failed`
                  : undefined
              }
            />
            <KpiTile
              label="Capacity"
              value={latest ? Math.round(latest.capacity.cpuCores ?? 0) : "—"}
              unit={latest ? "cores" : undefined}
              hint={formatBytes(latest?.capacity.memoryBytes)}
            />
            <KpiTile
              label="API latency"
              value={latest?.apiLatencyMs != null ? Math.round(latest.apiLatencyMs) : "—"}
              unit={latest?.apiLatencyMs != null ? "ms" : undefined}
              hint={latest ? `checked ${relTime(latest.checkedAt)} ago` : undefined}
            />
          </KpiRow>

          {latest && latest.nodeVersions.length > 1 && (
            <Notice>Kubelet version skew across nodes: {latest.nodeVersions.join(", ")}</Notice>
          )}

          <ClusterSetupPanel
            clusterId={clusterId}
            namespaces={namespaces}
            crumbs={[...crumbs, "setup"]}
            onOpenObject={openObject}
          />

          <ClusterBaseline clusterId={clusterId} crumbs={crumbs} onOpenObject={openObject} />

          <Frame
            crumbs={[...crumbs, "namespaces"]}
            right={<Meta parts={[`${overview.data?.items.length ?? 0} namespaces`, "live from the API server"]} />}
          >
            <p className="text-[13px] text-muted-foreground">
              Workload and pod counts per namespace, live from the API server.
            </p>
            <QueryState
              isLoading={overview.isLoading}
              isError={overview.isError}
              error={overview.error}
              isEmpty={(overview.data?.items.length ?? 0) === 0}
              emptyIcon={Boxes}
              emptyTitle="No namespaces visible"
              emptyText="The credential may not be allowed to list namespaces."
            >
              <FrameTable>
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead className="pl-4">namespace</TableHead>
                      <TableHead>phase</TableHead>
                      <TableHead className="text-right">deployments</TableHead>
                      <TableHead className="text-right">pods</TableHead>
                      <TableHead className="text-right">unhealthy</TableHead>
                      <TableHead className="pr-4 text-right">age</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {(overview.data?.items ?? []).map((ns) => (
                      <TableRow key={ns.name}>
                        <TableCell className="pl-4 text-xs text-foreground">{ns.name}</TableCell>
                        <TableCell className="text-xs text-muted-foreground">{ns.phase ?? "—"}</TableCell>
                        <TableCell className="text-right tabular-nums text-xs text-muted-foreground">
                          {ns.deployments}
                        </TableCell>
                        <TableCell className="text-right tabular-nums text-xs text-muted-foreground">{ns.pods}</TableCell>
                        <TableCell className="text-right tabular-nums text-xs">
                          <span className={ns.unhealthy > 0 ? "text-warn" : "text-muted-foreground"}>
                            {ns.unhealthy}
                          </span>
                        </TableCell>
                        <TableCell className="pr-4 text-right tabular-nums text-[11px] text-fg-subtle">
                          {relTime(ns.createdAt)}
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </FrameTable>
            </QueryState>
          </Frame>

          <Frame crumbs={[...crumbs, "probe history"]} right={<Meta parts={["newest first"]} />}>
            <p className="text-[13px] text-muted-foreground">A failed probe is recorded, not skipped.</p>
            <QueryState
              isLoading={health.isLoading}
              isError={health.isError}
              error={health.error}
              isEmpty={(health.data?.items.length ?? 0) === 0}
              emptyTitle="No probes yet"
            >
              <FrameTable>
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead className="pl-4">when</TableHead>
                      <TableHead>status</TableHead>
                      <TableHead className="text-right">nodes</TableHead>
                      <TableHead className="text-right">pods</TableHead>
                      <TableHead className="text-right">latency</TableHead>
                      <TableHead className="pr-4">error</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {(health.data?.items ?? []).map((h) => (
                      <TableRow key={h.id}>
                        <TableCell className="pl-4 tabular-nums text-[11px] text-fg-subtle">
                          {relTime(h.checkedAt)} ago
                        </TableCell>
                        <TableCell>
                          <ClusterStatusBadge status={h.status} fixed />
                        </TableCell>
                        <TableCell className="text-right tabular-nums text-xs text-muted-foreground">
                          {h.nodeReady}/{h.nodeCount}
                        </TableCell>
                        <TableCell className="text-right tabular-nums text-xs text-muted-foreground">{h.podCount}</TableCell>
                        <TableCell className="text-right tabular-nums text-xs text-muted-foreground">
                          {h.apiLatencyMs != null ? `${Math.round(h.apiLatencyMs)} ms` : "—"}
                        </TableCell>
                        <TableCell className="max-w-xs truncate pr-4 text-[11px] text-error">{h.error ?? ""}</TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </FrameTable>
            </QueryState>
          </Frame>
        </TabsContent>

        {Object.entries(TAB_KINDS).map(([key, kinds]) => (
          <TabsContent key={key} value={key} className="space-y-3 pt-3">
            {/* the path first: on this tab the question is usually "why does it not answer" */}
            {key === "network" && (
              <TrafficPaths
                clusterId={clusterId}
                namespaces={namespaces}
                crumbs={crumbs}
                onOpenObject={openObject}
                onCreate={setCreating}
              />
            )}
            {/* pools and capacity first: the flat node list below answers "which node", not "is there room" */}
            {key === "nodes" && <NodePools clusterId={clusterId} crumbs={crumbs} onOpenObject={openObject} />}
            <ResourceBrowser
              clusterId={clusterId}
              kinds={kinds}
              namespaces={namespaces}
              onSelect={openDetail}
              crumbs={crumbs}
            />
          </TabsContent>
        ))}

        <TabsContent value="helm" className="pt-3">
          <HelmReleases
            clusterId={clusterId}
            namespaces={namespaces}
            crumbs={crumbs}
            onOpenObject={openObject}
          />
        </TabsContent>

        <TabsContent value="operations" className="pt-3">
          <Frame
            crumbs={[...crumbs, "operations"]}
            right={<Meta parts={[`${operations.data?.items.length ?? 0} recorded`]} />}
          >
            <p className="text-[13px] text-muted-foreground">
              Every mutating verb run against this cluster, successful or not. Also mirrored into the workspace audit
              log.
            </p>
            <QueryState
              isLoading={operations.isLoading}
              isError={operations.isError}
              error={operations.error}
              isEmpty={(operations.data?.items.length ?? 0) === 0}
              emptyTitle="No operations yet"
              emptyText="Restart, scale, drain and the other verbs land here as they run."
            >
              <FrameTable>
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead className="pl-4">when</TableHead>
                      <TableHead>verb</TableHead>
                      <TableHead>object</TableHead>
                      <TableHead>actor</TableHead>
                      <TableHead>status</TableHead>
                      <TableHead className="text-right">took</TableHead>
                      <TableHead className="pr-4">error</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {(operations.data?.items ?? []).map((op) => (
                      <TableRow key={op.id}>
                        <TableCell className="pl-4 tabular-nums text-[11px] text-fg-subtle">
                          {relTime(op.createdAt)} ago
                        </TableCell>
                        <TableCell className="text-xs text-foreground">{op.verb}</TableCell>
                        <TableCell className="text-xs text-muted-foreground">
                          {op.kind}/{op.name}
                          {op.namespace ? <span className="text-fg-subtle"> · {op.namespace}</span> : ""}
                        </TableCell>
                        <TableCell className="text-xs text-muted-foreground">{op.actorType}</TableCell>
                        <TableCell>
                          <StatusBadge status={op.status === "ok" ? "Complete" : "Failed"} fixed />
                        </TableCell>
                        <TableCell className="text-right tabular-nums text-xs text-muted-foreground">
                          {op.durationMs != null ? `${op.durationMs} ms` : "—"}
                        </TableCell>
                        <TableCell className="max-w-xs truncate pr-4 text-[11px] text-error" title={op.error ?? ""}>
                          {op.error ?? ""}
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </FrameTable>
            </QueryState>
          </Frame>
        </TabsContent>

        <TabsContent value="access" className="pt-3">
          <Frame crumbs={[...crumbs, "access"]}>
            <p className="text-[13px] text-muted-foreground">
              Bindings narrow who may run which verb where. They sit on top of the workspace role, never instead of it
              — a viewer can never be granted write.
            </p>
            <AccessBindings clusterId={clusterId} />
          </Frame>
        </TabsContent>

        <TabsContent value="shell" className="pt-3">
          <Frame crumbs={[...crumbs, "shell"]}>
            <p className="text-[13px] text-muted-foreground">
              A pod exec, or a server-side kubectl interpreter whose every mutating command is permission-checked and
              logged. Type <code className="font-mono text-xs text-foreground">help</code> for the command set.
            </p>
            <ClusterShell
              key={shellTarget ? `${shellTarget.namespace}/${shellTarget.pod}` : "default"}
              clusterId={clusterId}
              namespaces={namespaces}
              {...(shellTarget ? { initial: shellTarget } : {})}
            />
          </Frame>
        </TabsContent>
      </Tabs>

      <CreateResourceDialog
        open={creating !== false}
        onClose={() => setCreating(false)}
        namespaces={namespaces}
        clusterId={clusterId}
        {...(typeof creating === "string" ? { initialKind: creating } : {})}
        onPreview={(manifest, namespace) => {
          setCreating(false);
          setApplying({ manifest, ...(namespace ? { namespace } : {}), title: "Review and create" });
        }}
      />
      <ApplyManifestDialog
        clusterId={clusterId}
        open={applying !== null}
        onClose={() => setApplying(null)}
        initialManifest={applying?.manifest ?? ""}
        namespaces={namespaces}
        onOpenObject={(target) => {
          setApplying(null);
          openObject(target);
        }}
        {...(applying?.namespace ? { defaultNamespace: applying.namespace } : {})}
        {...(applying?.title ? { title: applying.title } : {})}
      />

      {nodeMetrics.data && !nodeMetrics.data.available && (
        <p className="text-[11px] text-fg-subtle">
          metrics-server is not installed on this cluster — CPU and memory usage are unavailable.
        </p>
      )}
    </div>
  );
}
