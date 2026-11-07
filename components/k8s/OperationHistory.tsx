"use client";

// The operation audit (PLAN_5 K2) as a change history: every mutating verb run
// against a cluster, successful or not, in plain language first and the exact
// kubectl verb under it. Shared by Changes (fleet or scoped) and the cluster
// page's Advanced → Operation audit, so there is one rendering of the record.

import { History } from "lucide-react";

import { QueryState } from "@/components/api/QueryState";
import { verbLabel } from "@/components/k8s/OperationDialog";
import { FrameTable, relTime, StatusBadge } from "@/components/k8s/shared";
import { Frame, Meta } from "@/components/ops";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { useK8sOperations } from "@/hooks/api/useK8s";
import { K8S_VERBS, type K8sVerb } from "@/lib/api/endpoints/k8s";

export const operationLabel = (verb: string): string =>
  (K8S_VERBS as readonly string[]).includes(verb)
    ? verbLabel(verb as K8sVerb)
    : verb === "apply"
      ? "Apply an advanced configuration"
      : verb;

export function OperationHistory({
  clusterId,
  crumbs,
  clusterNames,
  limit = 100,
}: {
  /** absent = every cluster in the workspace */
  clusterId?: string | null;
  crumbs: string[];
  /** id → name, to label rows when the history spans clusters */
  clusterNames?: Map<string, string>;
  limit?: number;
}) {
  const operations = useK8sOperations({ ...(clusterId ? { clusterId } : {}), limit });
  const items = operations.data?.items ?? [];
  const fleet = !clusterId;

  return (
    <Frame crumbs={crumbs} right={<Meta parts={[`${items.length} recorded`, fleet ? "every cluster" : null]} />}>
      <p className="text-[13px] text-muted-foreground">
        Every change run against {fleet ? "a cluster" : "this cluster"}, successful or not — who ran it, what it touched and
        how it ended. Also mirrored into the workspace audit log.
      </p>
      <QueryState
        isLoading={operations.isLoading}
        isError={operations.isError}
        error={operations.error}
        isEmpty={items.length === 0}
        emptyIcon={History}
        emptyTitle="No changes yet"
        emptyText="Restarts, scaling, rollbacks, machine maintenance and applied configuration land here as they run."
      >
        <FrameTable>
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead className="pl-4">when</TableHead>
                <TableHead>change</TableHead>
                <TableHead>object</TableHead>
                {fleet && <TableHead>cluster</TableHead>}
                <TableHead>by</TableHead>
                <TableHead>result</TableHead>
                <TableHead className="text-right">took</TableHead>
                <TableHead className="pr-4">error</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {items.map((op) => (
                <TableRow key={op.id}>
                  <TableCell className="pl-4 tabular-nums text-[11px] text-fg-subtle">{relTime(op.createdAt)} ago</TableCell>
                  <TableCell className="text-xs">
                    <span className="block text-foreground">{operationLabel(op.verb)}</span>
                    <span className="block font-mono text-[11px] text-fg-subtle">{op.verb}</span>
                  </TableCell>
                  <TableCell className="text-xs text-muted-foreground">
                    {op.kind}/{op.name}
                    {op.namespace ? <span className="text-fg-subtle"> · {op.namespace}</span> : ""}
                  </TableCell>
                  {fleet && (
                    <TableCell className="text-xs text-muted-foreground">{clusterNames?.get(op.clusterId) ?? "—"}</TableCell>
                  )}
                  <TableCell className="text-xs text-muted-foreground">{op.actorType}</TableCell>
                  <TableCell>
                    <StatusBadge status={op.status === "ok" ? "Complete" : "Failed"} fixed />
                  </TableCell>
                  <TableCell className="text-right tabular-nums text-xs text-muted-foreground">
                    {op.durationMs != null ? `${op.durationMs} ms` : "—"}
                  </TableCell>
                  <TableCell className="max-w-xs truncate pr-4 text-[11px] text-error" title={op.error ?? ""}>
                    {op.error ?? ""}
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </FrameTable>
      </QueryState>
    </Frame>
  );
}
