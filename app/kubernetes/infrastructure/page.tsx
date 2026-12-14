"use client";

// Kubernetes → Infrastructure (PLAN_5 K0 · K3, docs/KUBE.md): the cluster registry,
// fleet capacity and versions. The plain-language "is everything okay" answer is the
// Overview; this is where clusters are connected, probed, compared and acted on in bulk.
//
// Every number on this page comes from the backend's cached health snapshots and
// resource cache — the page never fans out to N API servers. That is what keeps
// it honest at 100 clusters, and it is also why freshness is shown rather than
// assumed: a stale cluster is called out instead of quietly averaged in.

import { useMemo, useState, type ReactNode } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Boxes, Columns3, Cpu, Database, Layers, Loader2, Plus, RefreshCw, Search, Server, Trash2 } from "lucide-react";

import { QueryState } from "@/components/api/QueryState";
import { toast } from "@/components/api/toast";
import { BulkActionBar } from "@/components/k8s/BulkActionBar";
import { ConnectClusterDialog } from "@/components/k8s/ConnectClusterDialog";
import {
  ClusterStatusBadge,
  FrameTable,
  Notice,
  formatBytes,
  relTime,
  useWorkspaceSlug,
} from "@/components/k8s/shared";
import {
  Frame,
  Legend,
  Meta,
  Panel,
  Pill,
  SegmentBar,
  StatCard,
  StatDetail,
  TickStrip,
  ValueBars,
  confirmAction,
  type Status,
} from "@/components/ops";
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

const CLUSTER_STATE: Record<Cluster["status"], Status> = {
  connected: "ok",
  degraded: "warn",
  error: "error",
  unknown: "neutral",
};

/**
 * The fleet in five cards — clusters, machines, pods, capacity and the resource
 * cache — each naming the one cluster worth opening. Every figure is the fleet
 * summary or a cluster's cached health snapshot; nothing here contacts a cluster.
 */
