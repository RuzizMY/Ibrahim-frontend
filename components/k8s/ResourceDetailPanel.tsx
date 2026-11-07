"use client";

// One object, everything a debugging session needs about it (PLAN_5 K1).
//
// The layout follows the question order of an actual incident: what is it doing
// right now (containers + their last exit reason), what did the cluster say about
// it (events), what did it print (logs, including the container that already
// died), and finally the raw object. The owner chain sits at the top because
// "which Deployment owns this crashing pod" is usually the real question.

import { useState } from "react";
import { FilePen, Loader2, Pencil, RefreshCw, TerminalSquare } from "lucide-react";

import { QueryState } from "@/components/api/QueryState";
import { Meta, Panel } from "@/components/ops";
import { Button } from "@/components/ui/button";
import { JsonViewer } from "@/components/ui/json-viewer";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { useK8sEvents, useK8sLogs, useK8sOwners, useK8sResource } from "@/hooks/api/useK8s";
import type { K8sVerb, PodContainerSummary, ResourceSummary } from "@/lib/api/endpoints/k8s";
import { editableKindFor } from "@/lib/k8s-manifests";
import { cn } from "@/lib/utils";
import { EditResourceDialog } from "./CreateResourceDialog";
import { EditObjectDialog, type OpenObjectTarget } from "./ApplyManifestDialog";
import { OperationDialog, verbsForKind, type OperationTarget } from "./OperationDialog";
import { relTime, StatusBadge } from "./shared";

interface Props {
  clusterId: string;
  kind: string;
  namespace: string;
  name: string;
  onNavigate?: (row: { kind: string; namespace: string; name: string }) => void;
  /** open a pod-exec session against this object — wired by the cluster page */
  onOpenShell?: (target: { namespace: string; pod: string; container?: string }) => void;
  /** open on this tab — an issue's "View logs" lands on the logs, not the events */
  initialTab?: "containers" | "events" | "logs" | "yaml";
  /** start the logs on the container that already exited (the crashloop case) */
  previousLogs?: boolean;
}

const VERB_LABEL: Record<K8sVerb, string> = {
  restart: "Restart",
  scale: "Scale",
  "rollout-undo": "Roll back",
  delete: "Delete",
  cordon: "Cordon",
  uncordon: "Uncordon",
  drain: "Drain",
  "trigger-cronjob": "Run now",
  "edit-configmap": "Edit",
};

function Field({ label, value }: { label: string; value: React.ReactNode }) {
  return (
    <div className="flex items-baseline justify-between gap-4 py-1 text-xs">
      <span className="text-[11px] text-fg-subtle">{label}</span>
      <span className="min-w-0 truncate text-right tabular-nums text-foreground">{value ?? "—"}</span>
    </div>
  );
}

function ContainerRow({ container }: { container: PodContainerSummary }) {
  const bad = !container.ready || container.restartCount > 0;
  return (
    <Panel>
      <div className="flex items-center justify-between gap-2">
        <span className="truncate text-xs font-medium text-foreground">{container.name}</span>
        <StatusBadge status={container.ready ? "Ready" : (container.reason ?? container.state ?? "NotReady")} />
      </div>
      <p className="mt-1.5 break-all text-[11px] text-muted-foreground">{container.image ?? "—"}</p>
      <div className="mt-1.5 flex flex-wrap gap-x-3 gap-y-1 tabular-nums text-[11px] text-fg-subtle">
        <span className={cn(container.restartCount > 0 && "text-warn")}>
          restarts {container.restartCount}
        </span>
        {container.exitCode !== null && <span className={cn(bad && "text-error")}>exit {container.exitCode}</span>}
        {container.lastTerminationReason && <span>last: {container.lastTerminationReason}</span>}
      </div>
    </Panel>
  );
}

