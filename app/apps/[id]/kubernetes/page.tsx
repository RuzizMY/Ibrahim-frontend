"use client";

// docs/APPS.md "Runtime → Kubernetes" — the exact cluster, namespace and
// Deployment this environment runs as, with its pods, restarts, traffic, owner and
// the platform's own release beside it. The workload is named by the identity
// contract (the Deployment the platform writes), never searched for by app name.

import { use } from "react";
import Link from "next/link";
import { Boxes } from "lucide-react";
import { Button } from "@/components/ui/button";
import { EmptyState, Frame, Meta } from "@/components/ops";
import { QueryState } from "@/components/api/QueryState";
import { WorkloadInsightPanel } from "@/components/k8s/WorkloadInsightPanel";
import { AppSection } from "@/components/apps/story/AppSection";
import { Evidence, useLinkContext } from "@/components/apps/story/Evidence";
import { useScopedRelations } from "@/components/apps/story/useScopedRelations";

export default function AppKubernetesPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  const ctx = useLinkContext(id);
  const { query, items: workloads } = useScopedRelations(id, "k8s_workload");
  const { items: clusters } = useScopedRelations(id, "k8s_cluster");

  return (
    <AppSection
      appId={id}
      eyebrow="runtime · kubernetes"
      title="Kubernetes"
      description="The cluster, namespace and Deployment this environment runs as — pods, restarts, traffic and owner, without searching the cluster for it."
    >
      <QueryState isLoading={query.isLoading} isError={query.isError} error={query.error}>
        {workloads.length === 0 && clusters.length === 0 ? (
          <EmptyState
            icon={<Boxes />}
            title="This environment does not run on Kubernetes"
            description="Its deploy target is another kind, or the cluster holding the target's credential is not registered under Kubernetes."
            action={
              <Button variant="outline" size="sm" render={<Link href={`/apps/${id}/environment`} />}>
                Where it runs
              </Button>
            }
          />
        ) : (
          <>
            {clusters.map((c) => (
              <Frame
                key={c.key}
                crumbs={["kubernetes", c.entity.name]}
                right={<Meta parts={[c.entity.ref.namespace ? `namespace ${c.entity.ref.namespace}` : "namespace unknown"]} />}
              >
                <div className="flex flex-wrap gap-2">
                  <Button
                    variant="outline"
                    size="sm"
                    render={<Link href={`/kubernetes/clusters/${c.entity.id}?view=workloads${c.entity.ref.namespace ? `&ns=${c.entity.ref.namespace}` : ""}`} />}
                  >
                    Workloads in this namespace
                  </Button>
                  <Button variant="outline" size="sm" render={<Link href={`/kubernetes/clusters/${c.entity.id}?view=issues`} />}>
                    Cluster issues
                  </Button>
                  <Button variant="outline" size="sm" render={<Link href={`/kubernetes/clusters/${c.entity.id}?view=changes`} />}>
                    Recent changes
                  </Button>
                </div>
              </Frame>
            ))}
            {workloads.map((w) =>
              w.entity.ref.clusterId ? (
                <div key={w.key} className="space-y-2">
                  <Evidence
                    link={{ to: "k8s_workload", clusterId: w.entity.ref.clusterId, namespace: w.entity.ref.namespace ?? "", name: w.entity.name }}
                    ctx={ctx}
                    className="text-xs text-fg-subtle"
                  >
                    Open {w.entity.ref.namespace}/{w.entity.name} in Kubernetes →
                  </Evidence>
                  <WorkloadInsightPanel
                    clusterId={w.entity.ref.clusterId}
                    namespace={w.entity.ref.namespace}
                    workloadKey={w.entity.id}
                    target={{
                      clusterId: w.entity.ref.clusterId,
                      namespace: w.entity.ref.namespace ?? "",
                      kind: "deployments",
                      name: w.entity.name,
                    }}
                  />
                </div>
              ) : (
                <Frame key={w.key} crumbs={["kubernetes", w.entity.name]}>
                  <p className="text-xs text-muted-foreground">
                    Deployment {w.entity.ref.namespace}/{w.entity.name} runs on a target whose cluster is not registered under
                    Kubernetes, so pods and events cannot be read here.
                  </p>
                </Frame>
              ),
            )}
          </>
        )}
      </QueryState>
    </AppSection>
  );
}
