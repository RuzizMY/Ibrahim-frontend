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
  if (images.length === 0) return <span className="text-fg-subtle">—</span>;
  return (
    <span className="tabular-nums text-xs text-muted-foreground" title={images.join("\n")}>
      {images[0]!.split("/").pop()}
      {images.length > 1 ? ` +${images.length - 1}` : ""}
    </span>
  );
};

const COLUMNS: Record<string, Column[]> = {
  pods: [
    { key: "ready", label: "ready", render: (r) => <span className="tabular-nums">{text(r, "ready")}</span> },
    {
      key: "restarts",
      label: "restarts",
      render: (r) => {
        const n = num(r, "restarts");
        return <span className={cn("tabular-nums", n > 0 && "text-warn")}>{n}</span>;
      },
    },
    { key: "node", label: "node", render: (r) => <span className="tabular-nums text-xs text-muted-foreground">{text(r, "nodeName")}</span> },
    { key: "ip", label: "ip", render: (r) => <span className="tabular-nums text-xs text-muted-foreground">{text(r, "podIP")}</span> },
  ],
  deployments: [
    { key: "ready", label: "ready", render: (r) => <ReadyRatio ready={num(r, "readyReplicas")} want={num(r, "replicas")} /> },
    { key: "updated", label: "up-to-date", render: (r) => <span className="tabular-nums">{num(r, "updatedReplicas")}</span> },
    { key: "available", label: "available", render: (r) => <span className="tabular-nums">{num(r, "availableReplicas")}</span> },
    { key: "images", label: "image", render: imagesCell },
  ],
  statefulsets: [
    { key: "ready", label: "ready", render: (r) => <ReadyRatio ready={num(r, "readyReplicas")} want={num(r, "replicas")} /> },
    { key: "service", label: "service", render: (r) => text(r, "serviceName") },
    { key: "images", label: "image", render: imagesCell },
  ],
  daemonsets: [
    { key: "ready", label: "ready", render: (r) => <ReadyRatio ready={num(r, "ready")} want={num(r, "desired")} /> },
    { key: "available", label: "available", render: (r) => <span className="tabular-nums">{num(r, "available")}</span> },
    { key: "misscheduled", label: "misscheduled", render: (r) => <span className="tabular-nums">{num(r, "misscheduled")}</span> },
    { key: "images", label: "image", render: imagesCell },
  ],
  replicasets: [
    { key: "ready", label: "ready", render: (r) => <ReadyRatio ready={num(r, "readyReplicas")} want={num(r, "replicas")} /> },
    { key: "revision", label: "revision", render: (r) => text(r, "revision") },
    { key: "images", label: "image", render: imagesCell },
  ],
  jobs: [
    { key: "completions", label: "completions", render: (r) => `${num(r, "succeeded")}/${text(r, "completions")}` },
    { key: "failed", label: "failed", render: (r) => <span className={cn("tabular-nums", num(r, "failed") > 0 && "text-error")}>{num(r, "failed")}</span> },
    { key: "duration", label: "started", render: (r) => relTime(r.detail.startTime as string | null) },
  ],
  cronjobs: [
    { key: "schedule", label: "schedule", render: (r) => <code className="font-mono text-[11px]">{text(r, "schedule")}</code> },
    { key: "last", label: "last run", render: (r) => relTime(r.detail.lastScheduleTime as string | null) },
    { key: "active", label: "active", render: (r) => <span className="tabular-nums">{num(r, "activeJobs")}</span> },
  ],
  nodes: [
    { key: "roles", label: "roles", render: (r) => list(r, "roles").join(", ") || "worker" },
    { key: "version", label: "version", render: (r) => <span className="tabular-nums text-xs text-muted-foreground">{text(r, "kubeletVersion")}</span> },
    { key: "ip", label: "internal ip", render: (r) => <span className="tabular-nums text-xs text-muted-foreground">{text(r, "internalIP")}</span> },
    { key: "os", label: "os", render: (r) => <span className="text-xs text-muted-foreground">{text(r, "os")}</span> },
  ],
  services: [
    { key: "type", label: "type", render: (r) => text(r, "type") },
    { key: "clusterIP", label: "cluster ip", render: (r) => <span className="tabular-nums text-xs text-muted-foreground">{text(r, "clusterIP")}</span> },
    { key: "external", label: "external", render: (r) => <span className="tabular-nums text-xs text-muted-foreground">{list(r, "externalIPs").join(", ") || "—"}</span> },
    {
      key: "ports",
      label: "ports",
      render: (r) => {
        const ports = (r.detail.ports as Array<{ port: number; protocol: string }> | undefined) ?? [];
        return <span className="tabular-nums text-xs text-muted-foreground">{ports.map((p) => `${p.port}/${p.protocol}`).join(", ") || "—"}</span>;
      },
    },
  ],
  ingresses: [
    { key: "class", label: "class", render: (r) => text(r, "ingressClass") },
    { key: "hosts", label: "hosts", render: (r) => <span className="tabular-nums text-xs text-muted-foreground">{list(r, "hosts").join(", ") || "*"}</span> },
    { key: "address", label: "address", render: (r) => <span className="tabular-nums text-xs text-muted-foreground">{list(r, "address").join(", ") || "—"}</span> },
  ],
  networkpolicies: [
    {
      key: "selector",
      label: "applies to",
      render: (r) => {
        const selector = Object.entries((r.detail.podSelector as Record<string, string> | undefined) ?? {});
        return (
          <span className="tabular-nums text-xs text-muted-foreground">
            {r.detail.selectsAll ? "every pod" : selector.map(([k, v]) => `${k}=${v}`).join(", ") || "expression selector"}
          </span>
        );
      },
    },
    { key: "types", label: "restricts", render: (r) => list(r, "policyTypes").join(" + ").toLowerCase() || "—" },
    {
      key: "rules",
      label: "allow rules",
      // zero rules on a restricted direction is "deny all" — the number is the whole story
      render: (r) => <span className="tabular-nums">{num(r, "ingressRules")} in · {num(r, "egressRules")} out</span>,
    },
  ],
  persistentvolumeclaims: [
    { key: "capacity", label: "capacity", render: (r) => text(r, "capacity") },
    { key: "class", label: "storage class", render: (r) => text(r, "storageClass") },
    { key: "volume", label: "volume", render: (r) => <span className="tabular-nums text-xs text-muted-foreground">{text(r, "volumeName")}</span> },
  ],
  persistentvolumes: [
    { key: "capacity", label: "capacity", render: (r) => text(r, "capacity") },
    { key: "claim", label: "claim", render: (r) => <span className="tabular-nums text-xs text-muted-foreground">{text(r, "claim")}</span> },
    { key: "reclaim", label: "reclaim", render: (r) => text(r, "reclaimPolicy") },
  ],
  storageclasses: [
    { key: "provisioner", label: "provisioner", render: (r) => <span className="tabular-nums text-xs text-muted-foreground">{text(r, "provisioner")}</span> },
    { key: "binding", label: "binding", render: (r) => text(r, "volumeBindingMode") },
  ],
  horizontalpodautoscalers: [
    { key: "target", label: "target", render: (r) => <span className="tabular-nums text-xs text-muted-foreground">{text(r, "target")}</span> },
    { key: "replicas", label: "replicas", render: (r) => `${text(r, "currentReplicas")} → ${text(r, "desiredReplicas")}` },
    { key: "bounds", label: "min / max", render: (r) => `${text(r, "minReplicas")} / ${text(r, "maxReplicas")}` },
  ],
  poddisruptionbudgets: [
    { key: "min", label: "min available", render: (r) => text(r, "minAvailable") },
    { key: "healthy", label: "healthy", render: (r) => <ReadyRatio ready={num(r, "currentHealthy")} want={num(r, "desiredHealthy")} /> },
    { key: "allowed", label: "disruptions", render: (r) => <span className="tabular-nums">{text(r, "disruptionsAllowed")}</span> },
  ],
  configmaps: [{ key: "keys", label: "keys", render: (r) => <span className="tabular-nums">{list(r, "keys").length}</span> }],
  secrets: [
    { key: "type", label: "type", render: (r) => <span className="tabular-nums text-xs text-muted-foreground">{text(r, "type")}</span> },
    // values are redacted server-side; the count is the whole point of the column
    { key: "keys", label: "keys", render: (r) => <span className="tabular-nums">{list(r, "keys").length}</span> },
  ],
  namespaces: [{ key: "phase", label: "phase", render: (r) => text(r, "phase") }],
  crds: [
    { key: "group", label: "group", render: (r) => <span className="tabular-nums text-xs text-muted-foreground">{text(r, "group")}</span> },
    { key: "kind", label: "kind", render: (r) => text(r, "kind") },
    { key: "scope", label: "scope", render: (r) => text(r, "scope") },
  ],
  events: [
    { key: "reason", label: "reason", render: (r) => text(r, "reason") },
    {
      key: "object",
      label: "object",
      render: (r) => {
        const io = r.detail.involvedObject as { kind?: string; name?: string } | undefined;
        return <span className="tabular-nums text-xs text-muted-foreground">{io?.kind ? `${io.kind}/${io.name}` : "—"}</span>;
      },
    },
    { key: "message", label: "message", className: "max-w-md", render: (r) => <span className="text-xs">{text(r, "message")}</span> },
    { key: "count", label: "count", render: (r) => <span className="tabular-nums">{text(r, "count")}</span> },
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
              <TableHead className="pl-4">name</TableHead>
              {showNamespace && <TableHead>namespace</TableHead>}
              <TableHead>status</TableHead>
              {extra.map((c) => (
                <TableHead key={c.key}>{c.label}</TableHead>
              ))}
              <TableHead className="pr-4 text-right">age</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {items.map((row) => (
              <TableRow
                key={`${row.namespace ?? ""}/${row.name}`}
                onClick={onSelect ? () => onSelect(row) : undefined}
                className={cn(
                  onSelect && "cursor-pointer",
                  selectedName === row.name && "bg-elev-3",
                )}
              >
                <TableCell className="pl-4 text-xs text-foreground">{row.name}</TableCell>
                {showNamespace && (
                  <TableCell className="text-xs text-muted-foreground">{row.namespace ?? "—"}</TableCell>
                )}
                <TableCell>
                  <StatusBadge status={row.status} fixed />
                </TableCell>
                {extra.map((c) => (
                  <TableCell key={c.key} className={cn("text-xs text-muted-foreground", c.className)}>
                    {c.render(row)}
                  </TableCell>
                ))}
                <TableCell className="pr-4 text-right tabular-nums text-[11px] text-fg-subtle">{ageOf(row)}</TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </div>
    </QueryState>
  );
}
