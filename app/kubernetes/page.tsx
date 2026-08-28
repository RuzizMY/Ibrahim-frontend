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
import {
  Activity,
  AlertTriangle,
  Boxes,
  Columns3,
  Cpu,
  Layers,
  Loader2,
  Plus,
  RefreshCw,
  Search,
  Server,
  Trash2,
} from "lucide-react";

import { QueryState } from "@/components/api/QueryState";
import { toast } from "@/components/api/toast";
import { BulkActionBar } from "@/components/k8s/BulkActionBar";
import { ConnectClusterDialog } from "@/components/k8s/ConnectClusterDialog";
import { K8sAlertRules } from "@/components/k8s/K8sAlertRules";
import { ClusterStatusBadge, StatusBadge, formatBytes, relTime } from "@/components/k8s/shared";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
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

function Tile({
  icon: Icon,
  label,
  value,
  hint,
}: {
  icon: typeof Server;
  label: string;
  value: string | number;
  hint?: string;
}) {
  return (
    <Card>
      <CardContent className="flex items-center gap-3 p-4">
        <div className="rounded-lg bg-primary/10 p-2">
          <Icon className="h-4 w-4 text-primary" />
        </div>
        <div className="min-w-0">
          <p className="text-xs text-muted-foreground">{label}</p>
          <p className="text-lg font-semibold tabular-nums">{value}</p>
          {hint && <p className="truncate text-xs text-muted-foreground">{hint}</p>}
        </div>
      </CardContent>
    </Card>
  );
}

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
  return (
    <Badge variant="outline" className="border-border/60 font-normal text-muted-foreground">
      {label}
    </Badge>
  );
}