function FleetCards({ summary, items }: { summary: FleetSummary | undefined; items: Cluster[] }) {
  const loading = !summary;
  const pending = loading ? "loading…" : undefined;
  const open = (c: Cluster | undefined, text: ReactNode, aside?: ReactNode) =>
    c ? (
      <StatDetail label={text} aside={aside}>
        <Link href={`/kubernetes/clusters/${c.id}`} className="hover:text-primary">
          {c.name}
        </Link>
      </StatDetail>
    ) : undefined;

  // clusters
  const clusterTicks = items.map((c) => CLUSTER_STATE[c.status]);
  const worstCluster =
    items.find((c) => c.status === "error") ??
    items.find((c) => c.status === "degraded") ??
    items.find((c) => summary?.clusters.stale.some((s) => s.id === c.id));
  const clusterBadge: { status: Status; label: string } | null = !summary
    ? null
    : summary.clusters.error > 0
      ? { status: "error", label: `${summary.clusters.error} in error` }
      : summary.clusters.degraded > 0
        ? { status: "warn", label: `${summary.clusters.degraded} degraded` }
        : summary.clusters.total > 0
          ? { status: "ok", label: "all healthy" }
          : null;

  // nodes — the cluster with the most machines not ready
  const nodeWorst = items
    .filter((c) => (c.health?.nodeNotReady ?? 0) > 0)
    .sort((a, b) => (b.health?.nodeNotReady ?? 0) - (a.health?.nodeNotReady ?? 0))[0];
  const nodeTicks: Status[] = summary
    ? [
        ...Array.from({ length: summary.nodes.ready }, () => "ok" as Status),
        ...Array.from({ length: summary.nodes.notReady }, () => "error" as Status),
      ]
    : [];

  // pods — the cluster with the most failed, then pending
  const podWorst = items
    .filter((c) => (c.health?.podFailed ?? 0) + (c.health?.podPending ?? 0) > 0)
    .sort(
      (a, b) =>
        (b.health?.podFailed ?? 0) - (a.health?.podFailed ?? 0) ||
        (b.health?.podPending ?? 0) - (a.health?.podPending ?? 0),
    )[0];
  const podOther = summary
    ? Math.max(0, summary.pods.total - summary.pods.running - summary.pods.pending - summary.pods.failed)
    : 0;

  // capacity — cores per cluster, biggest first; neutral bars, it is size not state
  const bySize = items
    .filter((c) => c.health?.capacity.cpuCores != null)
    .sort((a, b) => (b.health!.capacity.cpuCores ?? 0) - (a.health!.capacity.cpuCores ?? 0));
  const largest = bySize[0];

  // cache
  const kinds = summary?.cache.kinds ?? [];
  const biggestKind = [...kinds].sort((a, b) => b.objects - a.objects)[0];
  const stale = summary?.clusters.stale.length ?? 0;

  return (
    <div className="grid gap-3 sm:grid-cols-2 @5xl:grid-cols-3 @7xl:grid-cols-5">
      <StatCard
        icon={<Boxes />}
        title="Clusters"
        subtitle="at the last probe"
        value={summary ? String(summary.clusters.connected) : String(items.length)}
        context={summary ? `of ${summary.clusters.total} healthy` : pending}
        badge={clusterBadge}
        detail={
          worstCluster
            ? open(
                worstCluster,
                worstCluster.status === "error" ? "Error" : worstCluster.status === "degraded" ? "Degraded" : "Stale",
                worstCluster.lastSeenAt ? `${relTime(worstCluster.lastSeenAt)} ago` : "never seen",
              )
            : undefined
        }
        chart={<TickStrip items={clusterTicks} />}
        footer={
          summary ? (
            <Legend
              keepZero
              items={[
                { status: "ok", label: "healthy", value: summary.clusters.connected },
                { status: "warn", label: "degraded", value: summary.clusters.degraded },
                { status: "error", label: "error", value: summary.clusters.error },
                { status: "neutral", label: "not probed", value: summary.clusters.unknown },
              ]}
            />
          ) : (
            <span>Reading the fleet…</span>
          )
        }
      />

      <StatCard
        icon={<Server />}
        title="Nodes"
        subtitle="machines across every cluster"
        value={summary ? String(summary.nodes.ready) : "—"}
        context={summary ? `of ${summary.nodes.total} ready` : pending}
        badge={
          !summary || summary.nodes.total === 0
            ? null
            : summary.nodes.notReady > 0
              ? { status: "warn", label: `${summary.nodes.notReady} not ready` }
              : { status: "ok", label: "all ready" }
        }
        detail={open(nodeWorst, "Most not ready", nodeWorst ? `${nodeWorst.health!.nodeNotReady} of ${nodeWorst.health!.nodeCount}` : undefined)}
        chart={<TickStrip items={nodeTicks} />}
        footer={
          summary ? (
            <Legend
              keepZero
              items={[
                { status: "ok", label: "ready", value: summary.nodes.ready },
                { status: "error", label: "not ready", value: summary.nodes.notReady },
              ]}
            />
          ) : (
            <span>Reading the fleet…</span>
          )
        }
      />

      <StatCard
        icon={<Layers />}
        title="Pods"
        subtitle={summary ? `${summary.namespaces} namespaces` : "across every cluster"}
        value={summary ? String(summary.pods.running) : "—"}
        context={summary ? `of ${summary.pods.total} running` : pending}
        badge={
          !summary || summary.pods.total === 0
            ? null
            : summary.pods.failed > 0
              ? { status: "error", label: `${summary.pods.failed} failed` }
              : summary.pods.pending > 0
                ? { status: "warn", label: `${summary.pods.pending} pending` }
                : { status: "ok", label: "all running" }
        }
        detail={open(
          podWorst,
          (podWorst?.health?.podFailed ?? 0) > 0 ? "Most failed" : "Most pending",
          podWorst
            ? (podWorst.health!.podFailed ?? 0) > 0
              ? `${podWorst.health!.podFailed} failed`
              : `${podWorst.health!.podPending} pending`
            : undefined,
        )}
        chart={
          <SegmentBar
            parts={
              summary
                ? [
                    { status: "ok", value: summary.pods.running },
                    { status: "warn", value: summary.pods.pending },
                    { status: "error", value: summary.pods.failed },
                    { status: "neutral", value: podOther },
                  ]
                : []
            }
          />
        }
        footer={
          summary ? (
            <Legend
              keepZero
              items={[
                { status: "ok", label: "running", value: summary.pods.running },
                { status: "warn", label: "pending", value: summary.pods.pending },
                { status: "error", label: "failed", value: summary.pods.failed },
                { status: "neutral", label: "finished", value: podOther },
              ]}
            />
          ) : (
            <span>Reading the fleet…</span>
          )
        }
      />

      <StatCard
        icon={<Cpu />}
        title="Capacity"
        subtitle="CPU and memory, fleet-wide"
        value={summary && summary.capacity.cpuCores > 0 ? String(Math.round(summary.capacity.cpuCores)) : "—"}
        context={
          summary
            ? summary.capacity.cpuCores > 0
              ? `cores · ${Math.round(summary.capacity.cpuAllocatableCores)} allocatable`
              : "not reported"
            : pending
        }
        detail={open(
          largest,
          "Largest",
          largest ? `${Math.round(largest.health!.capacity.cpuCores ?? 0)} cores` : undefined,
        )}
        chart={<ValueBars values={bySize.map((c) => c.health!.capacity.cpuCores ?? null)} />}
        footer={
          summary ? (
            <>
              <span className="tabular-nums">{formatBytes(summary.capacity.memoryBytes)} memory</span>
              <span className="tabular-nums">{formatBytes(summary.capacity.memoryAllocatableBytes)} allocatable</span>
            </>
          ) : (
            <span>Reading the fleet…</span>
          )
        }
      />

      <StatCard
        icon={<Database />}
        title="Indexed objects"
        subtitle="the resource cache search reads"
        value={summary ? summary.cache.objects.toLocaleString() : "—"}
        context={summary ? `in ${kinds.length} kind${kinds.length === 1 ? "" : "s"}` : pending}
        badge={
          !summary
            ? null
            : !summary.cache.newestSeenAt
              ? { status: "neutral", label: "never synced" }
              : stale > 0
                ? { status: "warn", label: `${stale} stale` }
                : { status: "ok", label: "fresh" }
        }
        detail={
          biggestKind ? (
            <StatDetail label="Most" aside={`${biggestKind.objects.toLocaleString()} in ${biggestKind.clusters} cluster${biggestKind.clusters === 1 ? "" : "s"}`}>
              {biggestKind.kind}
            </StatDetail>
          ) : undefined
        }
        chart={<ValueBars values={[...kinds].sort((a, b) => b.objects - a.objects).map((k) => k.objects)} />}
        footer={
          summary?.cache.newestSeenAt ? (
            <>
              <span className="tabular-nums">synced {relTime(summary.cache.newestSeenAt)} ago</span>
              {summary.cache.oldestSeenAt && (
                <span className="tabular-nums">oldest {relTime(summary.cache.oldestSeenAt)} ago</span>
              )}
            </>
          ) : (
            <span>{summary ? "Never synced" : "Reading the fleet…"}</span>
          )
        }
      />
    </div>
  );
}

