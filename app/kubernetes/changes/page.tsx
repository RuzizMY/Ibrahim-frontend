"use client";

// Kubernetes → Changes (docs/KUBE.md): what changed and how changes are made —
// the operation history (scoped to the cluster in the scope bar, or the whole
// fleet), the installed Helm packages, and applying an advanced configuration.
// Blueprints sit beside this under the same tab.

import { useMemo, useState } from "react";
import Link from "next/link";
import { FileCode2, Layers } from "lucide-react";

import { ApplyManifestDialog } from "@/components/k8s/ApplyManifestDialog";
import { HelmReleases } from "@/components/k8s/HelmReleases";
import { OperationHistory } from "@/components/k8s/OperationHistory";
import { useObjectActions } from "@/components/k8s/object-actions";
import { useWorkspaceSlug } from "@/components/k8s/shared";
import { Eyebrow } from "@/components/ops";
import { Button } from "@/components/ui/button";
import { useClusters, useK8sResources } from "@/hooks/api/useK8s";
import { useK8sScope } from "@/lib/k8s-scope";

export default function KubernetesChangesPage() {
  const workspaceSlug = useWorkspaceSlug();
  const clusterId = useK8sScope((s) => s.clusterId);
  const clusters = useClusters();
  const names = useMemo(() => new Map((clusters.data?.items ?? []).map((c) => [c.id, c.name])), [clusters.data]);
  const clusterName = clusterId ? (names.get(clusterId) ?? "cluster") : null;
  const namespaces = useK8sResources(clusterId ?? "", "namespaces", { limit: 500 }, Boolean(clusterId));
  const nsNames = (namespaces.data?.items ?? []).map((n) => n.name);
  const actions = useObjectActions(clusterId);
  const [applying, setApplying] = useState(false);

  return (
    <div className="@container w-full space-y-5 p-3 sm:p-4">
      <div className="flex flex-wrap items-end justify-between gap-3 pb-1">
        <div className="min-w-0">
          <Eyebrow>kubernetes · changes</Eyebrow>
          <h1 className="mt-1.5 text-2xl font-semibold tracking-tight">Changes</h1>
          <p className="mt-1 max-w-2xl text-[13px] text-muted-foreground">
            Every change made {clusterName ? `to ${clusterName}` : "across your clusters"}, the packages installed on it,
            and the baseline every cluster should match.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button variant="outline" render={<Link href="/kubernetes/blueprints" />}>
            <Layers className="mr-2 size-4" />
            Blueprints
          </Button>
          {clusterId && (
            <Button variant="outline" onClick={() => setApplying(true)}>
              <FileCode2 className="mr-2 size-4" />
              Apply an advanced configuration
            </Button>
          )}
        </div>
      </div>

      <OperationHistory
        clusterId={clusterId}
        crumbs={[workspaceSlug, "kubernetes", clusterName ?? "fleet", "change history"]}
        clusterNames={names}
      />

      {clusterId && (
        <HelmReleases
          key={clusterId}
          clusterId={clusterId}
          namespaces={nsNames}
          crumbs={[workspaceSlug, "kubernetes", clusterName ?? "cluster"]}
          onOpenObject={(t) => actions.openObject(t)}
        />
      )}

      {clusterId && (
        <ApplyManifestDialog
          clusterId={clusterId}
          open={applying}
          onClose={() => setApplying(false)}
          initialManifest=""
          namespaces={nsNames}
          onOpenObject={(t) => {
            setApplying(false);
            actions.openObject(t);
          }}
        />
      )}
      {actions.dialogs}
    </div>
  );
}
