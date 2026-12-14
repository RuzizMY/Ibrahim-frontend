"use client";

// Kubernetes → Overview (docs/KUBE.md "New default").
//
// Leads with a plain-language answer — is everything okay, and if not, what —
// then four action-oriented sections: what needs attention, what is safe to
// ship to, capacity, and what changed. The fleet half reads the backend's
// health + resource cache (no cluster is contacted), and says how old that is;
// the cluster in the scope bar, if any, adds the live diagnosis on top.

import { useMemo, useState, type ReactNode } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { CheckCircle2, CircleAlert, FileClock, Gauge, History, Plus, Rocket } from "lucide-react";

import { QueryState } from "@/components/api/QueryState";
import { ConnectClusterDialog } from "@/components/k8s/ConnectClusterDialog";
import { IssueList, UnreadNotice } from "@/components/k8s/Issues";
import { K8sAlertRules } from "@/components/k8s/K8sAlertRules";
import { useObjectActions } from "@/components/k8s/object-actions";
import { PoolCapacity } from "@/components/k8s/PoolCapacity";
import { CapacityForecastList } from "@/components/k8s/ClusterInsights";
import { relTime, useWorkspaceSlug } from "@/components/k8s/shared";
import {
  DayBars,
  EmptyState,
  Frame,
  Legend,
  Meta,
  Notice,
  Panel,
  SegmentBar,
  StatCard,
  StatDetail,
  StatusDot,
  TickStrip,
  type Status,
} from "@/components/ops";
import { Button } from "@/components/ui/button";
import { operationLabel } from "@/components/k8s/OperationHistory";
import { useClusterIssues, useClusters, useK8sFleet, useK8sOperations } from "@/hooks/api/useK8s";
import type { Cluster, FleetSummary, K8sOperation, NodePoolsView } from "@/lib/api/endpoints/k8s";
import { useK8sScope } from "@/lib/k8s-scope";
import { allocatedShare, correlatedOperations, fleetIssues, headline, type K8sIssue } from "@/lib/k8s-workloads";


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

const DAY_MS = 24 * 60 * 60 * 1000;

const linked = (href: string, node: ReactNode) => (
  <Link href={href} className="flex min-w-0 rounded-xl outline-none focus-visible:ring-2 focus-visible:ring-ring [&>*]:flex-1">
    {node}
  </Link>
);

/**
 * The four sections below, as one row of numbers: how many issues, how many
 * clusters a change can go out to, whether machines have room, and what changed
 * this week. Each card names the one item worth opening; nothing here is read
 * that the sections do not already read.
 */
