"use client";

// Cluster detail (PLAN_5 K1, docs/KUBE.md "Cluster page redesign").
//
// Three levels instead of eleven equal tabs. A summary that answers "is this
// cluster okay, and what needs attention"; five task views — Workloads,
// Infrastructure, Traffic, Changes, Issues — that each lead with the answer and
// keep the raw object list under it; and an Advanced drawer holding every
// expert control unchanged: the resource explorer, raw events, app settings,
// shell, access bindings and the operation audit. `?view=` deep-links any of
// them, so an audit link or an issue's "check machine capacity" lands in place.
//
// The raw browsers are still the same two controls (kind, namespace) over the
// same generic table, because that is genuinely all a Kubernetes read view is.

import { Suspense, useEffect, useState } from "react";
import Link from "next/link";
import { useParams, usePathname, useRouter, useSearchParams } from "next/navigation";
import { ArrowLeft, Boxes, ChevronDown, FileCode2, Loader2, Plus, RefreshCw, Wrench } from "lucide-react";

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
import { ResourceTable } from "@/components/k8s/ResourceTable";
import { TrafficPaths } from "@/components/k8s/TrafficPaths";
import {
  ClusterStatusBadge,
  FrameTable,
  Notice,
  relTime,
  useWorkspaceSlug,
} from "@/components/k8s/shared";
import { Eyebrow, Frame, Meta, Panel } from "@/components/ops";
import { ClusterHealthStrip } from "@/components/k8s/ClusterHealthStrip";
import { CapacityForecastList, CapacityForecastPanel, ClusterCostPanel } from "@/components/k8s/ClusterInsights";
import { IssueList, UnreadNotice } from "@/components/k8s/Issues";
import { ADVANCED_VIEWS } from "@/components/k8s/KubernetesNav";
import { OperationHistory } from "@/components/k8s/OperationHistory";
import { PoolCapacity } from "@/components/k8s/PoolCapacity";
import { WorkloadsView } from "@/components/k8s/Workloads";
import { useObjectActions } from "@/components/k8s/object-actions";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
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
  useClusterIssues,
  useClusterStream,
  useK8sNodeMetrics,
  useK8sOverview,
  useK8sResources,
  useProbeCluster,
} from "@/hooks/api/useK8s";
import { isApiError } from "@/lib/api";
import type { ResourceSummary } from "@/lib/api/endpoints/k8s";
import type { CreatableKind } from "@/lib/k8s-manifests";
import { useK8sScope } from "@/lib/k8s-scope";
import { headline } from "@/lib/k8s-workloads";

/** Which kinds each raw browser offers. Cluster-scoped kinds get no namespace control. */
const KINDS = {
  workloads: ["deployments", "statefulsets", "daemonsets", "pods", "jobs", "cronjobs", "replicasets"],
  network: ["services", "ingresses", "networkpolicies", "endpoints"],
  config: [
    "configmaps",
    "secrets",
    "serviceaccounts",
    "horizontalpodautoscalers",
    "poddisruptionbudgets",
    "persistentvolumeclaims",
    "persistentvolumes",
    "storageclasses",
  ],
  nodes: ["nodes"],
  events: ["events"],
};
const ALL_KINDS = [...KINDS.workloads, ...KINDS.network, ...KINDS.config, "nodes", "namespaces", "events", "crds"];

/** The task views, in the order a person diagnosing something walks them. */
const TASK_VIEWS = [
  { view: "summary", label: "Summary" },
  { view: "workloads", label: "Workloads" },
  { view: "infrastructure", label: "Infrastructure" },
  { view: "traffic", label: "Traffic" },
  { view: "changes", label: "Changes" },
  { view: "issues", label: "Issues" },
] as const;
const VIEWS = new Set<string>([...TASK_VIEWS.map((v) => v.view), ...ADVANCED_VIEWS.map((v) => v.view)]);
// the eleven-tab names still resolve, so a bookmark from before lands somewhere sensible
const LEGACY: Record<string, string> = { overview: "summary", nodes: "infrastructure", network: "traffic", storage: "config", helm: "changes", operations: "audit" };

const CLUSTER_SCOPED = new Set(["nodes", "namespaces", "persistentvolumes", "storageclasses", "crds"]);