export default function KubernetesInfrastructurePage() {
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
    const extra = cluster.deployTargetId ? " The linked deploy target and its kubeconfig are left untouched." : "";
    if (
      !(await confirmAction({
        title: `Remove ${cluster.name} from the registry?`,
        description: `Ibrahim stops tracking this cluster; nothing running on it is changed.${extra}`,
        confirmLabel: "Remove cluster",
        tone: "danger",
        typed: cluster.name,
      }))
    )
      return;
    try {
      await remove.mutateAsync(cluster.id);
      setSelected((prev) => prev.filter((id) => id !== cluster.id));
      toast.success(`Removed ${cluster.name}`);
    } catch (err) {
      toast.error(isApiError(err) ? err.message : "Delete failed");
    }
  };

  return (
    <div className="@container w-full space-y-5 p-3 sm:p-4">
      <div className="flex flex-wrap items-end justify-between gap-3 pb-3">
        <div className="min-w-0">
          <h1 className="text-2xl font-semibold tracking-tight">Clusters and machines</h1>
          <p className="mt-1 max-w-2xl text-[13px] text-muted-foreground">
            Every cluster this workspace manages. Read from the platform&apos;s own health and resource cache — no
            cluster is contacted to render this page. Open one for its machine pools, capacity and upgrades.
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

      <FleetCards summary={summary} items={items} />

      {summary && <FreshnessNotice fleet={summary} />}

      <BulkActionBar selected={selected} onClear={() => setSelected([])} totalVisible={items.length} />

      <Frame
        crumbs={[workspaceSlug, "kubernetes", "infrastructure", "Clusters"]}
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

      <Frame crumbs={[workspaceSlug, "kubernetes", "infrastructure", "Fleet"]} right={<Meta parts={["from the resource cache"]} />}>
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

      <ConnectClusterDialog
        open={connectOpen}
        onOpenChange={setConnectOpen}
        onCreated={(id) => router.push(`/kubernetes/clusters/${id}`)}
      />
    </div>
  );
}
