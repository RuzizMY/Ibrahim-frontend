"use client";

// Kubernetes fleet dashboard (PLAN_5 K0 · K3).
//
// Every number on this page comes from the backend's cached health snapshots and
// resource cache — the page never fans out to N API servers. That is what keeps
// it honest at 100 clusters, and it is also why freshness is shown rather than
// assumed: a stale cluster is called out instead of quietly averaged in.

import { useMemo, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Activity, Boxes, Columns3, Loader2, Plus, RefreshCw, Search, Trash2 } from "lucide-react";

import { QueryState } from "@/components/api/QueryState";
import { toast } from "@/components/api/toast";
import { BulkActionBar } from "@/components/k8s/BulkActionBar";
import { ConnectClusterDialog } from "@/components/k8s/ConnectClusterDialog";
import { FleetIngressRoutes } from "@/components/k8s/FleetIngressRoutes";
import { K8sAlertRules } from "@/components/k8s/K8sAlertRules";
import {
  ClusterStatusBadge,
  FrameTable,
  Notice,
  StatusBadge,
  formatBytes,
  relTime,
  useWorkspaceSlug,
} from "@/components/k8s/shared";
import { Eyebrow, Frame, KpiRow, KpiTile, Meta, Panel, Pill } from "@/components/ops";
import { Button } from "@/components/ui/button";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import {
  useClusters,
  useDeleteCluster,
  useK8sFleet,
  useProbeCluster,
  useTestCluster,
} from "@/hooks/api/useK8s";
import { isApiError } from "@/lib/api";
import type { Cluster, FleetSummary } from "@/lib/api/endpoints/k8s";

/** Where the credential comes from — the one thing that is not obvious from the name. */
function ConnectionBadge({ cluster }: { cluster: Cluster }) {
  const label =
    cluster.connectionMode === "deploy_target"
      ? "adopted"
      : cluster.connectionMode === "cloud_eks"
        ? "eks · iam"
        : cluster.connectionMode === "cloud_doks"
          ? "doks · token"
          : "kubeconfig";
  return <Pill className="px-2 py-0 text-[11px]">{label}</Pill>;
}

/** A distribution bar: proportion first, exact counts on hover. */
function Distribution({
  rows,
  emptyText,
}: {
  rows: Array<{ key: string; count: number }>;
  emptyText: string;
}) {
  const total = rows.reduce((n, r) => n + r.count, 0);
  if (total === 0) return <p className="text-xs text-fg-subtle">{emptyText}</p>;
  return (
    <div className="space-y-2.5">
      {rows.map((row) => (
        <div key={row.key} title={`${row.key}: ${row.count}`}>
          <div className="flex items-baseline justify-between gap-2 text-xs">
            <span className="truncate text-muted-foreground">{row.key}</span>
            <span className="tabular-nums text-[11px] text-fg-subtle">{row.count}</span>
          </div>
          <div className="mt-1.5 h-1.5 w-full overflow-hidden rounded-full bg-elev-3">
            <div
              className="h-full rounded-full bg-primary/70 transition-[width] duration-700 ease-out-expo"
              style={{ width: `${Math.max(3, (row.count / total) * 100)}%` }}
            />
          </div>
        </div>
      ))}
    </div>
  );
}

/** The two conditions that make the rest of the page less trustworthy, stated up front. */
function FreshnessNotice({ fleet }: { fleet: FleetSummary }) {
  const stale = fleet.clusters.stale;
  const skew = fleet.versionSkew;
  if (stale.length === 0 && skew.length === 0) return null;
  return (
    <div className="space-y-1.5">
      {stale.length > 0 && (
        <Notice>
          <span className="font-medium">
            {stale.length} cluster{stale.length === 1 ? "" : "s"} not probed recently
          </span>{" "}
          <span className="text-muted-foreground">
            — their numbers below are the last ones we got: {stale.map((c) => c.name).join(", ")}
          </span>
        </Notice>
      )}
      {skew.length > 0 && (
        <Notice>
          <span className="font-medium">Kubelet version skew</span>{" "}
          <span className="text-muted-foreground">
            — {skew.map((c) => `${c.name} (${c.versions.join(", ")})`).join("; ")}
          </span>
        </Notice>
      )}
    </div>
  );
}