function ResourceBrowser({
  clusterId,
  kinds,
  namespaces,
  onSelect,
  crumbs,
  initialNamespace = "",
}: {
  clusterId: string;
  kinds: string[];
  namespaces: string[];
  onSelect: (row: ResourceSummary) => void;
  /** workspace / kubernetes / cluster — the kind is appended here */
  crumbs: string[];
  /** the scope bar's namespace — the browser starts where the person already is */
  initialNamespace?: string;
}) {
  const [kind, setKind] = useState(kinds[0]!);
  const [namespace, setNamespace] = useState(initialNamespace);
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
  return (
    <Suspense>
      <ClusterDetail />
    </Suspense>
  );
}

function ClusterDetail() {
  const params = useParams<{ id: string }>();
  const clusterId = params.id;
  const search = useSearchParams();
  const router = useRouter();
  const pathname = usePathname();
  const workspaceSlug = useWorkspaceSlug();
  const { namespace: scopeNs, setCluster } = useK8sScope();

  const rawView = search.get("view") ?? "summary";
  const view = VIEWS.has(LEGACY[rawView] ?? rawView) ? (LEGACY[rawView] ?? rawView) : "summary";
  const setView = (next: string) => {
    const q = new URLSearchParams(search.toString());
    q.set("view", next);
    for (const k of ["ns", "pod", "container"]) if (next !== "shell") q.delete(k);
    router.replace(`${pathname}?${q.toString()}`, { scroll: false });
  };

  // a shell deep link (`?view=shell&ns=&pod=`) prefills the exec target
  const linkedShell = search.get("pod")
    ? {
        namespace: search.get("ns") ?? "",
        pod: search.get("pod")!,
        ...(search.get("container") ? { container: search.get("container")! } : {}),
      }
    : null;
  const [shellTarget, setShellTarget] = useState<{ namespace: string; pod: string; container?: string } | null>(linkedShell);
  // `true` opens the kind picker; a kind opens straight on its form
  const [creating, setCreating] = useState<CreatableKind | boolean>(false);
  // what the apply dialog opens with — blank for "Apply manifest", generated for a wizard
  const [applying, setApplying] = useState<{ manifest: string; namespace?: string; title?: string } | null>(null);

  // the page IS the scope: opening a cluster makes it the cluster every other screen inherits
  useEffect(() => setCluster(clusterId), [clusterId, setCluster]);

  const cluster = useCluster(clusterId);
  const overview = useK8sOverview(clusterId);
  const health = useClusterHealth(clusterId, 20);
  const nodeMetrics = useK8sNodeMetrics(clusterId);
  const probe = useProbeCluster();
  const live = useClusterIssues(clusterId, scopeNs || undefined, {
    enabled: view === "summary" || view === "issues",
  });

  useClusterStream(clusterId);

  const namespaces = (overview.data?.items ?? []).map((n) => n.name);
  const latest = cluster.data?.health;
  const clusterName = cluster.data?.name ?? "cluster";
  const crumbs = [workspaceSlug, "kubernetes", clusterName];
  const head = headline(live.issues);

  // opening a shell from a pod jumps to the console prefilled — the alternative
  // is retyping a namespace and pod name you are already looking at
  const openShell = (target: { namespace: string; pod: string; container?: string }) => {
    setShellTarget(target);
    setView("shell");
  };
  const actions = useObjectActions(clusterId, { onOpenShell: openShell, onNavigateView: setView });
  const openObject = (target: OpenObjectTarget) => actions.openObject(target);
  const openDetail = (row: Pick<ResourceSummary, "kind" | "namespace" | "name">) =>
    actions.openObject({ kind: row.kind, namespace: row.namespace ?? "", name: row.name });

  const advanced = ADVANCED_VIEWS.find((a) => a.view === view);
  const browser = (kinds: string[], key: string) => (
    <ResourceBrowser
      key={key}
      clusterId={clusterId}
      kinds={kinds}
      namespaces={namespaces}
      onSelect={openDetail}
      crumbs={crumbs}
      initialNamespace={scopeNs}
    />
  );

  return (
    <div className="@container w-full space-y-5 p-3 sm:p-4">
      <div className="flex flex-wrap items-end justify-between gap-3 pb-3">
        <div className="min-w-0">
          <Eyebrow>
            <Link href="/kubernetes/infrastructure" className="inline-flex items-center gap-1 hover:text-primary/80">
              <ArrowLeft className="size-3" />
              infrastructure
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
              cluster.data?.lastSeenAt ? `data ${relTime(cluster.data.lastSeenAt)} old` : null,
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

      <div className="flex flex-wrap items-center gap-2">
        <Tabs value={advanced ? null : view} onValueChange={(v) => v && setView(v)}>
          <TabsList>
            {TASK_VIEWS.map((t) => (
              <TabsTrigger key={t.view} value={t.view}>
                {t.label}
                {t.view === "issues" && live.issues.length > 0 && (
                  <span className="ml-1 tabular-nums text-[11px] text-warn">{live.issues.length}</span>
                )}
              </TabsTrigger>
            ))}
          </TabsList>
        </Tabs>
        <DropdownMenu>
          <DropdownMenuTrigger render={<Button variant={advanced ? "secondary" : "outline"} size="sm" className="ml-auto" />}>
            <Wrench className="size-3.5" />
            {advanced ? advanced.label : "Advanced"}
            <ChevronDown className="size-3.5 text-fg-subtle" />
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" className="w-72">
            {ADVANCED_VIEWS.map((item) => {
              const Icon = item.icon;
              return (
                <DropdownMenuItem key={item.view} onClick={() => setView(item.view)} className="items-start gap-2.5 py-2">
                  <Icon className="mt-0.5 size-4 text-fg-subtle" />
                  <span className="min-w-0">
                    <span className="block text-[13px] text-foreground">{item.label}</span>
                    <span className="block text-[11px] text-fg-subtle">{item.hint}</span>
                  </span>
                </DropdownMenuItem>
              );
            })}
          </DropdownMenuContent>
        </DropdownMenu>
      </div>

      {view === "summary" && (
        <div className="space-y-3">
          <Panel>
            <p className="text-[15px] font-semibold text-foreground">
              {live.isLoading ? "Checking this cluster…" : head.tone === "ok" ? "This cluster looks healthy" : head.title.replace("Kubernetes", "This cluster")}
            </p>
            <p className="mt-0.5 text-[13px] text-muted-foreground">
              {live.isLoading ? "Reading workloads, machines and routes." : head.sentence}{" "}
              <span className="text-fg-subtle">Read live{scopeNs ? ` · team space ${scopeNs}` : ""}.</span>
            </p>
          </Panel>

          <ClusterHealthStrip latest={latest} history={health.data?.items ?? []} />

          {latest && latest.nodeVersions.length > 1 && (
            <Notice>Kubelet version skew across nodes: {latest.nodeVersions.join(", ")}</Notice>
          )}
          <UnreadNotice unread={live.unread} />

          <div className="grid gap-3 xl:grid-cols-[3fr_2fr]">
            <Frame
              crumbs={[...crumbs, "needs attention"]}
              right={
                live.issues.length > 5 ? (
                  <Button variant="ghost" size="sm" onClick={() => setView("issues")}>
                    All {live.issues.length} issues
                  </Button>
                ) : null
              }
            >
              <IssueList issues={live.issues} limit={5} onAction={(_, a) => actions.runIssueAction(a)} />
            </Frame>
            <div className="space-y-3">
              <Panel title="Capacity" meta="machine pools">
                <PoolCapacity pools={live.pools} waiting={live.issues.filter((i) => i.category === "capacity").length} />
              </Panel>
              <Panel
                title="Where capacity is heading"
                meta={
                  <button type="button" onClick={() => setView("infrastructure")} className="text-[11px] text-fg-subtle hover:text-foreground">
                    Forecast & cost →
                  </button>
                }
              >
                <CapacityForecastList clusterId={clusterId} compact />
              </Panel>
            </div>
          </div>

          <OperationHistory clusterId={clusterId} crumbs={[...crumbs, "recent changes"]} limit={5} />

          <ClusterSetupPanel
            clusterId={clusterId}
            namespaces={namespaces}
            crumbs={[...crumbs, "setup"]}
            onOpenObject={openObject}
          />

          <ClusterBaseline clusterId={clusterId} crumbs={crumbs} onOpenObject={openObject} />

          <NamespaceTable crumbs={crumbs} overview={overview} />
        </div>
      )}

      {view === "workloads" && (
        <div className="space-y-3">
          <WorkloadsView
            key={scopeNs}
            clusterId={clusterId}
            {...(scopeNs ? { namespace: scopeNs } : {})}
            actions={actions}
            crumbs={crumbs}
          />
          <p className="text-[11px] text-fg-subtle">
            Every pod, ReplicaSet and job as raw objects is under Advanced → Resource explorer.
          </p>
        </div>
      )}

      {view === "infrastructure" && (
        <div className="space-y-3">
          <CapacityForecastPanel clusterId={clusterId} crumbs={crumbs} />
          <ClusterCostPanel clusterId={clusterId} crumbs={crumbs} />
          {/* pools and capacity first: the flat node list below answers "which node", not "is there room" */}
          <NodePools clusterId={clusterId} crumbs={crumbs} onOpenObject={openObject} />
          {browser(KINDS.nodes, "nodes")}
          <ProbeHistory crumbs={crumbs} health={health} />
        </div>
      )}

      {view === "traffic" && (
        <div className="space-y-3">
          {/* the path first: on this view the question is usually "why does it not answer" */}
          <TrafficPaths
            clusterId={clusterId}
            namespaces={namespaces}
            crumbs={crumbs}
            onOpenObject={openObject}
            onCreate={setCreating}
          />
          {browser(KINDS.network, "network")}
        </div>
      )}

      {view === "changes" && (
        <div className="space-y-3">
          <div className="flex flex-wrap gap-2">
            <Button variant="outline" onClick={() => setApplying({ manifest: "" })}>
              <FileCode2 className="mr-2 size-4" />
              Apply an advanced configuration
            </Button>
            <Button onClick={() => setCreating(true)}>
              <Plus className="mr-2 size-4" />
              Create
            </Button>
          </div>
          <HelmReleases clusterId={clusterId} namespaces={namespaces} crumbs={crumbs} onOpenObject={openObject} />
          <OperationHistory clusterId={clusterId} crumbs={[...crumbs, "change history"]} limit={25} />
        </div>
      )}

      {view === "issues" && (
        <div className="space-y-3">
          <UnreadNotice unread={live.unread} />
          <Frame
            crumbs={[...crumbs, "issues"]}
            right={
              <div className="flex items-center gap-2">
                <Meta parts={[`${live.issues.length} open`, scopeNs || "all team spaces", "live"]} />
                <Button variant="ghost" size="icon-sm" onClick={() => live.refetch()} title="Refresh">
                  {live.isFetching ? <Loader2 className="size-3.5 animate-spin" /> : <RefreshCw className="size-3.5" />}
                </Button>
              </div>
            }
          >
            <p className="text-[13px] text-muted-foreground">
              Failed and pending copies, machines under pressure, broken routes and pool capacity, each with what changed,
              the most likely cause and a safe next step.
            </p>
            <IssueList
              issues={live.issues}
              onAction={(_, a) => actions.runIssueAction(a)}
              {...(live.issues[0] ? { defaultOpen: live.issues[0].id } : {})}
            />
          </Frame>
        </div>
      )}

      {view === "explorer" && browser(ALL_KINDS, "explorer")}
      {view === "events" && browser(KINDS.events, "events")}
      {view === "config" && browser(KINDS.config, "config")}

      {view === "audit" && <OperationHistory clusterId={clusterId} crumbs={[...crumbs, "operation audit"]} />}

      {view === "access" && (
        <Frame crumbs={[...crumbs, "access"]}>
          <p className="text-[13px] text-muted-foreground">
            Bindings narrow who may run which verb where. They sit on top of the workspace role, never instead of it — a
            viewer can never be granted write.
          </p>
          <AccessBindings clusterId={clusterId} />
        </Frame>
      )}

      {view === "shell" && (
        <Frame crumbs={[...crumbs, "technical console"]}>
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
      )}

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
      {actions.dialogs}

      {nodeMetrics.data && !nodeMetrics.data.available && (
        <p className="text-[11px] text-fg-subtle">
          metrics-server is not installed on this cluster — CPU and memory usage are unavailable.
        </p>
      )}
    </div>
  );
}

function NamespaceTable({ crumbs, overview }: { crumbs: string[]; overview: ReturnType<typeof useK8sOverview> }) {
  return (
    <Frame
      crumbs={[...crumbs, "team spaces"]}
      right={<Meta parts={[`${overview.data?.items.length ?? 0} namespaces`, "live from the API server"]} />}
    >
      <p className="text-[13px] text-muted-foreground">
        Workload and pod counts per team space (namespace), live from the API server.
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
                  <TableCell className="text-right tabular-nums text-xs text-muted-foreground">{ns.deployments}</TableCell>
                  <TableCell className="text-right tabular-nums text-xs text-muted-foreground">{ns.pods}</TableCell>
                  <TableCell className="text-right tabular-nums text-xs">
                    <span className={ns.unhealthy > 0 ? "text-warn" : "text-muted-foreground"}>{ns.unhealthy}</span>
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
  );
}

function ProbeHistory({ crumbs, health }: { crumbs: string[]; health: ReturnType<typeof useClusterHealth> }) {
  return (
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
                  <TableCell className="pl-4 tabular-nums text-[11px] text-fg-subtle">{relTime(h.checkedAt)} ago</TableCell>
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
  );
}
