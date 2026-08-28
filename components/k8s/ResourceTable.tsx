"use client";

// Generic resource table (PLAN_5 K1).
//
// The backend returns one summary shape for every kind, so this component knows
// how to render a kind it has no column definition for: name, namespace, status,
// age. The `COLUMNS` map only adds the two or three columns that make a specific
// kind readable — it is an enhancement, never a requirement.

import type { ReactNode } from "react";
import { QueryState } from "@/components/api/QueryState";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import type { ResourceSummary } from "@/lib/api/endpoints/k8s";
import { cn } from "@/lib/utils";
import { ReadyRatio, relTime, StatusBadge } from "./shared";

interface Column {
  key: string;
  label: string;
  className?: string;
  render: (row: ResourceSummary) => ReactNode;
}

const num = (row: ResourceSummary, key: string): number => Number(row.detail[key] ?? 0);
const text = (row: ResourceSummary, key: string): string => {
  const value = row.detail[key];
  if (value === null || value === undefined || value === "") return "—";
  return String(value);
};
const list = (row: ResourceSummary, key: string): string[] => {
  const value = row.detail[key];
  return Array.isArray(value) ? value.map(String) : [];
};

const imagesCell = (row: ResourceSummary): ReactNode => {
  const images = list(row, "images");
  if (images.length === 0) return <span className="text-muted-foreground">—</span>;
  return (
    <span className="font-mono text-xs" title={images.join("\n")}>
      {images[0]!.split("/").pop()}
      {images.length > 1 ? ` +${images.length - 1}` : ""}
    </span>
  );
};

