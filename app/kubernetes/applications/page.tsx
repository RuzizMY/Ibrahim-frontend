"use client";

// Kubernetes → Applications (docs/KUBE.md "Workload-first experience"): every
// workload in the scoped cluster as one application — running copies, release,
// traffic, owner and capacity — with the raw chain one disclosure away.

import { Suspense } from "react";
import { useSearchParams } from "next/navigation";

import { PickCluster } from "@/components/k8s/PickCluster";
import { useObjectActions } from "@/components/k8s/object-actions";
import { useWorkspaceSlug } from "@/components/k8s/shared";
import { WorkloadsView, type WorkloadFilter } from "@/components/k8s/Workloads";
import { Eyebrow } from "@/components/ops";
import { useCluster } from "@/hooks/api/useK8s";
import { useK8sScope } from "@/lib/k8s-scope";

const FILTERS: WorkloadFilter[] = ["all", "attention", "no-owner", "tasks"];

export default function KubernetesApplicationsPage() {
  return (
    <Suspense>
      <ApplicationsInner />
    </Suspense>
  );
}

function ApplicationsInner() {
  const params = useSearchParams();
  const workspaceSlug = useWorkspaceSlug();
  const { clusterId, namespace } = useK8sScope();
  const cluster = useCluster(clusterId ?? "");
  const actions = useObjectActions(clusterId);
  const crumbs = [workspaceSlug, "kubernetes", cluster.data?.name ?? "cluster"];
  const filter = params.get("filter");

  return (
    <div className="@container w-full space-y-5 p-3 sm:p-4">
      <div className="pb-1">
        <Eyebrow>kubernetes · applications</Eyebrow>
        <h1 className="mt-1.5 text-2xl font-semibold tracking-tight">Applications</h1>
        <p className="mt-1 max-w-2xl text-[13px] text-muted-foreground">
          What is running, how many copies are healthy, which version, who owns it and how traffic reaches it. Open one
          for its issue, safe actions and the exact Kubernetes objects behind it.
        </p>
      </div>
      {clusterId ? (
        <WorkloadsView
          key={`${clusterId}/${namespace}`}
          clusterId={clusterId}
          {...(namespace ? { namespace } : {})}
          actions={actions}
          crumbs={crumbs}
          initialFilter={FILTERS.includes(filter as WorkloadFilter) ? (filter as WorkloadFilter) : "all"}
          openKey={params.get("workload")}
          openAction={params.get("action")}
        />
      ) : (
        <PickCluster
          crumbs={[workspaceSlug, "kubernetes", "applications"]}
          purpose="Applications are read live from a cluster's API server."
        />
      )}
      {actions.dialogs}
    </div>
  );
}