function OverviewCards({
  issues,
  clusters,
  fleet,
  pools,
  operations,
  correlated,
}: {
  issues: K8sIssue[];
  clusters: Cluster[];
  fleet: FleetSummary | undefined;
  pools: NodePoolsView | undefined;
  operations: K8sOperation[] | undefined;
  correlated: number;
}) {
  const [now] = useState(() => Date.now());
  const cards = "transition-colors hover:border-border-strong";

  // needs attention
  const sev = (s: K8sIssue["severity"]) => issues.filter((i) => i.severity === s).length;
  const worstIssue = issues.find((i) => i.severity === "error") ?? issues[0];
  const issueTicks: Status[] = issues.map((i) => (i.severity === "error" ? "error" : i.severity === "warn" ? "warn" : "info"));

  // safe to ship
  const ready = clusters.map((c) => ({ c, r: readiness(c, fleet) }));
  const shipCount = (s: Status) => ready.filter((x) => x.r.status === s).length;
  const blocked = ready.find((x) => x.r.status === "error") ?? ready.find((x) => x.r.status === "warn");

  // capacity — the scoped cluster's fullest pool when there is one, the fleet's machines otherwise
  const fullest = (pools?.pools ?? [])
    .map((p) => ({ name: p.name, share: Math.max(allocatedShare(p.cpu) ?? -1, allocatedShare(p.memory) ?? -1) }))
    .filter((p) => p.share >= 0)
    .sort((a, b) => b.share - a.share)[0];
  const cores = fleet ? Math.round(fleet.capacity.cpuAllocatableCores || fleet.capacity.cpuCores) : null;

  // recent changes, per day this week
  const ops = operations ?? [];
  const startOfToday = new Date(now).setHours(0, 0, 0, 0);
  const weekStart = startOfToday - 6 * DAY_MS;
  const week = ops.filter((o) => Date.parse(o.createdAt) >= weekStart);
  const failed = week.filter((o) => o.status === "failed");
  const days = Array.from({ length: 7 }, (_, i) => {
    const start = weekStart + i * DAY_MS;
    const inDay = (o: K8sOperation) => {
      const t = Date.parse(o.createdAt);
      return t >= start && t < start + DAY_MS;
    };
    return {
      label: i === 6 ? "Today" : new Date(start).toLocaleDateString(undefined, { weekday: "short" }),
      parts: [
        { status: "error" as Status, value: failed.filter(inDay).length },
        { status: "ok" as Status, value: week.filter((o) => o.status === "ok").filter(inDay).length },
      ],
    };
  });
  // the list is capped; when every loaded change is this week there may be more
  const capped = operations != null && ops.length > 0 && week.length === ops.length && ops.length >= 12;
  const latestOp = failed[0] ?? ops[0];
  const clusterName = (id: string) => clusters.find((c) => c.id === id)?.name ?? "a cluster";

  return (
    <div className="grid gap-3 sm:grid-cols-2 @5xl:grid-cols-4">
      <StatCard
        icon={<CircleAlert />}
        title="Needs attention"
        subtitle="every cluster"
        value={fleet ? String(issues.length) : "—"}
        context={fleet ? `issue${issues.length === 1 ? "" : "s"}` : "loading…"}
        badge={
          !fleet
            ? null
            : sev("error") > 0
              ? { status: "error", label: `${sev("error")} serious` }
              : issues.length > 0
                ? { status: "warn", label: "warnings" }
                : { status: "ok", label: "all clear" }
        }
        detail={
          worstIssue ? (
            <StatDetail label="Worst" aside={worstIssue.clusterName}>
              {worstIssue.title}
            </StatDetail>
          ) : undefined
        }
        chart={<TickStrip items={issueTicks} />}
        footer={
          <Legend
            keepZero
            items={[
              { status: "error", label: "serious", value: sev("error") },
              { status: "warn", label: "warnings", value: sev("warn") },
              { status: "info", label: "notes", value: sev("info") },
            ]}
          />
        }
      />

      {linked(
        "/kubernetes/infrastructure",
        <StatCard
          className={cards}
          icon={<Rocket />}
          title="Safe to ship"
          subtitle="clusters a change can go out to"
          value={String(shipCount("ok"))}
          context={`of ${clusters.length} cluster${clusters.length === 1 ? "" : "s"}`}
          badge={
            clusters.length === 0
              ? null
              : shipCount("ok") === clusters.length
                ? { status: "ok", label: "all clear" }
                : shipCount("error") > 0
                  ? { status: "error", label: `${shipCount("error")} unreachable` }
                  : { status: "warn", label: `${clusters.length - shipCount("ok")} on hold` }
          }
          detail={
            blocked ? (
              <StatDetail label="Hold" aside={blocked.r.text}>
                {blocked.c.name}
              </StatDetail>
            ) : undefined
          }
          chart={<TickStrip items={ready.map((x) => x.r.status)} />}
          footer={
            <Legend
              keepZero
              items={[
                { status: "ok", label: "safe", value: shipCount("ok") },
                { status: "warn", label: "on hold", value: shipCount("warn") },
                { status: "error", label: "unreachable", value: shipCount("error") },
                { status: "neutral", label: "not probed", value: shipCount("neutral") },
              ]}
            />
          }
        />,
      )}

      {linked(
        "/kubernetes/infrastructure",
        <StatCard
          className={cards}
          icon={<Gauge />}
          title="Capacity"
          subtitle={fleet ? `${fleet.nodes.total} machine${fleet.nodes.total === 1 ? "" : "s"}, cached` : "fleet, cached"}
          value={cores != null && cores > 0 ? String(cores) : "—"}
          context={
            !fleet
              ? "loading…"
              : cores
                ? `cores · ${fleet.capacity.memoryAllocatableBytes ? `${Math.round(fleet.capacity.memoryAllocatableBytes / 1024 ** 3)} GiB` : "memory not reported"}`
                : "not reported"
          }
          badge={
            !fleet
              ? null
              : fleet.nodes.notReady > 0
                ? { status: "error", label: `${fleet.nodes.notReady} not ready` }
                : fleet.pods.pending > 0
                  ? { status: "warn", label: `${fleet.pods.pending} waiting` }
                  : { status: "ok", label: "nothing waiting" }
          }
          detail={
            fullest ? (
              <StatDetail label="Fullest pool" aside={`${Math.round(fullest.share * 100)}% allocated`}>
                {fullest.name}
              </StatDetail>
            ) : fleet && fleet.pods.pending > 0 ? (
              <StatDetail label="Waiting">{`${fleet.pods.pending} pod${fleet.pods.pending === 1 ? "" : "s"} may not fit`}</StatDetail>
            ) : undefined
          }
          chart={
            <SegmentBar
              parts={fleet ? [{ status: "ok", value: fleet.nodes.ready }, { status: "error", value: fleet.nodes.notReady }] : []}
            />
          }
          footer={
            fleet ? (
              <Legend
                keepZero
                items={[
                  { status: "ok", label: "machines ready", value: fleet.nodes.ready },
                  { status: "error", label: "not ready", value: fleet.nodes.notReady },
                  { status: "warn", label: "pods waiting", value: fleet.pods.pending },
                ]}
              />
            ) : (
              <span>Reading the fleet…</span>
            )
          }
        />,
      )}

      {linked(
        "/kubernetes/changes",
        <StatCard
          className={cards}
          icon={<History />}
          title="Recent changes"
          subtitle="last 7 days"
          value={operations ? `${week.length}${capped ? "+" : ""}` : "—"}
          context={operations ? `change${week.length === 1 ? "" : "s"}` : "loading…"}
          badge={
            !operations || week.length === 0
              ? null
              : failed.length > 0
                ? { status: "error", label: `${failed.length} failed` }
                : correlated > 0
                  ? { status: "warn", label: `${correlated} before a failure` }
                  : { status: "ok", label: "all succeeded" }
          }
          detail={
            latestOp ? (
              <StatDetail
                label={latestOp.status === "failed" ? "Failed" : "Latest"}
                aside={`${relTime(latestOp.createdAt)} ago`}
              >
                {operationLabel(latestOp.verb)} · {latestOp.name}
                <span className="text-muted-foreground"> in {clusterName(latestOp.clusterId)}</span>
              </StatDetail>
            ) : undefined
          }
          chart={<DayBars days={days} />}
          footer={
            <Legend
              keepZero
              items={[
                { status: "ok", label: "succeeded", value: week.length - failed.length },
                { status: "error", label: "failed", value: failed.length },
              ]}
            />
          }
        />,
      )}
    </div>
  );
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

      <OverviewCards
        issues={issues}
        clusters={items}
        fleet={fleet.data}
        pools={scoped ? live.pools : undefined}
        operations={operations.data?.items}
        correlated={correlated.size}
      />

      {scoped && <UnreadNotice unread={live.unread} />}

      <div className="grid gap-3 xl:grid-cols-[3fr_2fr]">
        <Frame
          crumbs={[workspaceSlug, "kubernetes", "Needs attention"]}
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
        crumbs={[workspaceSlug, "kubernetes", "Recent changes"]}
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
