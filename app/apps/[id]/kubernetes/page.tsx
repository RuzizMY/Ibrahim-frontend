"use client";

// docs/APPS.md "Runtime → Kubernetes" — the exact cluster, namespace and
// Deployment this environment runs as, with its pods, restarts, traffic, owner and
// the platform's own release beside it. The workload is named by the identity
// contract (the Deployment the platform writes), never searched for by app name.

import { use } from "react";
import Link from "next/link";
import { Boxes } from "lucide-react";
import { Button } from "@/components/ui/button";
import { EmptyState, Frame, Meta, Panel } from "@/components/ops";
import { QueryState } from "@/components/api/QueryState";
import { WorkloadInsightPanel } from "@/components/k8s/WorkloadInsightPanel";
import { ServiceAddresses, serviceAddresses } from "@/components/k8s/ServiceAddresses";
import { useClusterWorkloads } from "@/hooks/api/useK8s";
import { useApplication } from "@/hooks/api/useApplications";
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
                  <WorkloadAddresses
                    appId={id}
                    clusterId={w.entity.ref.clusterId}
                    namespace={w.entity.ref.namespace ?? ""}
                    name={w.entity.name}
                  />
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

/** The workload's Service addresses, read from the same live lists the cluster's workload view uses. */
function WorkloadAddresses({
  appId,
  clusterId,
  namespace,
  name,
}: {
  appId: string;
  clusterId: string;
  namespace: string;
  name: string;
}) {
  const work = useClusterWorkloads(clusterId, namespace || undefined);
  const app = useApplication(appId).data;
  const w = work.workloads.find((x) => x.kind === "deployments" && x.namespace === namespace && x.name === name);
  // a failed or unfinished read is not "not deployed" — say nothing rather than the wrong thing
  if (work.isLoading || work.error) return null;
  if (!w) {
    // The port the first deploy gives the Service: the app's setting, else what
    // detection read, else the deploy's own default for an image it builds
    // (provision.ts `deployConfigFor`). A prebuilt image's port is its author's.
    const port = app?.config.port ?? app?.detected.port ?? (app?.config.image ? null : 3000);
    const suffix = port ? `:${port}` : "";
    return (
      <Panel title="Address inside the cluster">
        <p className="text-xs text-muted-foreground">
          Not deployed to namespace <code className="font-mono">{namespace || "default"}</code> yet. After the first
          deploy, other apps reach it at:
        </p>
        <div className="mt-2 space-y-1 font-mono text-[11px] text-foreground">
          <p>
            http://{name}.{namespace || "default"}.svc.cluster.local{suffix}{" "}
            <span className="font-sans text-fg-subtle">any namespace</span>
          </p>
          <p>
            http://{name}
            {suffix} <span className="font-sans text-fg-subtle">same namespace</span>
          </p>
        </div>
        {!port && (
          <p className="mt-2 text-[11px] text-fg-subtle">
            The port is whatever the image listens on — set it in Settings → Run to have it shown here.
          </p>
        )}
      </Panel>
    );
  }
  return (
    <Panel title="Address inside the cluster">
      {serviceAddresses(w.services).length > 0 ? (
        <div className="space-y-2">
          <p className="text-xs text-muted-foreground">
            Other apps in namespace <code className="font-mono">{namespace}</code> reach it by the short name. When each
            environment has its own namespace, that short name is the same in every environment, so a setting that
            points at it never changes on promotion.
          </p>
          <ServiceAddresses services={w.services} />
        </div>
      ) : (
        <p className="text-xs text-muted-foreground">No Service selects this Deployment, so other pods cannot reach it by name.</p>
      )}
    </Panel>
  );
}