export default function KubernetesPage() {
  const router = useRouter();
  const workspaceSlug = useWorkspaceSlug();
  const [connectOpen, setConnectOpen] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [selected, setSelected] = useState<string[]>([]);

  const clusters = useClusters();
  const fleet = useK8sFleet();
  const test = useTestCluster();
  const probe = useProbeCluster();
  const remove = useDeleteCluster();

  const items = useMemo(() => clusters.data?.items ?? [], [clusters.data]);
  const summary = fleet.data;

  const toggle = (id: string) =>
    setSelected((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));
  const allSelected = items.length > 0 && selected.length === items.length;

  const runTest = async (cluster: Cluster) => {
    setBusyId(cluster.id);
    try {
      const res = await test.mutateAsync(cluster.id);
      if (res.ok) toast.success(res.message);
      else toast.error(res.message);
    } finally {
      setBusyId(null);
    }
  };

  const runProbe = async (cluster: Cluster) => {
    setBusyId(cluster.id);
    try {
      await probe.mutateAsync(cluster.id);
    } catch (err) {
      toast.error(isApiError(err) ? err.message : "Probe failed");
    } finally {
      setBusyId(null);
    }
  };

  const runDelete = async (cluster: Cluster) => {
    // deleting the cluster never touches an adopted deploy target's credential —
    // say so, because the two look like the same thing from here
    const extra = cluster.deployTargetId
      ? "\n\nThe linked deploy target and its kubeconfig are left untouched."
      : "";
    if (!window.confirm(`Remove ${cluster.name} from the registry?${extra}`)) return;
    try {
      await remove.mutateAsync(cluster.id);
      setSelected((prev) => prev.filter((id) => id !== cluster.id));
      toast.success(`Removed ${cluster.name}`);
    } catch (err) {
      toast.error(isApiError(err) ? err.message : "Delete failed");
    }
  };

  const clusterStatus = summary
    ? summary.clusters.error > 0
      ? "error"
      : summary.clusters.degraded > 0
        ? "warn"
        : "ok"
    : "neutral";
  const nodeStatus = summary ? (summary.nodes.notReady > 0 ? "warn" : "ok") : "neutral";
  const podStatus = summary ? (summary.pods.failed > 0 ? "error" : summary.pods.pending > 0 ? "warn" : "ok") : "neutral";

  return (
    <div className="@container mx-auto w-full max-w-7xl space-y-5 p-4 lg:p-6">
      <div className="flex flex-wrap items-end justify-between gap-3 pb-3">
        <div className="min-w-0">
          <Eyebrow>platform · kubernetes</Eyebrow>
          <h1 className="mt-1.5 text-2xl font-semibold tracking-tight">Kubernetes</h1>
          <p className="mt-1 max-w-2xl text-[13px] text-muted-foreground">
            Every cluster this workspace manages. Read from the platform&apos;s own health and resource cache — no
            cluster is contacted to render this page.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button variant="outline" render={<Link href="/kubernetes/search" />}>
            <Search className="mr-2 size-4" />
            Search
          </Button>
          <Button
            variant="outline"
            disabled={selected.length < 2}
            title={selected.length < 2 ? "Select at least two clusters" : undefined}
            onClick={() => router.push(`/kubernetes/compare?${selected.map((id) => `clusterId=${id}`).join("&")}`)}
          >
            <Columns3 className="mr-2 size-4" />
            Compare
          </Button>
          {/* the one brand CTA on this screen */}
          <Button className="cta" onClick={() => setConnectOpen(true)}>
            <Plus className="mr-2 size-4" />
            Connect cluster
          </Button>
        </div>
      </div>

      <KpiRow className="lg:grid-cols-5">
        <KpiTile
          label="Clusters"
          status={clusterStatus}
          value={summary?.clusters.total ?? items.length}
          hint={
            summary
              ? `${summary.clusters.connected} healthy · ${summary.clusters.degraded} degraded · ${summary.clusters.error} error`
              : undefined
          }
        />
        <KpiTile
          label="Nodes"
          status={nodeStatus}
          value={summary?.nodes.total ?? 0}
          hint={summary ? `${summary.nodes.ready} ready · ${summary.nodes.notReady} not ready` : undefined}
        />
        <KpiTile
          label="Pods"
          status={podStatus}
          value={summary?.pods.total ?? 0}
          hint={summary ? `${summary.pods.pending} pending · ${summary.pods.failed} failed` : undefined}
        />
        <KpiTile
          label="Capacity"
          value={Math.round(summary?.capacity.cpuCores ?? 0)}
          unit="cores"
          hint={formatBytes(summary?.capacity.memoryBytes)}
        />
        <KpiTile
          label="Indexed objects"
          value={summary?.cache.objects ?? 0}
          hint={summary?.cache.newestSeenAt ? `synced ${relTime(summary.cache.newestSeenAt)} ago` : "never synced"}
        />
      </KpiRow>

      {summary && <FreshnessNotice fleet={summary} />}

      <BulkActionBar selected={selected} onClear={() => setSelected([])} totalVisible={items.length} />

      <Frame
        crumbs={[workspaceSlug, "kubernetes", "clusters"]}
        right={<Meta parts={[`${items.length} cluster${items.length === 1 ? "" : "s"}`, selected.length ? `${selected.length} selected` : null]} />}
      >
        <p className="text-[13px] text-muted-foreground">
          Health is refreshed on a backend schedule; Probe re-runs it now. Tick clusters to act on several at once.
        </p>
        <QueryState
          isLoading={clusters.isLoading}
          isError={clusters.isError}
          error={clusters.error}
          isEmpty={items.length === 0}
          emptyIcon={Boxes}
          emptyTitle="No clusters connected"
          emptyText="Adopt a Kubernetes deploy target, paste a kubeconfig, or import one from a cloud account."
        >
          <FrameTable>
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead className="w-8 pl-4">
                    <input
                      type="checkbox"
                      aria-label="Select every cluster"
                      className="accent-primary"
                      checked={allSelected}
                      onChange={() => setSelected(allSelected ? [] : items.map((c) => c.id))}
                    />
                  </TableHead>
                  <TableHead>name</TableHead>
                  <TableHead>status</TableHead>
                  <TableHead>version</TableHead>
                  <TableHead className="text-right">nodes</TableHead>
                  <TableHead className="text-right">pods</TableHead>
                  <TableHead>provider</TableHead>
                  <TableHead>source</TableHead>
                  <TableHead>last seen</TableHead>
                  <TableHead className="pr-4 text-right">actions</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {items.map((cluster) => (
                  <TableRow
                    key={cluster.id}
                    className="cursor-pointer"
                    onClick={() => router.push(`/kubernetes/clusters/${cluster.id}`)}
                  >
                    <TableCell className="pl-4" onClick={(e) => e.stopPropagation()}>
                      <input
                        type="checkbox"
                        aria-label={`Select ${cluster.name}`}
                        className="accent-primary"
                        checked={selected.includes(cluster.id)}
                        onChange={() => toggle(cluster.id)}
                      />
                    </TableCell>
                    <TableCell className="text-xs">
                      <Link href={`/kubernetes/clusters/${cluster.id}`} className="text-foreground hover:text-primary">
                        {cluster.name}
                      </Link>
                      {cluster.lastError && (
                        <p className="max-w-xs truncate text-[11px] text-error" title={cluster.lastError}>
                          {cluster.lastError}
                        </p>
                      )}
                    </TableCell>
                    <TableCell>
                      <ClusterStatusBadge status={cluster.status} fixed />
                    </TableCell>
                    <TableCell className="tabular-nums text-xs text-muted-foreground">{cluster.version ?? "—"}</TableCell>
                    <TableCell className="text-right tabular-nums text-xs text-muted-foreground">
                      {cluster.health ? `${cluster.health.nodeReady}/${cluster.health.nodeCount}` : "—"}
                    </TableCell>
                    <TableCell className="text-right tabular-nums text-xs text-muted-foreground">
                      {cluster.health?.podCount ?? "—"}
                    </TableCell>
                    <TableCell className="text-xs text-muted-foreground">
                      {cluster.provider}
                      {cluster.region ? <span className="text-fg-subtle"> · {cluster.region}</span> : ""}
                    </TableCell>
                    <TableCell>
                      <ConnectionBadge cluster={cluster} />
                    </TableCell>
                    <TableCell className="tabular-nums text-[11px] text-fg-subtle">
                      {cluster.lastSeenAt ? `${relTime(cluster.lastSeenAt)} ago` : "never"}
                    </TableCell>
                    <TableCell className="pr-4 text-right" onClick={(e) => e.stopPropagation()}>
                      <div className="flex justify-end gap-0.5">
                        <Button
                          variant="ghost"
                          size="sm"
                          disabled={busyId === cluster.id}
                          onClick={() => runTest(cluster)}
                        >
                          Test
                        </Button>
                        <Button
                          variant="ghost"
                          size="icon-sm"
                          disabled={busyId === cluster.id}
                          onClick={() => runProbe(cluster)}
                          title="Probe now"
                        >
                          {busyId === cluster.id ? (
                            <Loader2 className="size-3.5 animate-spin" />
                          ) : (
                            <RefreshCw className="size-3.5" />
                          )}
                        </Button>
                        <Button
                          variant="ghost"
                          size="icon-sm"
                          className="hover:bg-error/12 hover:text-error"
                          onClick={() => runDelete(cluster)}
                          title="Remove from registry"
                        >
                          <Trash2 className="size-3.5" />
                        </Button>
                      </div>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </FrameTable>
        </QueryState>
      </Frame>

      <FleetIngressRoutes />

      <Frame crumbs={[workspaceSlug, "kubernetes", "fleet"]} right={<Meta parts={["from the resource cache"]} />}>
        <div className="grid gap-3 lg:grid-cols-3">
          <Panel title="Version distribution" meta="server version per cluster">
            <Distribution
              rows={(summary?.versions ?? []).map((v) => ({ key: v.version, count: v.clusters }))}
              emptyText="No clusters registered."
            />
          </Panel>
          <Panel title="Providers" meta="provider · distribution">
            <Distribution
              rows={(summary?.providers ?? []).map((p) => ({
                key: `${p.provider} · ${p.distribution}`,
                count: p.clusters,
              }))}
              emptyText="No clusters registered."
            />
          </Panel>
          <Panel title="Cache coverage" meta="what search can find">
            <Distribution
              rows={(summary?.cache.kinds ?? []).slice(0, 6).map((k) => ({ key: k.kind, count: k.objects }))}
              emptyText="Nothing indexed yet — the cache syncs on a backend schedule."
            />
          </Panel>
        </div>
      </Frame>

      <Frame
        crumbs={[workspaceSlug, "kubernetes", "unhealthy objects"]}
        right={
          <Meta
            parts={[summary?.problems.total ? `${summary.problems.total} across the fleet` : null, "newest first"]}
          />
        }
      >
        <p className="text-[13px] text-muted-foreground">Objects the last cache sync found in a broken state.</p>
        <QueryState
          isLoading={fleet.isLoading}
          isError={fleet.isError}
          error={fleet.error}
          isEmpty={(summary?.problems.items.length ?? 0) === 0}
          emptyIcon={Activity}
          emptyTitle="Nothing broken in the cache"
          emptyText="Every indexed object was in a healthy state at the last sync."
        >
          <FrameTable>
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead className="pl-4">cluster</TableHead>
                  <TableHead>kind</TableHead>
                  <TableHead>namespace</TableHead>
                  <TableHead>name</TableHead>
                  <TableHead>status</TableHead>
                  <TableHead className="pr-4 text-right">seen</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {(summary?.problems.items ?? []).slice(0, 25).map((p) => (
                  <TableRow key={`${p.clusterId}-${p.kind}-${p.namespace}-${p.name}`}>
                    <TableCell className="pl-4 text-xs">
                      <Link href={`/kubernetes/clusters/${p.clusterId}`} className="text-foreground hover:text-primary">
                        {p.clusterName}
                      </Link>
                    </TableCell>
                    <TableCell className="text-xs text-muted-foreground">{p.kind}</TableCell>
                    <TableCell className="text-xs text-muted-foreground">{p.namespace || "—"}</TableCell>
                    <TableCell className="text-xs text-foreground">{p.name}</TableCell>
                    <TableCell>
                      <StatusBadge status={p.status} fixed />
                    </TableCell>
                    <TableCell className="pr-4 text-right tabular-nums text-[11px] text-fg-subtle">
                      {relTime(p.seenAt)} ago
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </FrameTable>
        </QueryState>
      </Frame>

      <K8sAlertRules clusters={items} />

      <ConnectClusterDialog
        open={connectOpen}
        onOpenChange={setConnectOpen}
        onCreated={(id) => router.push(`/kubernetes/clusters/${id}`)}
      />
    </div>
  );
}
