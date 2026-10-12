"use client";

// Node pools and upgrade readiness (KUBERNETES.md §13 · §12 preflight).
//
// A pool is what the nodes themselves say it is — the label the provider
// stamped — so this needs no cloud API and works for any cluster. Capacity is
// REQUESTS against allocatable, the number the scheduler uses; live usage sits
// beside it when metrics-server is there and never replaces it. A figure whose
// input could not be read is shown as "—", never as zero.
//
// Nothing here changes the size of a pool or the version of a cluster: that is
// the provider's API (or a server's package manager), which the platform does
// not write to. The runbook says exactly what to run instead.

import { Fragment, useMemo, useState } from "react";
import { Check, ChevronDown, ChevronRight, Copy, Loader2, Plus, RefreshCw, Server, Tag, Trash2 } from "lucide-react";

import { QueryState } from "@/components/api/QueryState";
import { Frame, Meta, Pill, StatusDot, StatusGrid, StatusPill, type Status } from "@/components/ops";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { useK8sEditable, useK8sResources, useNodePools } from "@/hooks/api/useK8s";
import { isApiError } from "@/lib/api";
import type { NodeMeasure, NodePool, NodePoolSource, PoolNode, UpgradePreflightCheck } from "@/lib/api/endpoints/k8s";
import {
  isOwnedNodeLabel,
  isOwnedNodeTaint,
  mergeNodeEdit,
  TAINT_EFFECTS,
  validateNodeEdit,
  type NodeTaintRow,
} from "@/lib/k8s-manifests";
import { cn } from "@/lib/utils";

import { ApplyManifestDialog, type OpenObjectTarget } from "./ApplyManifestDialog";
import { FrameTable, Notice, formatBytes, k8sTone, relTime } from "./shared";

const SOURCE_LABEL: Record<NodePoolSource, string> = {
  eks: "EKS node group",
  gke: "GKE node pool",
  aks: "AKS agent pool",
  doks: "DOKS node pool",
  karpenter: "Karpenter",
  role: "by role",
  none: "no pool label",
};

const MANAGED: NodePoolSource[] = ["eks", "gke", "aks", "doks", "karpenter"];

const SEVERITY_TONE = { error: "error", warn: "warn", info: "info" } as const;
const CHECK_TONE: Record<UpgradePreflightCheck["status"], Status> = {
  ok: "ok",
  warn: "warn",
  fail: "error",
  unknown: "neutral",
};

const cores = (n: number): string => (n >= 10 ? String(Math.round(n)) : n.toFixed(1));

/** Requests against allocatable, with usage as a second, thinner line when there is one. */
function Meter({ measure, format }: { measure: NodeMeasure; format: (n: number) => string }) {
  const requested = measure.requested;
  const ratio = requested === null || measure.allocatable <= 0 ? null : requested / measure.allocatable;
  const usedRatio = measure.used === null || measure.allocatable <= 0 ? null : measure.used / measure.allocatable;
  return (
    <div className="min-w-[150px]">
      <div className="flex items-baseline justify-between gap-2 tabular-nums text-xs">
        <span className="text-muted-foreground">
          {requested === null ? "—" : format(requested)} / {format(measure.allocatable)}
        </span>
        <span className={cn("text-[11px]", ratio !== null && ratio >= 0.9 ? "text-warn" : "text-fg-subtle")}>
          {ratio === null ? "not read" : `${Math.round(ratio * 100)}%`}
        </span>
      </div>
      <div className="mt-1 h-1.5 overflow-hidden rounded-full bg-elev-3">
        {ratio !== null && (
          <div
            className={cn("h-full rounded-full", ratio >= 0.9 ? "bg-warn/70" : "bg-primary/70")}
            style={{ width: `${Math.min(100, Math.max(ratio > 0 ? 2 : 0, ratio * 100))}%` }}
          />
        )}
      </div>
      {usedRatio !== null && (
        <p className="mt-1 tabular-nums text-[11px] text-fg-subtle" title="Live usage from metrics-server — one reading">
          in use {format(measure.used!)} · {Math.round(usedRatio * 100)}%
        </p>
      )}
    </div>
  );
}

