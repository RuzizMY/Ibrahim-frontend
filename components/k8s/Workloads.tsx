"use client";

// The workload workspace (docs/KUBE.md "Workload-first experience").
//
// One row per application — Deployment, StatefulSet, DaemonSet, CronJob or a
// standalone Job — with the chain under it (ReplicaSet → Pod → Service →
// Ingress) assembled by `lib/k8s-workloads.ts`. The row says what a person
// needs ("3 running copies, all healthy"); the drawer adds release, traffic,
// ownership and capacity; and "Technical details" is the exact objects, for
// whoever needs to know which Deployment that is.

import { useEffect, useMemo, useRef, useState } from "react";
import { AppWindow, ChevronDown, ChevronRight, Loader2, RefreshCw } from "lucide-react";

import { QueryState } from "@/components/api/QueryState";
import { IssueDiagnosis, UnreadNotice } from "@/components/k8s/Issues";
import { trafficLine, WorkloadInsightPanel } from "@/components/k8s/WorkloadInsightPanel";
import type { ObjectActions } from "@/components/k8s/object-actions";
import { ServiceAddresses, serviceAddresses } from "@/components/k8s/ServiceAddresses";
import { formatBytes, relTime } from "@/components/k8s/shared";
import { FilterChips, Frame, Meta, Panel, StatusDot, StatusPill, type Status } from "@/components/ops";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useClusterWorkloads, useWorkloadInsights } from "@/hooks/api/useK8s";
import {
  HEALTH_WORD,
  kindLabel,
  runningSentence,
  technicalKind,
  workloadIssue,
  type Workload,
  type WorkloadHealth,
} from "@/lib/k8s-workloads";
import { useLayoutStore } from "@/lib/store";
import { cn } from "@/lib/utils";

export const HEALTH_TONE: Record<WorkloadHealth, Status> = {
  healthy: "ok",
  updating: "info",
  degraded: "warn",
  down: "error",
  idle: "neutral",
};

export type WorkloadFilter = "all" | "attention" | "no-owner" | "tasks";

const pct = (used: number | null, of: number | null): string | null =>
  used == null || of == null || of <= 0 ? null : `${Math.round((used / of) * 100)}%`;

const cores = (n: number | null) => (n == null ? "—" : n >= 1 ? `${n.toFixed(1)} cores` : `${Math.round(n * 1000)}m`);

/** "CPU 43% · Memory 61%" — of what each copy reserved, never of a guess. */
export function capacityLine(w: Workload): string {
  if (!w.usage) return "Usage not reported (no metrics-server)";
  const cpu = pct(w.usage.cpu, w.requests.cpu);
  const mem = pct(w.usage.memory, w.limits.memory ?? w.requests.memory);
  if (!cpu && !mem) return `Using ${cores(w.usage.cpu)} · ${formatBytes(w.usage.memory)} (nothing reserved to compare with)`;
  return [cpu ? `CPU ${cpu} of request` : null, mem ? `Memory ${mem} of ${w.limits.memory != null ? "limit" : "request"}` : null]
    .filter(Boolean)
    .join(" · ");
}

function Row({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="grid grid-cols-[104px_1fr] gap-3 py-1.5 text-xs">
      <span className="text-fg-subtle">{label}</span>
      <span className="min-w-0 text-foreground">{children}</span>
    </div>
  );
}