/** A distribution bar: proportion first, exact counts on hover. */
function Distribution({
  rows,
  emptyText,
}: {
  rows: Array<{ key: string; count: number; tone?: string }>;
  emptyText: string;
}) {
  const total = rows.reduce((n, r) => n + r.count, 0);
  if (total === 0) return <p className="text-sm text-muted-foreground">{emptyText}</p>;
  return (
    <div className="space-y-2">
      {rows.map((row) => (
        <div key={row.key} className="space-y-1">
          <div className="flex items-baseline justify-between gap-2 text-sm">
            <span className="truncate font-mono text-xs">{row.key}</span>
            <span className="tabular-nums text-muted-foreground">{row.count}</span>
          </div>
          <div className="h-1.5 w-full overflow-hidden rounded-full bg-muted">
            <div
              className={row.tone ?? "bg-primary"}
              style={{ width: `${Math.max(3, (row.count / total) * 100)}%`, height: "100%" }}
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
    <Card className="border-amber-500/40">
      <CardContent className="space-y-2 p-4 text-sm">
        {stale.length > 0 && (
          <div className="flex items-start gap-2">
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-500" />
            <p>
              <span className="font-medium">{stale.length} cluster{stale.length === 1 ? "" : "s"} not probed recently</span>{" "}
              <span className="text-muted-foreground">
                — their numbers below are the last ones we got:{" "}
                {stale.map((c) => c.name).join(", ")}
              </span>
            </p>
          </div>
        )}
        {skew.length > 0 && (
          <div className="flex items-start gap-2">
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-500" />
            <p>
              <span className="font-medium">Kubelet version skew</span>{" "}
              <span className="text-muted-foreground">
                — {skew.map((c) => `${c.name} (${c.versions.join(", ")})`).join("; ")}
              </span>
            </p>
          </div>
        )}
      </CardContent>
    </Card>
  );
}

export default function KubernetesPage() {
  const router = useRouter();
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

  return (
    <div className="space-y-6 p-6">
      <div className="flex items-start justify-between gap-4">
        <div>
          <h1 className="text-xl font-semibold">Kubernetes</h1>
          <p className="text-sm text-muted-foreground">
            Every cluster this workspace manages. Read from the platform&apos;s own health and resource cache — no
            cluster is contacted to render this page.
          </p>
        </div>
        <div className="flex gap-2">
          <Button variant="outline" render={<Link href="/kubernetes/search" />}>
            <Search className="mr-2 h-4 w-4" />
            Search
          </Button>
          <Button
            variant="outline"
            disabled={selected.length < 2}
            title={selected.length < 2 ? "Select at least two clusters" : undefined}
            onClick={() => router.push(`/kubernetes/compare?${selected.map((id) => `clusterId=${id}`).join("&")}`)}
          >
            <Columns3 className="mr-2 h-4 w-4" />
            Compare
          </Button>
          <Button onClick={() => setConnectOpen(true)}>
            <Plus className="mr-2 h-4 w-4" />
            Connect cluster
          </Button>
        </div>
      </div>

      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
        <Tile
          icon={Boxes}
          label="Clusters"
          value={summary?.clusters.total ?? items.length}
          hint={
            summary
              ? `${summary.clusters.connected} healthy · ${summary.clusters.degraded} degraded · ${summary.clusters.error} error`
              : undefined
          }
        />
        <Tile
          icon={Server}
          label="Nodes"
          value={summary?.nodes.total ?? 0}
          hint={summary ? `${summary.nodes.ready} ready · ${summary.nodes.notReady} not ready` : undefined}
        />
        <Tile
          icon={Activity}
          label="Pods"
          value={summary?.pods.total ?? 0}
          hint={summary ? `${summary.pods.pending} pending · ${summary.pods.failed} failed` : undefined}
        />
        <Tile
          icon={Cpu}
          label="Capacity"
          value={`${Math.round(summary?.capacity.cpuCores ?? 0)} cores`}
          hint={formatBytes(summary?.capacity.memoryBytes)}
        />
        <Tile
          icon={Layers}
          label="Indexed objects"
          value={summary?.cache.objects ?? 0}
          hint={summary?.cache.newestSeenAt ? `synced ${relTime(summary.cache.newestSeenAt)} ago` : "never synced"}
        />
      </div>

      {summary && <FreshnessNotice fleet={summary} />}

      <div className="grid gap-4 lg:grid-cols-3">
        <Card>
          <CardHeader>
            <CardTitle className="text-base">Version distribution</CardTitle>
            <CardDescription>Server version per cluster.</CardDescription>
          </CardHeader>
          <CardContent>
            <Distribution
              rows={(summary?.versions ?? []).map((v) => ({ key: v.version, count: v.clusters }))}
              emptyText="No clusters registered."
            />
          </CardContent>
        </Card>
        <Card>
          <CardHeader>
            <CardTitle className="text-base">Providers</CardTitle>
            <CardDescription>Provider and distribution split.</CardDescription>
          </CardHeader>
          <CardContent>
            <Distribution
              rows={(summary?.providers ?? []).map((p) => ({
                key: `${p.provider} · ${p.distribution}`,
                count: p.clusters,
              }))}
              emptyText="No clusters registered."
            />
          </CardContent>
        </Card>
        <Card>
          <CardHeader>
            <CardTitle className="text-base">Cache coverage</CardTitle>
            <CardDescription>What cross-cluster search can find.</CardDescription>
          </CardHeader>
          <CardContent>
            <Distribution
              rows={(summary?.cache.kinds ?? []).slice(0, 6).map((k) => ({ key: k.kind, count: k.objects }))}
              emptyText="Nothing indexed yet — the cache syncs on a backend schedule."
            />
          </CardContent>
        </Card>
      </div>

      <Card>
        <CardHeader>
          <CardTitle>Unhealthy objects</CardTitle>
          <CardDescription>
            {summary?.problems.total
              ? `${summary.problems.total} across the fleet, newest first.`
              : "Objects the last cache sync found in a broken state."}
          </CardDescription>
        </CardHeader>
        <CardContent>
          <QueryState
            isLoading={fleet.isLoading}
            isError={fleet.isError}
            error={fleet.error}
            isEmpty={(summary?.problems.items.length ?? 0) === 0}
            emptyIcon={Activity}
            emptyTitle="Nothing broken in the cache"
            emptyText="Every indexed object was in a healthy state at the last sync."
          >
            <div className="overflow-x-auto">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Cluster</TableHead>
                    <TableHead>Kind</TableHead>
                    <TableHead>Namespace</TableHead>
                    <TableHead>Name</TableHead>
                    <TableHead>Status</TableHead>
                    <TableHead>Seen</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {(summary?.problems.items ?? []).slice(0, 25).map((p) => (
                    <TableRow key={`${p.clusterId}-${p.kind}-${p.namespace}-${p.name}`}>
                      <TableCell>
                        <Link href={`/kubernetes/clusters/${p.clusterId}`} className="hover:text-primary">
                          {p.clusterName}
                        </Link>
                      </TableCell>
                      <TableCell className="text-muted-foreground">{p.kind}</TableCell>
                      <TableCell className="font-mono text-xs">{p.namespace || "—"}</TableCell>
                      <TableCell className="font-medium">{p.name}</TableCell>
                      <TableCell>
                        <StatusBadge status={p.status} />
                      </TableCell>
                      <TableCell className="tabular-nums text-muted-foreground">{relTime(p.seenAt)} ago</TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
          </QueryState>
        </CardContent>
      </Card>

      <BulkActionBar selected={selected} onClear={() => setSelected([])} totalVisible={items.length} />

      <Card>
        <CardHeader>
          <CardTitle>Clusters</CardTitle>
          <CardDescription>
            Health is refreshed on a backend schedule; Probe re-runs it now. Tick clusters to act on several at once.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <QueryState
            isLoading={clusters.isLoading}
            isError={clusters.isError}
            error={clusters.error}
            isEmpty={items.length === 0}
            emptyIcon={Boxes}
            emptyTitle="No clusters connected"
            emptyText="Adopt a Kubernetes deploy target, paste a kubeconfig, or import one from a cloud account."
          >
            <div className="overflow-x-auto">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead className="w-8">
                      <input
                        type="checkbox"
                        aria-label="Select every cluster"
                        checked={allSelected}
                        onChange={() => setSelected(allSelected ? [] : items.map((c) => c.id))}
                      />
                    </TableHead>
                    <TableHead>Name</TableHead>
                    <TableHead>Status</TableHead>
                    <TableHead>Version</TableHead>
                    <TableHead>Nodes</TableHead>
                    <TableHead>Pods</TableHead>
                    <TableHead>Provider</TableHead>
                    <TableHead>Source</TableHead>
                    <TableHead>Last seen</TableHead>
                    <TableHead className="text-right">Actions</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {items.map((cluster) => (
                    <TableRow
                      key={cluster.id}
                      className="cursor-pointer"
                      onClick={() => router.push(`/kubernetes/clusters/${cluster.id}`)}
                    >
                      <TableCell onClick={(e) => e.stopPropagation()}>
                        <input
                          type="checkbox"
                          aria-label={`Select ${cluster.name}`}
                          checked={selected.includes(cluster.id)}
                          onChange={() => toggle(cluster.id)}
                        />
                      </TableCell>
                      <TableCell className="font-medium">
                        <Link href={`/kubernetes/clusters/${cluster.id}`} className="hover:text-primary">
                          {cluster.name}
                        </Link>
                        {cluster.lastError && (
                          <p className="max-w-xs truncate text-xs text-destructive" title={cluster.lastError}>
                            {cluster.lastError}
                          </p>
                        )}
                      </TableCell>
                      <TableCell>
                        <ClusterStatusBadge status={cluster.status} />
                      </TableCell>
                      <TableCell className="font-mono text-xs">{cluster.version ?? "—"}</TableCell>
                      <TableCell className="tabular-nums">
                        {cluster.health ? `${cluster.health.nodeReady}/${cluster.health.nodeCount}` : "—"}
                      </TableCell>
                      <TableCell className="tabular-nums">{cluster.health?.podCount ?? "—"}</TableCell>
                      <TableCell className="text-muted-foreground">
                        {cluster.provider}
                        {cluster.region ? ` · ${cluster.region}` : ""}
                      </TableCell>
                      <TableCell>
                        <ConnectionBadge cluster={cluster} />
                      </TableCell>
                      <TableCell className="tabular-nums text-muted-foreground">
                        {cluster.lastSeenAt ? `${relTime(cluster.lastSeenAt)} ago` : "never"}
                      </TableCell>
                      <TableCell className="text-right" onClick={(e) => e.stopPropagation()}>
                        <div className="flex justify-end gap-1">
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
                            size="icon"
                            disabled={busyId === cluster.id}
                            onClick={() => runProbe(cluster)}
                            title="Probe now"
                          >
                            {busyId === cluster.id ? (
                              <Loader2 className="h-4 w-4 animate-spin" />
                            ) : (
                              <RefreshCw className="h-4 w-4" />
                            )}
                          </Button>
                          <Button
                            variant="ghost"
                            size="icon"
                            onClick={() => runDelete(cluster)}
                            title="Remove from registry"
                          >
                            <Trash2 className="h-4 w-4 text-destructive" />
                          </Button>
                        </div>
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
          </QueryState>
        </CardContent>
      </Card>

      <K8sAlertRules clusters={items} />

      <ConnectClusterDialog
        open={connectOpen}
        onOpenChange={setConnectOpen}
        onCreated={(id) => router.push(`/kubernetes/clusters/${id}`)}
      />
    </div>
  );
}