export function NodePools({
  clusterId,
  crumbs,
  onOpenObject,
}: {
  clusterId: string;
  crumbs: string[];
  onOpenObject?: (target: OpenObjectTarget) => void;
}) {
  const view = useNodePools(clusterId);
  const [open, setOpen] = useState<Record<string, boolean>>({});
  const [editing, setEditing] = useState<{ node: PoolNode; source: NodePoolSource } | null>(null);

  const data = view.data;
  const pools = data?.pools ?? [];
  const nodeCount = pools.reduce((n, p) => n + p.nodes.length, 0);

  return (
    <>
      <Frame
        crumbs={[...crumbs, "node pools"]}
        right={
          <span className="flex items-center gap-2">
            <Meta
              parts={[
                `${pools.length} pool${pools.length === 1 ? "" : "s"}`,
                `${nodeCount} node${nodeCount === 1 ? "" : "s"}`,
                data ? `read ${relTime(data.checkedAt)} ago` : null,
              ]}
            />
            <Button variant="ghost" size="sm" disabled={view.isFetching} onClick={() => view.refetch()}>
              {view.isFetching ? <Loader2 className="mr-1.5 size-3.5 animate-spin" /> : <RefreshCw className="mr-1.5 size-3.5" />}
              Read again
            </Button>
          </span>
        }
      >
        <p className="text-[13px] text-muted-foreground">
          Nodes grouped by the pool their own labels name. The bars are what pods <em>request</em> against what the
          nodes can schedule — the number that decides whether the next pod fits.
        </p>

        {data?.unread.map((u) => (
          <Notice key={u.what} tone="warn">
            <span className="font-medium">The {u.what === "metrics" ? "usage metrics" : u.what} could not be read</span>{" "}
            <span className="text-muted-foreground">— figures that depend on them show “—” and their checks are skipped. {u.error}</span>
          </Notice>
        ))}
        {data && !data.metrics && !data.unread.some((u) => u.what === "metrics") && (
          <Notice tone="info">
            No metrics-server on this cluster, so live usage is absent. Requests are unaffected — they come from the pod
            specs.
          </Notice>
        )}
        {data?.podsTruncated && (
          <Notice tone="warn">The cluster has more pods than one read returns, so requested totals are a floor, not a total.</Notice>
        )}

        <QueryState
          isLoading={view.isLoading}
          isError={view.isError}
          error={view.error}
          isEmpty={pools.length === 0}
          emptyIcon={Server}
          emptyTitle="No nodes to group"
          emptyText="The node list is empty, or this credential may not list nodes."
        >
          <>
          <PodHeat clusterId={clusterId} pools={pools} onOpenObject={onOpenObject} />
          <FrameTable>
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead className="w-8 pl-4" />
                  <TableHead>pool</TableHead>
                  <TableHead className="text-right">ready</TableHead>
                  <TableHead>machines</TableHead>
                  <TableHead>cpu requested</TableHead>
                  <TableHead>memory requested</TableHead>
                  <TableHead className="pr-4 text-right">pods</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {pools.map((pool) => {
                  const key = `${pool.source}/${pool.name}`;
                  const isOpen = open[key] ?? false;
                  return (
                    <Fragment key={key}>
                      <TableRow className="cursor-pointer" onClick={() => setOpen((o) => ({ ...o, [key]: !isOpen }))}>
                        <TableCell className="pl-4">
                          {isOpen ? <ChevronDown className="size-3.5 text-fg-subtle" /> : <ChevronRight className="size-3.5 text-fg-subtle" />}
                        </TableCell>
                        <TableCell className="text-xs">
                          <span className="text-foreground">{pool.name}</span>
                          <Pill className="ml-2 px-2 py-0 text-[11px]">{SOURCE_LABEL[pool.source]}</Pill>
                          {pool.kubeletVersions.length > 0 && (
                            <p className="mt-0.5 tabular-nums text-[11px] text-fg-subtle">{pool.kubeletVersions.join(" · ")}</p>
                          )}
                        </TableCell>
                        <TableCell className="text-right tabular-nums text-xs">
                          <span className={pool.ready < pool.nodes.length ? "text-warn" : "text-muted-foreground"}>
                            {pool.ready}/{pool.nodes.length}
                          </span>
                        </TableCell>
                        <TableCell className="text-xs text-muted-foreground">
                          {pool.instanceTypes.join(", ") || "type not labelled"}
                          <p className="text-[11px] text-fg-subtle">
                            {[pool.zones.join(", ") || null, pool.capacityTypes.join(" + ") || null].filter(Boolean).join(" · ") || "—"}
                          </p>
                        </TableCell>
                        <TableCell>
                          <Meter measure={pool.cpu} format={(n) => `${cores(n)}`} />
                        </TableCell>
                        <TableCell>
                          <Meter measure={pool.memory} format={(n) => formatBytes(n)} />
                        </TableCell>
                        <TableCell className="pr-4 text-right tabular-nums text-xs text-muted-foreground">
                          {pool.pods.count ?? "—"}/{pool.pods.capacity}
                        </TableCell>
                      </TableRow>

                      {(pool.findings.length > 0 || isOpen) && (
                        <TableRow className="hover:bg-transparent">
                          <TableCell />
                          <TableCell colSpan={6} className="space-y-2 whitespace-normal pb-3 pr-4 pt-0">
                            {pool.findings.map((f) => (
                              <Notice key={f.code} tone={SEVERITY_TONE[f.severity]}>
                                {f.message}
                              </Notice>
                            ))}
                            {isOpen && (
                              <PoolNodes
                                pool={pool}
                                onOpenObject={onOpenObject}
                                onEdit={(node) => setEditing({ node, source: pool.source })}
                              />
                            )}
                          </TableCell>
                        </TableRow>
                      )}
                    </Fragment>
                  );
                })}
              </TableBody>
            </Table>
          </FrameTable>
          </>
        </QueryState>
      </Frame>

      {data && <UpgradeReadiness view={data} crumbs={crumbs} />}

      <NodeEditDialog clusterId={clusterId} target={editing} onClose={() => setEditing(null)} />
    </>
  );
}

