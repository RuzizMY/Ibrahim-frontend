"use client";

// Kubernetes → Traffic (docs/KUBE.md): how requests reach an application —
// every route across the fleet from the cache, then the scoped cluster's live
// path (Ingress → Service → EndpointSlice → Pod → Node) with the break named.

import { FleetIngressRoutes } from "@/components/k8s/FleetIngressRoutes";
import { PickCluster } from "@/components/k8s/PickCluster";
import { TrafficPaths } from "@/components/k8s/TrafficPaths";
import { useObjectActions } from "@/components/k8s/object-actions";
import { useWorkspaceSlug } from "@/components/k8s/shared";
import { Eyebrow } from "@/components/ops";
import { useCluster, useK8sResources } from "@/hooks/api/useK8s";
import { useK8sScope } from "@/lib/k8s-scope";

export default function KubernetesTrafficPage() {
  const workspaceSlug = useWorkspaceSlug();
  const { clusterId, namespace } = useK8sScope();
  const cluster = useCluster(clusterId ?? "");
  const namespaces = useK8sResources(clusterId ?? "", "namespaces", { limit: 500 }, Boolean(clusterId));
  const actions = useObjectActions(clusterId);

  return (
    <div className="@container w-full space-y-5 p-3 sm:p-4">
      <div className="pb-1">
        <Eyebrow>kubernetes · traffic</Eyebrow>
        <h1 className="mt-1.5 text-2xl font-semibold tracking-tight">Traffic routes</h1>
        <p className="mt-1 max-w-2xl text-[13px] text-muted-foreground">
          Which address reaches which application, and where a route breaks — the public route (Ingress), the internal
          address (Service), the copies behind it and the machines they run on.
        </p>
      </div>
      {clusterId ? (
        <TrafficPaths
          key={clusterId}
          clusterId={clusterId}
          namespaces={(namespaces.data?.items ?? []).map((n) => n.name)}
          namespace={namespace}
          crumbs={[workspaceSlug, "kubernetes", cluster.data?.name ?? "cluster"]}
          onOpenObject={(t) => actions.openObject(t)}
        />
      ) : (
        <PickCluster
          crumbs={[workspaceSlug, "kubernetes", "traffic"]}
          purpose="The live traffic path is read from one cluster's API server."
        />
      )}
      <FleetIngressRoutes />
      {actions.dialogs}
    </div>
  );
}
