"use client";

// Kubernetes → Overview (docs/KUBE.md "New default").
//
// Leads with a plain-language answer — is everything okay, and if not, what —
// then four action-oriented sections: what needs attention, what is safe to
// ship to, capacity, and what changed. The fleet half reads the backend's
// health + resource cache (no cluster is contacted), and says how old that is;
// the cluster in the scope bar, if any, adds the live diagnosis on top.

import { useMemo, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { CheckCircle2, CircleAlert, FileClock, Gauge, Plus, Rocket } from "lucide-react";

import { QueryState } from "@/components/api/QueryState";
import { ConnectClusterDialog } from "@/components/k8s/ConnectClusterDialog";
import { IssueList, UnreadNotice } from "@/components/k8s/Issues";
import { K8sAlertRules } from "@/components/k8s/K8sAlertRules";
import { useObjectActions } from "@/components/k8s/object-actions";
import { PoolCapacity } from "@/components/k8s/PoolCapacity";
import { CapacityForecastList } from "@/components/k8s/ClusterInsights";
import { relTime, useWorkspaceSlug } from "@/components/k8s/shared";
import { EmptyState, Eyebrow, Frame, Meta, Notice, Panel, StatusDot, type Status } from "@/components/ops";
import { Button } from "@/components/ui/button";
import { operationLabel } from "@/components/k8s/OperationHistory";
import { useClusterIssues, useClusters, useK8sFleet, useK8sOperations } from "@/hooks/api/useK8s";
import type { Cluster, FleetSummary, NodePoolsView } from "@/lib/api/endpoints/k8s";
import { useK8sScope } from "@/lib/k8s-scope";
import { correlatedOperations, fleetIssues, headline, type K8sIssue } from "@/lib/k8s-workloads";


function SectionTitle({ icon, children, meta }: { icon: React.ReactNode; children: React.ReactNode; meta?: React.ReactNode }) {
  return (
    <div className="mb-2 flex items-center gap-2 [&_svg]:size-3.5 [&_svg]:text-fg-subtle">
      {icon}
      <h2 className="text-[13px] font-semibold text-foreground">{children}</h2>
      {meta && <span className="ml-auto text-[11px] text-fg-subtle">{meta}</span>}
    </div>
  );
}

/** Per cluster: can a change go out now, and if not, why not. */
function readiness(cluster: Cluster, fleet: FleetSummary | undefined): { status: Status; text: string } {
  const stale = fleet?.clusters.stale.some((s) => s.id === cluster.id);
  const broken = fleet?.problems.byCluster.find((b) => b.clusterId === cluster.id)?.objects ?? 0;
  if (cluster.status === "error") return { status: "error", text: "unreachable — fix the connection before shipping" };
  if (stale) return { status: "warn", text: "not reporting recently — its health is unknown" };
  if (broken > 0) return { status: "warn", text: `${broken} unhealthy object${broken === 1 ? "" : "s"} — resolve before shipping` };
  if (cluster.health && cluster.health.nodeNotReady > 0) return { status: "warn", text: `${cluster.health.nodeNotReady} machine(s) not ready` };
  if (cluster.status === "connected") return { status: "ok", text: "healthy — safe to ship" };
  return { status: "neutral", text: "not probed yet" };
}

export default function KubernetesOverviewPage() {
  const router = useRouter();
  const workspaceSlug = useWorkspaceSlug();
  const { clusterId, namespace } = useK8sScope();
  const [connectOpen, setConnectOpen] = useState(false);

  const clusters = useClusters();
  const fleet = useK8sFleet();
  const operations = useK8sOperations({ ...(clusterId ? { clusterId } : {}), limit: 12 });
  const live = useClusterIssues(clusterId, namespace || undefined);
  const actions = useObjectActions(clusterId);

  const items = useMemo(() => clusters.data?.items ?? [], [clusters.data]);
  const scoped = items.find((c) => c.id === clusterId) ?? null;
  const names = useMemo(() => new Map(items.map((c) => [c.id, c.name])), [items]);

  // the scoped cluster's live issues replace its cached ones — never both
  const issues = useMemo<K8sIssue[]>(() => {
    const cached = fleetIssues(fleet.data).filter((i) => !scoped || i.clusterId !== scoped.id);
    const own = scoped ? live.issues.map((i) => ({ ...i, clusterId: scoped.id, clusterName: scoped.name })) : [];
    return [...own, ...cached];
  }, [fleet.data, live.issues, scoped]);

  const head = headline(issues);
  const freshest = fleet.data?.cache.newestSeenAt ?? items.map((c) => c.lastSeenAt).filter(Boolean).sort().at(-1) ?? null;

  // a change that landed shortly before an object on it went bad — correlation, said as such
  const correlated = useMemo(() => correlatedOperations(operations.data?.items ?? [], issues), [issues, operations.data]);

  const onIssueAction = (issue: K8sIssue, action: Parameters<typeof actions.runIssueAction>[0]) => {
    if (issue.clusterId && issue.clusterId !== clusterId) {
      router.push(`/kubernetes/clusters/${issue.clusterId}?view=issues`);
      return;
    }
    actions.runIssueAction(action);
  };

  if (clusters.data && items.length === 0) {
    return (
      <div className="@container w-full space-y-5 p-3 sm:p-4">
        <EmptyState
          title="No clusters connected yet"
          description="Connect a cluster — a kubeconfig, an adopted deploy target, or one from a cloud account — and this page will tell you whether it is healthy, safe to ship to, and has room."
          action={
            <Button className="cta" onClick={() => setConnectOpen(true)}>
              <Plus className="mr-2 size-4" />
              Connect cluster
            </Button>
          }
        />
        <ConnectClusterDialog
          open={connectOpen}
          onOpenChange={setConnectOpen}
          onCreated={(id) => router.push(`/kubernetes/clusters/${id}`)}
        />
      </div>
    );
  }

  return (
    <div className="@container w-full space-y-5 p-3 sm:p-4">
      <div className="pb-1">
        <Eyebrow>kubernetes · overview</Eyebrow>
        <div className="mt-1.5 flex items-center gap-2.5">
          {head.tone === "ok" ? (
            <CheckCircle2 className="size-5 text-ok" />
          ) : (
            <CircleAlert className={head.tone === "error" ? "size-5 text-error" : "size-5 text-warn"} />
          )}
          <h1 className="text-2xl font-semibold tracking-tight">{fleet.isLoading ? "Checking Kubernetes…" : head.title}</h1>
        </div>
        <p className="mt-1 max-w-3xl text-[13px] text-muted-foreground">
          {fleet.isLoading ? "Reading the latest health of every cluster." : head.sentence}{" "}
          <span className="text-fg-subtle">
            Last data refresh: {freshest ? `${relTime(freshest)} ago` : "never"}
            {scoped ? ` · ${scoped.name} read live` : ""}.
          </span>
        </p>
      </div>

      {scoped && <UnreadNotice unread={live.unread} />}

      <div className="grid gap-3 xl:grid-cols-[3fr_2fr]">
        <Frame
          crumbs={[workspaceSlug, "kubernetes", "needs attention"]}
          right={<Meta parts={[`${issues.length} issue${issues.length === 1 ? "" : "s"}`, scoped ? `${scoped.name} live · others cached` : "from the cache"]} />}
        >
          <QueryState isLoading={fleet.isLoading || (Boolean(scoped) && live.isLoading)} isError={fleet.isError} error={fleet.error}>
            <IssueList
              issues={issues}
              limit={8}
              onAction={onIssueAction}
              prefix={(i) => (i.clusterName && items.length > 1 ? <span className="text-fg-subtle">{i.clusterName} · </span> : null)}
            />
          </QueryState>
        </Frame>

        <div className="space-y-3">
          <Panel>
            <SectionTitle icon={<Rocket />} meta="per cluster">
              Safe to ship
            </SectionTitle>
            <div className="space-y-1.5">
              {items.slice(0, 8).map((c) => {
                const r = readiness(c, fleet.data);
                return (
                  <Link
                    key={c.id}
                    href={`/kubernetes/clusters/${c.id}`}
                    className="flex items-start gap-2 rounded-md px-1 py-1 text-xs hover:bg-muted/40"
                  >
                    <StatusDot status={r.status} className="mt-1" />
                    <span className="min-w-0">
                      <span className="text-foreground">{c.name}</span>
                      {(c.labels.environment ?? c.labels.env) && (
                        <span className="text-fg-subtle"> · {c.labels.environment ?? c.labels.env}</span>
                      )}
                      <span className="block text-muted-foreground">{r.text}</span>
                    </span>
                  </Link>
                );
              })}
              {items.length > 8 && (
                <Link href="/kubernetes/infrastructure" className="block px-1 text-[11px] text-fg-subtle hover:text-foreground">
                  All {items.length} clusters →
                </Link>
              )}
            </div>
          </Panel>

          <Panel>
            <SectionTitle icon={<Gauge />} meta={scoped ? `${scoped.name} · live` : "fleet · cached"}>
              Capacity
            </SectionTitle>
            <CapacitySection fleet={fleet.data} pools={scoped ? live.pools : undefined} pendingIssues={live.issues.filter((i) => i.category === "capacity").length} />
            {scoped && (
              <div className="mt-3 border-t border-border pt-3">
                <p className="mb-1.5 text-[11px] text-fg-subtle">Where it is heading</p>
                <CapacityForecastList clusterId={scoped.id} compact />
              </div>
            )}
          </Panel>
        </div>
      </div>

      <Frame
        crumbs={[workspaceSlug, "kubernetes", "recent changes"]}
        right={
          <Link href="/kubernetes/changes" className="text-[11px] text-fg-subtle hover:text-foreground">
            Change history →
          </Link>
        }
      >
        <QueryState
          isLoading={operations.isLoading}
          isError={operations.isError}
          error={operations.error}
          isEmpty={(operations.data?.items.length ?? 0) === 0}
          emptyIcon={FileClock}
          emptyTitle="No changes recorded"
          emptyText="Restarts, scaling, rollbacks and applied configuration land here as they run."
        >
          <div className="divide-y divide-border">
            {(operations.data?.items ?? []).map((op) => (
              <div key={op.id} className="flex items-start gap-2.5 py-2 text-xs">
                <StatusDot status={op.status === "ok" ? "ok" : "error"} className="mt-1" />
                <span className="min-w-0 flex-1">
                  <span className="text-foreground">
                    {operationLabel(op.verb)} · {op.name}
                  </span>
                  <span className="text-fg-subtle">
                    {" "}
                    in {names.get(op.clusterId) ?? "a cluster"}
                    {op.namespace ? ` / ${op.namespace}` : ""}
                  </span>
                  {op.status === "failed" && op.error && <span className="block truncate text-error">{op.error}</span>}
                  {correlated.has(op.id) && (
                    <span className="block text-warn">Happened shortly before this object became unhealthy.</span>
                  )}
                </span>
                <span className="shrink-0 tabular-nums text-[11px] text-fg-subtle">
                  {relTime(op.createdAt)} ago · {op.actorType}
                </span>
              </div>
            ))}
          </div>
        </QueryState>
      </Frame>

      {!scoped && items.length > 0 && (
        <Notice tone="info">
          Pick a cluster in the scope bar above to add its live diagnosis — causes, recent rollouts and recommended actions —
          to this page.
        </Notice>
      )}

      <K8sAlertRules clusters={items} />
      {actions.dialogs}
    </div>
  );
}

function CapacitySection({
  fleet,
  pools,
  pendingIssues,
}: {
  fleet: FleetSummary | undefined;
  pools: NodePoolsView | undefined;
  pendingIssues: number;
}) {
  if (pools) return <PoolCapacity pools={pools} waiting={pendingIssues} />;
  if (!fleet) return <p className="text-xs text-fg-subtle">Loading…</p>;
  const { cpuCores, cpuAllocatableCores, memoryAllocatableBytes } = fleet.capacity;
  return (
    <div className="space-y-1.5 text-xs">
      <p className="text-foreground">
        {Math.round(cpuAllocatableCores || cpuCores)} cores ·{" "}
        {memoryAllocatableBytes ? `${Math.round(memoryAllocatableBytes / 1024 ** 3)} GiB` : "—"} across {fleet.nodes.total} machines
      </p>
      <p className={fleet.pods.pending > 0 ? "text-warn" : "text-muted-foreground"}>
        {fleet.pods.pending > 0
          ? `${fleet.pods.pending} pod${fleet.pods.pending === 1 ? " is" : "s are"} waiting to start — some may not fit.`
          : "Nothing is waiting for room."}
      </p>
      {fleet.nodes.notReady > 0 && <p className="text-error">{fleet.nodes.notReady} machine(s) not ready.</p>}
      <p className="text-[11px] text-fg-subtle">Pick a cluster for per-pool allocation.</p>
    </div>
  );
}