const POD_READ_LIMIT = 2000;
const TONE_RANK: Record<Status, number> = { error: 0, warn: 1, deploy: 2, info: 3, neutral: 4, ok: 5 };

/**
 * One tile per node, one cell per pod, coloured by the pod's own status. Its own
 * read of the pod list: a failure says so and draws nothing, so an unread list
 * is never an empty (healthy-looking) grid.
 */
function PodHeat({
  clusterId,
  pools,
  onOpenObject,
}: {
  clusterId: string;
  pools: NodePool[];
  onOpenObject?: (target: OpenObjectTarget) => void;
}) {
  const pods = useK8sResources(clusterId, "pods", { limit: POD_READ_LIMIT });
  const byNode = useMemo(() => {
    const map = new Map<string, { key: string; status: Status; label: string; namespace: string; name: string }[]>();
    for (const p of pods.data?.items ?? []) {
      const node = typeof p.detail.nodeName === "string" && p.detail.nodeName ? p.detail.nodeName : "";
      const list = map.get(node) ?? [];
      list.push({
        key: p.uid,
        status: k8sTone(p.status),
        label: `${p.namespace ?? ""}/${p.name} · ${p.status}`,
        namespace: p.namespace ?? "",
        name: p.name,
      });
      map.set(node, list);
    }
    for (const list of map.values()) list.sort((a, b) => TONE_RANK[a.status] - TONE_RANK[b.status]);
    return map;
  }, [pods.data]);

  if (pods.isLoading) return null;
  if (pods.isError) {
    return (
      <Notice tone="warn">
        <span className="font-medium">The pod list could not be read</span>{" "}
        <span className="text-muted-foreground">— the per-node pod map is not drawn.</span>
      </Notice>
    );
  }

  const nodes = pools.flatMap((pool) => pool.nodes);
  const unscheduled = byNode.get("") ?? [];
  const truncated = (pods.data?.items.length ?? 0) >= POD_READ_LIMIT;
  const open = (cells: { key: string; namespace: string; name: string }[]) => (key: string) => {
    const pod = cells.find((c) => c.key === key);
    if (pod) onOpenObject?.({ kind: "pods", namespace: pod.namespace, name: pod.name });
  };

  return (
    <div className="space-y-2">
      <div className="flex items-center justify-between text-xs">
        <span className="font-medium text-foreground">Pods by node</span>
        <span className="tabular-nums text-[11px] text-fg-subtle">each cell is a pod · worst first</span>
      </div>
      {truncated && (
        <Notice tone="warn">Only the first {POD_READ_LIMIT} pods are drawn — the cluster has more than one read returns.</Notice>
      )}
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
        {nodes.map((node) => {
          const cells = byNode.get(node.name) ?? [];
          const bad = cells.filter((c) => c.status === "error").length;
          const tone: Status = !node.ready ? "error" : node.cordoned ? "warn" : "ok";
          return (
            <div key={node.name} className="rounded-lg border border-border bg-elev-2 p-3">
              <div className="flex items-center justify-between gap-2 text-xs">
                <span className="flex min-w-0 items-center gap-2">
                  <StatusDot status={tone} />
                  <span className="truncate text-foreground">{node.name}</span>
                </span>
                <span className={cn("shrink-0 tabular-nums text-[11px]", bad > 0 ? "text-error" : "text-fg-subtle")}>
                  {bad > 0 ? `${bad} failing · ` : ""}
                  {cells.length} pods
                </span>
              </div>
              {cells.length === 0 ? (
                <p className="mt-2 text-[11px] text-fg-subtle">no pods read on this node</p>
              ) : (
                <StatusGrid className="mt-2" cells={cells} max={110} onSelect={onOpenObject ? open(cells) : undefined} />
              )}
            </div>
          );
        })}
        {unscheduled.length > 0 && (
          <div className="rounded-lg border border-border bg-elev-2 p-3">
            <div className="flex items-center justify-between gap-2 text-xs">
              <span className="flex items-center gap-2">
                <StatusDot status="warn" />
                <span className="text-foreground">not scheduled</span>
              </span>
              <span className="tabular-nums text-[11px] text-fg-subtle">{unscheduled.length} pods</span>
            </div>
            <StatusGrid className="mt-2" cells={unscheduled} max={110} onSelect={onOpenObject ? open(unscheduled) : undefined} />
          </div>
        )}
      </div>
    </div>
  );
}