const COLUMNS: Record<string, Column[]> = {
  pods: [
    { key: "ready", label: "Ready", render: (r) => <span className="tabular-nums">{text(r, "ready")}</span> },
    {
      key: "restarts",
      label: "Restarts",
      render: (r) => {
        const n = num(r, "restarts");
        return <span className={cn("tabular-nums", n > 0 && "text-amber-500")}>{n}</span>;
      },
    },
    { key: "node", label: "Node", render: (r) => <span className="font-mono text-xs">{text(r, "nodeName")}</span> },
    { key: "ip", label: "IP", render: (r) => <span className="font-mono text-xs">{text(r, "podIP")}</span> },
  ],
  deployments: [
    { key: "ready", label: "Ready", render: (r) => <ReadyRatio ready={num(r, "readyReplicas")} want={num(r, "replicas")} /> },
    { key: "updated", label: "Up-to-date", render: (r) => <span className="tabular-nums">{num(r, "updatedReplicas")}</span> },
    { key: "available", label: "Available", render: (r) => <span className="tabular-nums">{num(r, "availableReplicas")}</span> },
    { key: "images", label: "Image", render: imagesCell },
  ],
  statefulsets: [
    { key: "ready", label: "Ready", render: (r) => <ReadyRatio ready={num(r, "readyReplicas")} want={num(r, "replicas")} /> },
    { key: "service", label: "Service", render: (r) => text(r, "serviceName") },
    { key: "images", label: "Image", render: imagesCell },
  ],
  daemonsets: [
    { key: "ready", label: "Ready", render: (r) => <ReadyRatio ready={num(r, "ready")} want={num(r, "desired")} /> },
    { key: "available", label: "Available", render: (r) => <span className="tabular-nums">{num(r, "available")}</span> },
    { key: "misscheduled", label: "Misscheduled", render: (r) => <span className="tabular-nums">{num(r, "misscheduled")}</span> },
    { key: "images", label: "Image", render: imagesCell },
  ],
  replicasets: [
    { key: "ready", label: "Ready", render: (r) => <ReadyRatio ready={num(r, "readyReplicas")} want={num(r, "replicas")} /> },
    { key: "revision", label: "Revision", render: (r) => text(r, "revision") },
    { key: "images", label: "Image", render: imagesCell },
  ],
  jobs: [
    { key: "completions", label: "Completions", render: (r) => `${num(r, "succeeded")}/${text(r, "completions")}` },
    { key: "failed", label: "Failed", render: (r) => <span className={cn("tabular-nums", num(r, "failed") > 0 && "text-destructive")}>{num(r, "failed")}</span> },
    { key: "duration", label: "Started", render: (r) => relTime(r.detail.startTime as string | null) },
  ],
  cronjobs: [
    { key: "schedule", label: "Schedule", render: (r) => <span className="font-mono text-xs">{text(r, "schedule")}</span> },
    { key: "last", label: "Last run", render: (r) => relTime(r.detail.lastScheduleTime as string | null) },
    { key: "active", label: "Active", render: (r) => <span className="tabular-nums">{num(r, "activeJobs")}</span> },
  ],
  nodes: [
    { key: "roles", label: "Roles", render: (r) => list(r, "roles").join(", ") || "worker" },
    { key: "version", label: "Version", render: (r) => <span className="font-mono text-xs">{text(r, "kubeletVersion")}</span> },
    { key: "ip", label: "Internal IP", render: (r) => <span className="font-mono text-xs">{text(r, "internalIP")}</span> },
    { key: "os", label: "OS", render: (r) => <span className="text-xs text-muted-foreground">{text(r, "os")}</span> },
  ],
  services: [
    { key: "type", label: "Type", render: (r) => text(r, "type") },
    { key: "clusterIP", label: "Cluster IP", render: (r) => <span className="font-mono text-xs">{text(r, "clusterIP")}</span> },
    { key: "external", label: "External", render: (r) => <span className="font-mono text-xs">{list(r, "externalIPs").join(", ") || "—"}</span> },
    {
      key: "ports",
      label: "Ports",
      render: (r) => {
        const ports = (r.detail.ports as Array<{ port: number; protocol: string }> | undefined) ?? [];
        return <span className="font-mono text-xs">{ports.map((p) => `${p.port}/${p.protocol}`).join(", ") || "—"}</span>;
      },
    },
  ],
  ingresses: [
    { key: "class", label: "Class", render: (r) => text(r, "ingressClass") },
    { key: "hosts", label: "Hosts", render: (r) => <span className="font-mono text-xs">{list(r, "hosts").join(", ") || "*"}</span> },
    { key: "address", label: "Address", render: (r) => <span className="font-mono text-xs">{list(r, "address").join(", ") || "—"}</span> },
  ],
  persistentvolumeclaims: [
    { key: "capacity", label: "Capacity", render: (r) => text(r, "capacity") },
    { key: "class", label: "Storage class", render: (r) => text(r, "storageClass") },
    { key: "volume", label: "Volume", render: (r) => <span className="font-mono text-xs">{text(r, "volumeName")}</span> },
  ],
  persistentvolumes: [
    { key: "capacity", label: "Capacity", render: (r) => text(r, "capacity") },
    { key: "claim", label: "Claim", render: (r) => <span className="font-mono text-xs">{text(r, "claim")}</span> },
    { key: "reclaim", label: "Reclaim", render: (r) => text(r, "reclaimPolicy") },
  ],
  storageclasses: [
    { key: "provisioner", label: "Provisioner", render: (r) => <span className="font-mono text-xs">{text(r, "provisioner")}</span> },
    { key: "binding", label: "Binding", render: (r) => text(r, "volumeBindingMode") },
  ],
  horizontalpodautoscalers: [
    { key: "target", label: "Target", render: (r) => <span className="font-mono text-xs">{text(r, "target")}</span> },
    { key: "replicas", label: "Replicas", render: (r) => `${text(r, "currentReplicas")} → ${text(r, "desiredReplicas")}` },
    { key: "bounds", label: "Min / Max", render: (r) => `${text(r, "minReplicas")} / ${text(r, "maxReplicas")}` },
  ],
  poddisruptionbudgets: [
    { key: "min", label: "Min available", render: (r) => text(r, "minAvailable") },
    { key: "healthy", label: "Healthy", render: (r) => <ReadyRatio ready={num(r, "currentHealthy")} want={num(r, "desiredHealthy")} /> },
    { key: "allowed", label: "Disruptions", render: (r) => <span className="tabular-nums">{text(r, "disruptionsAllowed")}</span> },
  ],
  configmaps: [{ key: "keys", label: "Keys", render: (r) => <span className="tabular-nums">{list(r, "keys").length}</span> }],
  secrets: [
    { key: "type", label: "Type", render: (r) => <span className="font-mono text-xs">{text(r, "type")}</span> },
    // values are redacted server-side; the count is the whole point of the column
    { key: "keys", label: "Keys", render: (r) => <span className="tabular-nums">{list(r, "keys").length}</span> },
  ],
  namespaces: [{ key: "phase", label: "Phase", render: (r) => text(r, "phase") }],
  crds: [
    { key: "group", label: "Group", render: (r) => <span className="font-mono text-xs">{text(r, "group")}</span> },
    { key: "kind", label: "Kind", render: (r) => text(r, "kind") },
    { key: "scope", label: "Scope", render: (r) => text(r, "scope") },
  ],
  events: [
    { key: "reason", label: "Reason", render: (r) => text(r, "reason") },
    {
      key: "object",
      label: "Object",
      render: (r) => {
        const io = r.detail.involvedObject as { kind?: string; name?: string } | undefined;
        return <span className="font-mono text-xs">{io?.kind ? `${io.kind}/${io.name}` : "—"}</span>;
      },
    },
    { key: "message", label: "Message", className: "max-w-md", render: (r) => <span className="text-xs">{text(r, "message")}</span> },
    { key: "count", label: "Count", render: (r) => <span className="tabular-nums">{text(r, "count")}</span> },
  ],
};