/** Drawer body. Re-reads the workload by key, so it stays live while it is open. */
export function WorkloadDetail({
  clusterId,
  namespace,
  workloadKey,
  actions,
}: {
  clusterId: string;
  namespace?: string;
  workloadKey: string;
  actions: ObjectActions;
}) {
  const work = useClusterWorkloads(clusterId, namespace);
  const w = work.workloads.find((x) => x.key === workloadKey);
  const [technical, setTechnical] = useState(false);
  const issue = useMemo(() => (w ? workloadIssue(w) : null), [w]);

  if (!w) {
    return (
      <div className="p-4 text-xs text-muted-foreground">
        {work.isLoading ? "Loading…" : "This workload is no longer in the cluster."}
      </div>
    );
  }

  const self = { kind: w.kind, namespace: w.namespace, name: w.name };
  const scalable = w.kind === "deployments" || w.kind === "statefulsets";

  return (
    <div className="min-w-0 space-y-3 p-4">
      <div className="flex items-center gap-2">
        <StatusPill status={HEALTH_TONE[w.health]}>{HEALTH_WORD[w.health]}</StatusPill>
        <span className="text-[11px] text-fg-subtle">{kindLabel(w.kind)}</span>
      </div>

      <Panel className="py-1.5">
        <Row label="Running">{runningSentence(w)}</Row>
        <Row label="Traffic">
          {w.hosts.length > 0 ? (
            w.hosts.join(", ")
          ) : w.services.length > 0 ? (
            <span className="text-muted-foreground">Internal only — reachable inside the cluster</span>
          ) : (
            <span className="text-muted-foreground">No traffic route</span>
          )}
        </Row>
        <Row label="Latest release">
          {w.version ?? "—"}
          {w.revision ? <span className="text-fg-subtle"> · revision {w.revision}</span> : null}
          {w.lastRolloutAt ? <span className="text-fg-subtle"> · {relTime(w.lastRolloutAt)} ago</span> : null}
        </Row>
        <Row label="Capacity">{capacityLine(w)}</Row>
        <Row label="Application">{w.application}</Row>
        {w.environment && <Row label="Environment">{w.environment}</Row>}
        {w.helmRelease && <Row label="Installed by">Helm package {w.helmRelease}</Row>}
      </Panel>

      {serviceAddresses(w.services).length > 0 && (
        <Panel title="Address inside the cluster">
          <ServiceAddresses services={w.services} />
        </Panel>
      )}

      <div className="flex flex-wrap gap-1.5">
        {scalable && (
          <Button
            size="sm"
            variant="outline"
            onClick={() => actions.runIssueAction({ id: "scale", label: "", ref: self }, { currentReplicas: w.desired })}
          >
            Change running copies
          </Button>
        )}
        {w.kind !== "jobs" && w.kind !== "cronjobs" && (
          <Button size="sm" variant="outline" onClick={() => actions.runIssueAction({ id: "restart", label: "", ref: self })}>
            Restart
          </Button>
        )}
        {w.canRollBack && (
          <Button size="sm" variant="outline" onClick={() => actions.runIssueAction({ id: "rollback", label: "", ref: self })}>
            Return to previous release
          </Button>
        )}
        {w.kind === "cronjobs" && (
          <Button
            size="sm"
            variant="outline"
            onClick={() => actions.runVerb({ verb: "trigger-cronjob", kind: "cronjobs", namespace: w.namespace, name: w.name })}
          >
            Run now
          </Button>
        )}
        <Button size="sm" variant="outline" onClick={() => actions.openObject(self)}>
          Open technical details
        </Button>
      </div>

      <WorkloadInsightPanel
        clusterId={clusterId}
        {...(namespace ? { namespace } : {})}
        workloadKey={w.key}
        target={{ clusterId, namespace: w.namespace, kind: w.kind, name: w.name }}
      />

      {issue && (
        <Panel title={issue.title} className="space-y-2">
          <IssueDiagnosis issue={issue} onAction={(a) => actions.runIssueAction(a, { currentReplicas: w.desired })} />
        </Panel>
      )}

      <div>
        <button
          type="button"
          onClick={() => setTechnical((v) => !v)}
          className="inline-flex items-center gap-1 text-[11px] text-fg-subtle hover:text-foreground"
        >
          {technical ? <ChevronDown className="size-3" /> : <ChevronRight className="size-3" />}
          Technical details
        </button>
        {technical && (
          <div className="mt-2 space-y-2">
            <Panel className="py-1.5 font-mono text-[11px]">
              <Row label="Object">
                {technicalKind(w.kind)}/{w.name}
              </Row>
              <Row label="Namespace">{w.namespace}</Row>
              <Row label="Desired · ready">
                {w.desired} · {w.ready}
              </Row>
              {w.images.map((img) => (
                <Row key={img} label="Image">
                  <span className="break-all">{img}</span>
                </Row>
              ))}
              <Row label="Requests">
                {cores(w.requests.cpu)} · {formatBytes(w.requests.memory)}
              </Row>
              <Row label="Limits">
                {cores(w.limits.cpu)} · {formatBytes(w.limits.memory)}
              </Row>
            </Panel>
            <ObjectLinks title="Pods" items={w.pods.map((p) => ({ kind: "pods", namespace: p.namespace ?? "", name: p.name, status: p.status }))} actions={actions} />
            <ObjectLinks title="Services" items={w.services.map((s) => ({ kind: "services", namespace: s.namespace ?? "", name: s.name, status: s.status }))} actions={actions} />
            <ObjectLinks title="Ingresses" items={w.ingresses.map((s) => ({ kind: "ingresses", namespace: s.namespace ?? "", name: s.name, status: s.status }))} actions={actions} />
            <Button size="sm" variant="ghost" onClick={() => actions.editYaml(self)}>
              Open YAML
            </Button>
          </div>
        )}
      </div>
    </div>
  );
}