function PoolNodes({
  pool,
  onOpenObject,
  onEdit,
}: {
  pool: NodePool;
  onOpenObject?: (target: OpenObjectTarget) => void;
  onEdit: (node: PoolNode) => void;
}) {
  return (
    <div className="space-y-2">
      {pool.taints.length > 0 && (
        <p className="text-xs text-muted-foreground">
          Every node here carries{" "}
          {pool.taints.map((t) => (
            <code key={`${t.key}:${t.effect}`} className="mr-1 font-mono text-[11px] text-foreground">
              {t.key}
              {t.value ? `=${t.value}` : ""}:{t.effect}
            </code>
          ))}
          — a pod must tolerate it to land in this pool.
        </p>
      )}
      <div className="overflow-x-auto rounded-lg border border-border bg-elev-2">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead className="pl-3">node</TableHead>
              <TableHead>state</TableHead>
              <TableHead>type · zone</TableHead>
              <TableHead>cpu</TableHead>
              <TableHead>memory</TableHead>
              <TableHead className="text-right">pods</TableHead>
              <TableHead className="text-right">age</TableHead>
              <TableHead className="pr-3 text-right">labels · taints</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {pool.nodes.map((node) => {
              const state = !node.ready ? (node.notReadyReason ?? "NotReady") : node.cordoned ? "cordoned" : "ready";
              const tone: Status = !node.ready ? "error" : node.cordoned ? "warn" : "ok";
              return (
                <TableRow key={node.name}>
                  <TableCell className="pl-3 text-xs">
                    <button
                      type="button"
                      className="text-foreground hover:text-primary"
                      onClick={() => onOpenObject?.({ kind: "nodes", namespace: "", name: node.name })}
                    >
                      {node.name}
                    </button>
                    <p className="tabular-nums text-[11px] text-fg-subtle">{node.kubeletVersion}</p>
                  </TableCell>
                  <TableCell>
                    <StatusPill status={tone} className="min-w-[74px] justify-center">
                      {state}
                    </StatusPill>
                  </TableCell>
                  <TableCell className="text-xs text-muted-foreground">
                    {node.instanceType ?? "—"}
                    <p className="text-[11px] text-fg-subtle">
                      {[node.zone, node.capacityType].filter(Boolean).join(" · ") || "—"}
                    </p>
                  </TableCell>
                  <TableCell>
                    <Meter measure={node.cpu} format={(n) => cores(n)} />
                  </TableCell>
                  <TableCell>
                    <Meter measure={node.memory} format={(n) => formatBytes(n)} />
                  </TableCell>
                  <TableCell className="text-right tabular-nums text-xs text-muted-foreground">
                    {node.pods.count ?? "—"}/{node.pods.capacity}
                  </TableCell>
                  <TableCell className="text-right tabular-nums text-[11px] text-fg-subtle">{relTime(node.createdAt)}</TableCell>
                  <TableCell className="pr-3 text-right">
                    <Button variant="ghost" size="sm" onClick={() => onEdit(node)}>
                      <Tag className="mr-1.5 size-3.5" />
                      {Object.keys(node.labels).filter((k) => !isOwnedNodeLabel(k)).length} ·{" "}
                      {node.taints.filter((t) => !isOwnedNodeTaint(t.key)).length}
                    </Button>
                  </TableCell>
                </TableRow>
              );
            })}
          </TableBody>
        </Table>
      </div>
    </div>
  );
}