function LogsTab({
  clusterId,
  namespace,
  pod,
  containers,
  initialPrevious = false,
}: {
  clusterId: string;
  namespace: string;
  pod: string;
  containers: PodContainerSummary[];
  initialPrevious?: boolean;
}) {
  const [container, setContainer] = useState<string>(containers[0]?.name ?? "");
  const [previous, setPrevious] = useState(initialPrevious);
  const logs = useK8sLogs(clusterId, {
    namespace,
    pod,
    ...(container ? { container } : {}),
    previous,
    tailLines: 500,
  });

  return (
    <div className="space-y-2">
      <div className="flex items-end gap-2">
        <div className="flex-1 space-y-1">
          <Label className="text-[11px] font-normal text-fg-subtle">Container</Label>
          <Select value={container} onValueChange={(v) => setContainer(v ?? "")}>
            <SelectTrigger size="sm">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {containers.map((c) => (
                <SelectItem key={c.name} value={c.name}>
                  {c.name}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
        {/* the crashloop case: the interesting output belongs to the container that
            already exited, and it is gone from the current one */}
        <Button
          variant={previous ? "default" : "outline"}
          size="sm"
          onClick={() => setPrevious((p) => !p)}
          title="Read the logs of the previous terminated container"
        >
          Previous
        </Button>
        <Button variant="ghost" size="icon-sm" onClick={() => logs.refetch()} title="Refresh">
          {logs.isFetching ? <Loader2 className="size-3.5 animate-spin" /> : <RefreshCw className="size-3.5" />}
        </Button>
      </div>
      <QueryState
        isLoading={logs.isLoading}
        isError={logs.isError}
        error={logs.error}
        isEmpty={!logs.isLoading && !logs.data?.logs}
        emptyTitle="No log output"
        emptyText={previous ? "This container has no previous instance." : "The container has not written anything yet."}
      >
        <pre className="max-h-96 overflow-auto rounded-lg border border-border bg-card p-3 font-mono text-[11px] leading-5 whitespace-pre-wrap text-muted-foreground">
          {logs.data?.logs}
        </pre>
      </QueryState>
    </div>
  );
}

export function ResourceDetailPanel({
  clusterId,
  kind,
  namespace,
  name,
  onNavigate,
  onOpenShell,
  initialTab,
  previousLogs,
}: Props) {
  const [operation, setOperation] = useState<OperationTarget | null>(null);
  const [editing, setEditing] = useState<OpenObjectTarget | null>(null);
  // Ingress and Service have a form (§7 · §8); every kind has the YAML editor
  const [formEditing, setFormEditing] = useState<OpenObjectTarget | null>(null);
  const formKind = editableKindFor(kind);
  const detail = useK8sResource(clusterId, kind, namespace, name);
  const owners = useK8sOwners(clusterId, kind, namespace, name, Boolean(namespace));
  const events = useK8sEvents(
    clusterId,
    { namespace, name, limit: 50 },
    Boolean(namespace),
  );

  const summary: ResourceSummary | undefined = detail.data?.summary;
  const isPod = kind === "pods";
  const containers = (summary?.detail.containers as PodContainerSummary[] | undefined) ?? [];

  return (
    <div className="min-w-0 space-y-3 p-4">
      <QueryState isLoading={detail.isLoading} isError={detail.isError} error={detail.error}>
        {summary && (
          <>
            <div className="space-y-2">
              <div className="flex items-center justify-between gap-2">
                <StatusBadge status={summary.status} />
                <span className="tabular-nums text-[11px] text-fg-subtle">{relTime(summary.createdAt)} old</span>
              </div>
              <Panel className="py-2">
                <Field label="Kind" value={summary.kind} />
                <Field label="Namespace" value={summary.namespace ?? "cluster-scoped"} />
                {isPod && <Field label="Node" value={String(summary.detail.nodeName ?? "—")} />}
                {isPod && <Field label="Pod IP" value={String(summary.detail.podIP ?? "—")} />}
                {isPod && <Field label="Ready" value={String(summary.detail.ready ?? "—")} />}
                {isPod && <Field label="Restarts" value={String(summary.detail.restarts ?? 0)} />}
              </Panel>
            </div>

            {/* actions before the tabs: during an incident the reason for opening
                this panel is usually to do something, not to read more */}
            <div className="flex flex-wrap gap-2">
              {verbsForKind(kind).map((verb) => (
                <Button
                  key={verb}
                  variant="outline"
                  size="sm"
                  className={cn((verb === "delete" || verb === "drain") && "text-error hover:bg-error/12 hover:text-error")}
                  onClick={() =>
                    setOperation({
                      verb,
                      kind,
                      namespace: summary.namespace ?? "",
                      name: summary.name,
                      currentReplicas: Number(summary.detail.replicas ?? 0),
                    })
                  }
                >
                  {VERB_LABEL[verb]}
                </Button>
              ))}
              {formKind && (
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => setFormEditing({ kind, namespace: summary.namespace ?? "", name: summary.name })}
                >
                  <Pencil className="mr-1.5 size-3.5" />
                  Edit
                </Button>
              )}
              {/* events are the cluster's record, not something an operator edits */}
              {kind !== "events" && (
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => setEditing({ kind, namespace: summary.namespace ?? "", name: summary.name })}
                >
                  <FilePen className="mr-1.5 size-3.5" />
                  Edit YAML
                </Button>
              )}
              {isPod && onOpenShell && (
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() =>
                    onOpenShell({
                      namespace: summary.namespace ?? "",
                      pod: summary.name,
                      ...(containers[0] ? { container: containers[0].name } : {}),
                    })
                  }
                >
                  <TerminalSquare className="mr-1.5 size-3.5" />
                  Shell
                </Button>
              )}
            </div>

            {(owners.data?.items.length ?? 0) > 0 && (
              <div className="space-y-1">
                <Label className="text-[11px] font-normal text-fg-subtle">Owned by</Label>
                <div className="flex flex-wrap gap-2">
                  {owners.data!.items.map((o) => (
                    <Button
                      key={`${o.kind}/${o.name}`}
                      variant="outline"
                      size="sm"
                      onClick={() =>
                        onNavigate?.({
                          kind: `${o.kind.toLowerCase()}s`,
                          namespace: o.namespace ?? namespace,
                          name: o.name,
                        })
                      }
                    >
                      {o.kind}/{o.name}
                    </Button>
                  ))}
                </div>
              </div>
            )}

            <Tabs defaultValue={initialTab && (isPod || (initialTab !== "logs" && initialTab !== "containers")) ? initialTab : isPod ? "containers" : "events"}>
              <TabsList>
                {isPod && <TabsTrigger value="containers">Containers</TabsTrigger>}
                <TabsTrigger value="events">Events</TabsTrigger>
                {isPod && <TabsTrigger value="logs">Logs</TabsTrigger>}
                <TabsTrigger value="yaml">Object</TabsTrigger>
              </TabsList>

              {isPod && (
                <TabsContent value="containers" className="space-y-2 pt-3">
                  {containers.map((c) => (
                    <ContainerRow key={c.name} container={c} />
                  ))}
                </TabsContent>
              )}

              <TabsContent value="events" className="pt-3">
                <QueryState
                  isLoading={events.isLoading}
                  isError={events.isError}
                  error={events.error}
                  isEmpty={(events.data?.items.length ?? 0) === 0}
                  emptyTitle="No events"
                  emptyText="The cluster has nothing recent to say about this object."
                >
                  <ul>
                    {(events.data?.items ?? []).map((ev) => (
                      <li key={ev.uid || `${ev.name}`} className="space-y-1 border-b border-border py-2.5 last:border-b-0">
                        <div className="flex items-center justify-between gap-2">
                          <StatusBadge status={String(ev.detail.type ?? "Normal")} fixed />
                          <Meta
                            parts={[
                              `${relTime(ev.detail.lastTimestamp as string | null)} ago`,
                              Number(ev.detail.count ?? 1) > 1 ? `×${ev.detail.count}` : null,
                            ]}
                          />
                        </div>
                        <p className="text-xs text-foreground">{String(ev.detail.reason ?? "")}</p>
                        <p className="text-xs text-muted-foreground">{String(ev.detail.message ?? "")}</p>
                      </li>
                    ))}
                  </ul>
                </QueryState>
              </TabsContent>

              {isPod && (
                <TabsContent value="logs" className="pt-3">
                  <LogsTab
                    clusterId={clusterId}
                    namespace={namespace}
                    pod={name}
                    containers={containers}
                    initialPrevious={previousLogs ?? false}
                  />
                </TabsContent>
              )}

              <TabsContent value="yaml" className="pt-3">
                <div className="max-h-96 overflow-auto rounded-lg border border-border bg-card p-3">
                  <JsonViewer data={detail.data?.object} initiallyExpanded={false} />
                </div>
              </TabsContent>
            </Tabs>
          </>
        )}
      </QueryState>

      <OperationDialog clusterId={clusterId} target={operation} onClose={() => setOperation(null)} />
      <EditObjectDialog clusterId={clusterId} target={editing} onClose={() => setEditing(null)} />
      {formKind && (
        <EditResourceDialog
          clusterId={clusterId}
          kind={formKind}
          target={formEditing}
          namespaces={[]}
          onClose={() => setFormEditing(null)}
          onEditYaml={(target) => {
            setFormEditing(null);
            setEditing(target);
          }}
        />
      )}
    </div>
  );
}