function ObjectLinks({
  title,
  items,
  actions,
}: {
  title: string;
  items: Array<{ kind: string; namespace: string; name: string; status: string }>;
  actions: ObjectActions;
}) {
  if (items.length === 0) return null;
  return (
    <div className="space-y-1">
      <p className="text-[11px] text-fg-subtle">
        {title} · {items.length}
      </p>
      <div className="flex flex-wrap gap-1.5">
        {items.slice(0, 20).map((it) => (
          <button
            key={it.name}
            type="button"
            onClick={() => actions.openObject(it)}
            className="inline-flex items-center gap-1.5 rounded-md border border-border bg-elev-2 px-2 py-0.5 font-mono text-[11px] text-muted-foreground hover:text-foreground"
            title={it.status}
          >
            <StatusDot status={/Running|Ready|Available|ClusterIP|LoadBalancer|NodePort/.test(it.status) ? "ok" : "warn"} />
            {it.name}
          </button>
        ))}
      </div>
    </div>
  );
}

/** The list + filters. Owns nothing but the filter; the drawer is the right panel. */
export function WorkloadsView({
  clusterId,
  namespace,
  actions,
  crumbs,
  initialFilter = "all",
  openKey,
  openAction,
}: {
  clusterId: string;
  namespace?: string;
  actions: ObjectActions;
  crumbs: string[];
  initialFilter?: WorkloadFilter;
  /** a workload to open on load — the command bar's "Find Orders API" */
  openKey?: string | null;
  /** and a verb to start on it — "Restart Checkout API" */
  openAction?: string | null;
}) {
  const { setRightPanel } = useLayoutStore();
  const work = useClusterWorkloads(clusterId, namespace);
  // owner and live traffic come from the server's joins; the list renders without them
  const insights = useWorkloadInsights(clusterId, namespace);
  const insightOf = useMemo(() => new Map((insights.data?.workloads ?? []).map((i) => [i.key, i])), [insights.data]);
  const ownerOf = (w: Workload) => insightOf.get(w.key)?.owner?.team ?? w.owner;
  const [filter, setFilter] = useState<WorkloadFilter>(initialFilter);
  const [q, setQ] = useState("");

  const open = (w: Workload) =>
    setRightPanel(
      w.name,
      <WorkloadDetail clusterId={clusterId} {...(namespace ? { namespace } : {})} workloadKey={w.key} actions={actions} />,
    );

  // deep link from the command bar: open once the list has the workload
  const handled = useRef<string | null>(null);
  useEffect(() => {
    if (!openKey || handled.current === openKey) return;
    const w = work.workloads.find((x) => x.key === openKey);
    if (!w) return;
    handled.current = openKey;
    open(w);
    const self = { kind: w.kind, namespace: w.namespace, name: w.name };
    if (openAction === "restart") actions.runIssueAction({ id: "restart", label: "", ref: self });
    if (openAction === "scale") actions.runIssueAction({ id: "scale", label: "", ref: self }, { currentReplicas: w.desired });
    if (openAction === "rollback" && w.canRollBack) actions.runIssueAction({ id: "rollback", label: "", ref: self });
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once per key
  }, [openKey, openAction, work.workloads]);

  const counts = useMemo(() => {
    const ws = work.workloads;
    return {
      all: ws.length,
      attention: ws.filter((w) => w.health === "down" || w.health === "degraded").length,
      "no-owner": ws.filter((w) => !ownerOf(w)).length,
      tasks: ws.filter((w) => w.kind === "jobs" || w.kind === "cronjobs").length,
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- ownerOf reads insightOf
  }, [work.workloads, insightOf]);

  const shown = work.workloads.filter((w) => {
    if (filter === "attention" && w.health !== "down" && w.health !== "degraded") return false;
    if (filter === "no-owner" && ownerOf(w)) return false;
    if (filter === "tasks" && w.kind !== "jobs" && w.kind !== "cronjobs") return false;
    const needle = q.trim().toLowerCase();
    return !needle || w.name.toLowerCase().includes(needle) || w.application.toLowerCase().includes(needle);
  });

  // group by application when a label groups several workloads together
  const groups = useMemo(() => {
    const m = new Map<string, Workload[]>();
    for (const w of shown) m.set(w.application, [...(m.get(w.application) ?? []), w]);
    return [...m.entries()];
  }, [shown]);

  return (
    <Frame
      crumbs={[...crumbs, "applications"]}
      right={
        <div className="flex items-center gap-2">
          <Meta parts={[`${work.workloads.length} workloads`, namespace || "all team spaces", "live"]} />
          <Button variant="ghost" size="icon-sm" onClick={() => work.refetch()} title="Refresh">
            {work.isFetching ? <Loader2 className="size-3.5 animate-spin" /> : <RefreshCw className="size-3.5" />}
          </Button>
        </div>
      }
      bodyClassName="p-0 sm:p-0 space-y-0"
    >
      <FilterChips
        options={[
          { value: "all", label: "All", count: counts.all },
          { value: "attention", label: "Needs attention", count: counts.attention },
          { value: "no-owner", label: "No owner", count: counts["no-owner"] },
          { value: "tasks", label: "Tasks", count: counts.tasks },
        ]}
        value={filter}
        onChange={setFilter}
        right={
          <Input
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder="Find an application"
            className="h-7 w-48 text-xs"
          />
        }
      />
      <div className="space-y-2 p-3 sm:p-4">
        <UnreadNotice unread={work.unread} />
        <QueryState
          isLoading={work.isLoading}
          isError={work.workloads.length === 0 && Boolean(work.error)}
          error={work.error}
          isEmpty={shown.length === 0}
          emptyIcon={AppWindow}
          emptyTitle={filter === "all" && !q ? "No applications here" : "Nothing matches"}
          emptyText={
            filter === "all" && !q
              ? "No Deployments, StatefulSets, DaemonSets or jobs in this scope."
              : "Try another filter or clear the search."
          }
        >
          <div className="space-y-3">
            {groups.map(([app, ws]) => (
              <div key={app}>
                {(groups.length > 1 || ws.length > 1) && ws.some((w) => w.application !== w.name) && (
                  <p className="px-2 pb-1 text-[11px] text-fg-subtle">{app}</p>
                )}
                {ws.map((w) => (
                  <button
                    key={w.key}
                    type="button"
                    onClick={() => open(w)}
                    className="flex w-full items-center gap-3 rounded-md px-2 py-2 text-left hover:bg-muted/40"
                  >
                    <StatusDot status={HEALTH_TONE[w.health]} />
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-[13px] text-foreground">{w.name}</span>
                      <span className="block truncate text-xs text-muted-foreground">
                        {runningSentence(w)}
                        {insightOf.get(w.key)?.traffic ? ` · ${trafficLine(insightOf.get(w.key)!.traffic)}` : w.hosts[0] ? ` · ${w.hosts[0]}` : ""}
                      </span>
                    </span>
                    <span className="hidden w-28 truncate text-right text-xs text-muted-foreground md:block">
                      {w.version ?? ""}
                    </span>
                    <span className="hidden w-24 truncate text-right text-xs text-fg-subtle lg:block">
                      {ownerOf(w) ?? "no owner"}
                    </span>
                    <span className="hidden w-24 truncate text-right text-xs text-fg-subtle lg:block">{w.namespace}</span>
                    <StatusPill status={HEALTH_TONE[w.health]} className={cn("w-[74px] justify-center")}>
                      {HEALTH_WORD[w.health]}
                    </StatusPill>
                  </button>
                ))}
              </div>
            ))}
          </div>
        </QueryState>
        {work.metricsAvailable === false && (
          <p className="text-[11px] text-fg-subtle">
            metrics-server is not installed — capacity shows what each application reserved, not what it uses.
          </p>
        )}
      </div>
    </Frame>
  );
}