function CopyCommand({ command }: { command: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <div className="flex items-start gap-2 rounded-md border border-border bg-elev-2 px-2.5 py-1.5">
      <pre className="min-w-0 flex-1 overflow-x-auto whitespace-pre-wrap break-all font-mono text-[11px] text-foreground">{command}</pre>
      <Button
        variant="ghost"
        size="icon-xs"
        title="Copy"
        onClick={async () => {
          try {
            await navigator.clipboard.writeText(command);
            setCopied(true);
            setTimeout(() => setCopied(false), 1500);
          } catch {
            /* clipboard blocked — the text is selectable */
          }
        }}
      >
        {copied ? <Check className="text-ok" /> : <Copy />}
      </Button>
    </div>
  );
}

function UpgradeReadiness({ view, crumbs }: { view: NonNullable<ReturnType<typeof useNodePools>["data"]>; crumbs: string[] }) {
  const failing = view.preflight.filter((c) => c.status === "fail").length;
  const unknown = view.preflight.filter((c) => c.status === "unknown").length;
  const warning = view.preflight.filter((c) => c.status === "warn").length;
  const verdict: { tone: Status; text: string } = failing
    ? { tone: "error", text: `${failing} blocker${failing === 1 ? "" : "s"}` }
    : unknown
      ? { tone: "neutral", text: `${unknown} not known` }
      : warning
        ? { tone: "warn", text: `${warning} to look at` }
        : { tone: "ok", text: "ready" };

  return (
    <Frame
      crumbs={[...crumbs, "upgrade readiness"]}
      right={
        <span className="flex items-center gap-2 text-xs text-muted-foreground">
          <StatusDot status={verdict.tone} />
          {verdict.text}
          <Meta parts={[view.version]} />
        </span>
      }
    >
      <p className="text-[13px] text-muted-foreground">
        Whether a node-by-node upgrade would go through right now. It does not know what the next version removes —
        the API server names deprecated APIs as warnings when a manifest is applied.
      </p>

      <ul className="divide-y divide-border overflow-hidden rounded-lg border border-border">
        {view.preflight.map((check) => (
          <li key={check.id} className="flex items-start gap-3 px-3 py-2.5">
            <StatusPill status={CHECK_TONE[check.status]} className="mt-0.5 w-[74px] justify-center">
              {check.status === "fail" ? "blocker" : check.status}
            </StatusPill>
            <div className="min-w-0 space-y-1 text-xs">
              <p className="text-foreground">{check.title}</p>
              <p className="text-muted-foreground">{check.message}</p>
              {check.items.length > 0 && <p className="break-words text-fg-subtle">{check.items.join(" · ")}</p>}
            </div>
          </li>
        ))}
      </ul>

      <div className="space-y-2">
        <p className="text-[13px] text-foreground">How this cluster is upgraded</p>
        <p className="text-xs text-muted-foreground">
          {view.runbook.owner} Ibrahim does not run it: it has no write access to a cloud account and no shell on a
          server. Run these where you have that access.
        </p>
        <ol className="space-y-2.5">
          {view.runbook.steps.map((step, i) => (
            <li key={`${i}-${step.title}`} className="space-y-1">
              <p className="text-xs text-foreground">
                <span className="mr-1.5 tabular-nums text-fg-subtle">{i + 1}.</span>
                {step.title}
                <span className="text-muted-foreground"> — {step.detail}</span>
              </p>
              {step.command && <CopyCommand command={step.command} />}
            </li>
          ))}
        </ol>
      </div>
    </Frame>
  );
}

