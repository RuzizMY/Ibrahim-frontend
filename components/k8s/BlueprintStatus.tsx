"use client";

// One cluster measured against one blueprint (KUBERNETES.md §11).
//
// Every row is a judgement the SERVER made from the cluster's own Helm release
// records: nothing about a cluster is stored, so this cannot disagree with
// `helm list`. A release that could not be read is `unknown`, never in sync.
// Install and Upgrade fetch a plan and hand it to the shipped Helm dialog — the
// preview, the diff and the drift refusal are §9's; there is no second installer.

import { useState } from "react";
import Link from "next/link";
import { Layers, Loader2 } from "lucide-react";

import { toast } from "@/components/api/toast";
import { Frame, Meta, StatusPill, type Status } from "@/components/ops";
import { Button } from "@/components/ui/button";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { useBlueprintPlan, useClusterBaseline } from "@/hooks/api/useK8s";
import { isApiError } from "@/lib/api";
import type { BlueprintClusterStatus, BlueprintItemState, BlueprintItemStatus } from "@/lib/api/endpoints/k8s";

import type { OpenObjectTarget } from "./ApplyManifestDialog";
import { HelmReleaseDialog, type HelmDialogTarget } from "./HelmReleaseDialog";
import { FrameTable, Notice } from "./shared";

const STATE: Record<BlueprintItemState, { tone: Status; label: string }> = {
  in_sync: { tone: "ok", label: "in sync" },
  missing: { tone: "warn", label: "missing" },
  version_drift: { tone: "warn", label: "version drift" },
  values_drift: { tone: "warn", label: "values drift" },
  unhealthy: { tone: "error", label: "unhealthy" },
  failed: { tone: "error", label: "failed" },
  conflict: { tone: "error", label: "conflict" },
  pending: { tone: "info", label: "pending" },
  elsewhere: { tone: "info", label: "elsewhere" },
  skipped: { tone: "neutral", label: "skipped" },
  unknown: { tone: "neutral", label: "unknown" },
};

/** The worst thing on a cluster decides its dot: an error, then anything not in sync, then ok. */
export function clusterTone(status: BlueprintClusterStatus): Status {
  if (status.total === 0) return "neutral";
  if (status.items.some((i) => STATE[i.state].tone === "error")) return "error";
  if (status.items.some((i) => i.state === "unknown")) return "neutral";
  return status.inSync === status.total ? "ok" : "warn";
}

export function BlueprintClusterTable({
  blueprintId,
  status,
  onOpenObject,
}: {
  blueprintId: string;
  status: BlueprintClusterStatus;
  onOpenObject?: (target: OpenObjectTarget) => void;
}) {
  const plan = useBlueprintPlan(blueprintId);
  const [busy, setBusy] = useState<string | null>(null);
  const [dialog, setDialog] = useState<{ target: HelmDialogTarget; notes: string[]; namespace: string } | null>(null);

  const open = async (item: BlueprintItemStatus) => {
    setBusy(item.itemId);
    try {
      const p = await plan.mutateAsync({ clusterId: status.clusterId, itemId: item.itemId });
      setDialog({
        notes: p.warnings,
        namespace: p.namespace,
        target:
          p.op === "install"
            ? {
                op: "install",
                preset: {
                  title: p.title,
                  repoId: p.repoId,
                  chart: p.chart,
                  version: p.version,
                  releaseName: p.releaseName,
                  namespace: p.namespace,
                  createNamespace: p.createNamespace,
                  values: p.values,
                },
              }
            : { op: "upgrade", name: p.releaseName, namespace: p.namespace, source: p.source, values: p.values },
      });
    } catch (err) {
      toast.error(isApiError(err) ? err.message : "Could not plan this change");
    } finally {
      setBusy(null);
    }
  };

  return (
    <>
      <FrameTable>
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead className="pl-4">add-on</TableHead>
              <TableHead>release</TableHead>
              <TableHead>pinned</TableHead>
              <TableHead>running</TableHead>
              <TableHead>state</TableHead>
              <TableHead>detail</TableHead>
              <TableHead className="pr-4 text-right">action</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {status.items.map((item) => (
              <TableRow key={item.itemId}>
                <TableCell className="pl-4 text-xs text-foreground">{item.wanted.chart}</TableCell>
                <TableCell className="text-xs text-muted-foreground">
                  {item.wanted.namespace}/{item.wanted.releaseName}
                </TableCell>
                <TableCell className="tabular-nums text-xs text-muted-foreground">{item.wanted.version}</TableCell>
                <TableCell className="tabular-nums text-xs text-muted-foreground">
                  {item.live ? (
                    <>
                      {item.live.chartVersion}
                      <span className="text-fg-subtle"> · rev {item.live.revision}</span>
                    </>
                  ) : (
                    "—"
                  )}
                </TableCell>
                <TableCell>
                  <StatusPill status={STATE[item.state].tone} className="w-[92px] justify-center">
                    {STATE[item.state].label}
                  </StatusPill>
                </TableCell>
                <TableCell className="max-w-md whitespace-normal text-xs text-muted-foreground">
                  {item.message}
                  {item.health && item.health.total > 0 && item.state === "in_sync" && (
                    <span className="tabular-nums text-fg-subtle">
                      {" "}
                      {item.health.ready}/{item.health.total} workloads ready.
                    </span>
                  )}
                </TableCell>
                <TableCell className="pr-4 text-right">
                  {item.action && (
                    <Button variant="outline" size="sm" disabled={busy !== null} onClick={() => open(item)}>
                      {busy === item.itemId && <Loader2 className="mr-1.5 size-3.5 animate-spin" />}
                      {item.action === "install" ? "Install" : "Upgrade"}
                    </Button>
                  )}
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </FrameTable>

      <HelmReleaseDialog
        clusterId={status.clusterId}
        target={dialog?.target ?? null}
        namespaces={dialog ? [dialog.namespace] : []}
        notes={dialog?.notes}
        onClose={() => setDialog(null)}
        {...(onOpenObject ? { onOpenObject } : {})}
      />
    </>
  );
}

/** The cluster page's view: every blueprint this cluster is assigned to. Renders nothing when there is none. */
export function ClusterBaseline({
  clusterId,
  crumbs,
  onOpenObject,
}: {
  clusterId: string;
  crumbs: string[];
  onOpenObject?: (target: OpenObjectTarget) => void;
}) {
  const baseline = useClusterBaseline(clusterId);
  const items = baseline.data?.items ?? [];

  if (baseline.isError) {
    return (
      <Notice tone="error">
        The blueprint baseline could not be read:{" "}
        {isApiError(baseline.error) ? baseline.error.message : "the request failed"}
      </Notice>
    );
  }
  if (items.length === 0) return null;

  return (
    <>
      {items.map(({ blueprint, status }) => (
        <Frame
          key={blueprint.id}
          crumbs={[...crumbs, "blueprint", blueprint.name]}
          right={
            <span className="flex items-center gap-2">
              <Meta parts={[`${status.inSync}/${status.total} in sync`, "read from the cluster"]} />
              <Button variant="ghost" size="sm" render={<Link href="/kubernetes/blueprints" />}>
                <Layers className="mr-1.5 size-3.5" />
                Blueprints
              </Button>
            </span>
          }
        >
          <p className="text-[13px] text-muted-foreground">
            What this cluster should run, against what its Helm releases say it runs.
          </p>
          <BlueprintClusterTable blueprintId={blueprint.id} status={status} onOpenObject={onOpenObject} />
        </Frame>
      ))}
    </>
  );
}