interface ResourceTableProps {
  kind: string;
  items: ResourceSummary[];
  isLoading: boolean;
  isError?: boolean;
  error?: unknown;
  /** hidden for a single-namespace view and for cluster-scoped kinds */
  showNamespace?: boolean;
  onSelect?: (row: ResourceSummary) => void;
  selectedName?: string | null;
  emptyTitle?: string;
}

export function ResourceTable({
  kind,
  items,
  isLoading,
  isError,
  error,
  showNamespace = true,
  onSelect,
  selectedName,
  emptyTitle,
}: ResourceTableProps) {
  const extra = COLUMNS[kind] ?? [];
  // events carry their timestamp in `detail`; every other kind ages off creation
  const ageOf = (row: ResourceSummary) =>
    kind === "events" ? relTime(row.detail.lastTimestamp as string | null) : relTime(row.createdAt);

  return (
    <QueryState
      isLoading={isLoading}
      isError={isError}
      error={error}
      isEmpty={items.length === 0}
      emptyTitle={emptyTitle ?? `No ${kind}`}
      emptyText="Nothing matches the current namespace or selector."
    >
      <div className="overflow-x-auto">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Name</TableHead>
              {showNamespace && <TableHead>Namespace</TableHead>}
              <TableHead>Status</TableHead>
              {extra.map((c) => (
                <TableHead key={c.key}>{c.label}</TableHead>
              ))}
              <TableHead className="text-right">Age</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {items.map((row) => (
              <TableRow
                key={`${row.namespace ?? ""}/${row.name}`}
                onClick={onSelect ? () => onSelect(row) : undefined}
                className={cn(
                  onSelect && "cursor-pointer",
                  selectedName === row.name && "bg-muted/50",
                )}
              >
                <TableCell className="font-medium">{row.name}</TableCell>
                {showNamespace && (
                  <TableCell className="text-muted-foreground">{row.namespace ?? "—"}</TableCell>
                )}
                <TableCell>
                  <StatusBadge status={row.status} />
                </TableCell>
                {extra.map((c) => (
                  <TableCell key={c.key} className={c.className}>
                    {c.render(row)}
                  </TableCell>
                ))}
                <TableCell className="text-right text-muted-foreground tabular-nums">{ageOf(row)}</TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </div>
    </QueryState>
  );
}