// ---- labels + taints ---------------------------------------------------------------

let rowSeq = 0;
const rowId = () => `r${++rowSeq}`;

interface LabelRow {
  id: string;
  key: string;
  value: string;
}
type TaintRow = NodeTaintRow & { id: string };

function NodeEditDialog({
  clusterId,
  target,
  onClose,
}: {
  clusterId: string;
  target: { node: PoolNode; source: NodePoolSource } | null;
  onClose: () => void;
}) {
  if (!target) return null;
  return <NodeEditBody key={target.node.name} clusterId={clusterId} node={target.node} source={target.source} onClose={onClose} />;
}

/**
 * Changes the editable labels and taints ON the live Node and saves through the
 * shipped replace → dry run → diff flow, so the resourceVersion lock is §6's.
 * What the kubelet, the provider or the node controller owns is shown and not offered.
 */
function NodeEditBody({
  clusterId,
  node,
  source,
  onClose,
}: {
  clusterId: string;
  node: PoolNode;
  source: NodePoolSource;
  onClose: () => void;
}) {
  const lookup = useMemo(() => ({ kind: "nodes", namespace: "", name: node.name }), [node.name]);
  const editable = useK8sEditable(clusterId, lookup);
  const live = editable.data?.object;

  const [labels, setLabels] = useState<LabelRow[]>(() =>
    Object.entries(node.labels)
      .filter(([k]) => !isOwnedNodeLabel(k))
      .map(([key, value]) => ({ id: rowId(), key, value })),
  );
  const [taints, setTaints] = useState<TaintRow[]>(() =>
    node.taints.filter((t) => !isOwnedNodeTaint(t.key)).map((t) => ({ id: rowId(), ...t })),
  );
  const [attempted, setAttempted] = useState(false);
  const [manifest, setManifest] = useState<string | null>(null);

  const owned = Object.entries(node.labels).filter(([k]) => isOwnedNodeLabel(k));
  const ownedTaints = node.taints.filter((t) => isOwnedNodeTaint(t.key));
  const problem = validateNodeEdit(labels, taints);
  const evicts = taints.some(
    (t) => t.effect === "NoExecute" && !node.taints.some((x) => x.key === t.key && x.effect === "NoExecute"),
  );

  if (manifest !== null) {
    return (
      <ApplyManifestDialog
        clusterId={clusterId}
        open
        onClose={onClose}
        mode="replace"
        title={`Review changes · ${node.name}`}
        initialManifest={manifest}
      />
    );
  }

  const submit = () => {
    setAttempted(true);
    if (problem || !live) return;
    setManifest(mergeNodeEdit(live, labels, taints));
  };

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>Labels and taints · {node.name}</DialogTitle>
          <DialogDescription>
            Changes these on the live node and leaves everything else as it is. Nothing is saved until you review the
            server dry run.
          </DialogDescription>
        </DialogHeader>

        <div className="-mx-1 max-h-[68vh] space-y-4 overflow-y-auto px-1">
          {MANAGED.includes(source) && (
            <Notice tone="warn">
              This node belongs to a {SOURCE_LABEL[source]}. When the provider replaces it — an upgrade, a scale-down, a
              spot interruption — the new node will not have what you set here. For something that must last, set it on
              the pool in the provider.
            </Notice>
          )}
          {editable.isError && (
            <Notice tone="error">{isApiError(editable.error) ? editable.error.message : "Could not load the node"}</Notice>
          )}

          <section className="space-y-2">
            <div className="flex items-center justify-between">
              <h3 className="text-[13px] font-medium text-foreground">Labels</h3>
              <Button variant="outline" size="sm" onClick={() => setLabels((p) => [...p, { id: rowId(), key: "", value: "" }])}>
                <Plus className="mr-1.5 size-3.5" />
                Label
              </Button>
            </div>
            {labels.length === 0 && <p className="text-xs text-fg-subtle">No labels of your own on this node.</p>}
            {labels.map((row) => (
              <div key={row.id} className="flex items-center gap-2">
                <Input
                  value={row.key}
                  onChange={(e) => setLabels((p) => p.map((r) => (r.id === row.id ? { ...r, key: e.target.value } : r)))}
                  placeholder="team"
                  className="h-8 flex-1 text-xs"
                />
                <Input
                  value={row.value}
                  onChange={(e) => setLabels((p) => p.map((r) => (r.id === row.id ? { ...r, value: e.target.value } : r)))}
                  placeholder="value"
                  className="h-8 flex-1 text-xs"
                />
                <Button variant="ghost" size="icon-sm" onClick={() => setLabels((p) => p.filter((r) => r.id !== row.id))} title="Remove">
                  <Trash2 className="size-3.5" />
                </Button>
              </div>
            ))}
            {owned.length > 0 && (
              <details className="text-xs">
                <summary className="cursor-pointer text-fg-subtle">
                  {owned.length} set by the kubelet or the provider — shown, not editable
                </summary>
                <ul className="mt-1.5 space-y-0.5 text-muted-foreground">
                  {owned.map(([k, v]) => (
                    <li key={k} className="break-all">
                      {k}
                      <span className="text-fg-subtle"> = {v || "\"\""}</span>
                    </li>
                  ))}
                </ul>
              </details>
            )}
          </section>

          <section className="space-y-2">
            <div className="flex items-center justify-between">
              <h3 className="text-[13px] font-medium text-foreground">Taints</h3>
              <Button
                variant="outline"
                size="sm"
                onClick={() => setTaints((p) => [...p, { id: rowId(), key: "", value: "", effect: "NoSchedule" }])}
              >
                <Plus className="mr-1.5 size-3.5" />
                Taint
              </Button>
            </div>
            <p className="text-xs text-muted-foreground">
              A taint keeps pods off this node unless they tolerate it. NoSchedule stops new pods; NoExecute also removes
              the ones already running.
            </p>
            {taints.map((row) => (
              <div key={row.id} className="flex items-center gap-2">
                <Input
                  value={row.key}
                  onChange={(e) => setTaints((p) => p.map((r) => (r.id === row.id ? { ...r, key: e.target.value } : r)))}
                  placeholder="dedicated"
                  className="h-8 flex-1 text-xs"
                />
                <Input
                  value={row.value}
                  onChange={(e) => setTaints((p) => p.map((r) => (r.id === row.id ? { ...r, value: e.target.value } : r)))}
                  placeholder="value (optional)"
                  className="h-8 flex-1 text-xs"
                />
                <select
                  value={row.effect}
                  onChange={(e) => setTaints((p) => p.map((r) => (r.id === row.id ? { ...r, effect: e.target.value } : r)))}
                  className="h-8 rounded-md border border-border bg-elev-2 px-2 text-xs text-foreground"
                  aria-label="Effect"
                >
                  {TAINT_EFFECTS.map((e) => (
                    <option key={e} value={e}>
                      {e}
                    </option>
                  ))}
                </select>
                <Button variant="ghost" size="icon-sm" onClick={() => setTaints((p) => p.filter((r) => r.id !== row.id))} title="Remove">
                  <Trash2 className="size-3.5" />
                </Button>
              </div>
            ))}
            {ownedTaints.length > 0 && (
              <p className="text-xs text-fg-subtle">
                Managed by the node controller, left as they are:{" "}
                {ownedTaints.map((t) => `${t.key}:${t.effect}`).join(", ")}. Cordon and uncordon from the node&apos;s own
                actions.
              </p>
            )}
            {evicts && (
              <Notice tone="warn">
                A new NoExecute taint evicts every pod on this node that does not tolerate it, as soon as it is saved.
              </Notice>
            )}
          </section>

          {attempted && problem && <Notice tone="error">{problem}</Notice>}
        </div>

        <DialogFooter>
          <Button variant="outline" onClick={onClose}>
            Cancel
          </Button>
          <Button onClick={submit} disabled={editable.isLoading || !live}>
            {editable.isLoading && <Loader2 className="mr-2 size-4 animate-spin" />}
            Review changes
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
