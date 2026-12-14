"use client";

// Hosting — where this environment runs, as one page. It used to be three
// sidebar entries named after vendors (Kubernetes · Cloud · Edge), most of them
// empty for any one app, so a reader had to guess which applied. Now the page
// names the deploy target in a sentence and then shows only the sections that
// target has: a Kubernetes workload, linked cloud resources, servers Ibrahim
// created. Edge moved to Monitoring → Edge traffic: it is about requests, not
// where the app runs. `/apps/<id>/kubernetes` and `/cloud` redirect here.

import { use } from "react";
import Link from "next/link";
import { Server } from "lucide-react";
import { Button } from "@/components/ui/button";
import { EmptyState, Frame, Meta } from "@/components/ops";
import { QueryState } from "@/components/api/QueryState";
import { AppServers } from "@/components/cloud/AppServers";
import { AppSection } from "@/components/apps/story/AppSection";
import { useScopedRelations } from "@/components/apps/story/useScopedRelations";
import { KubernetesHosting } from "@/components/apps/hosting/KubernetesHosting";
import { CloudHosting } from "@/components/apps/hosting/CloudHosting";

/** What each target type means, in one plain sentence. */
const TARGET_SENTENCE: Record<string, string> = {
  kubernetes: "runs as a Deployment on a Kubernetes cluster",
  agent: "runs on a server with the Ibrahim agent installed",
  ssh: "runs on a server Ibrahim reaches over SSH",
  docker_swarm: "runs as a service on a Docker Swarm",
  vercel: "is hosted by Vercel — Vercel runs the servers, so there is nothing more to show here",
  railway: "is hosted by Railway — Railway runs the servers, so there is nothing more to show here",
};

export default function AppHostingPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  const { query, items: targets } = useScopedRelations(id, "deploy_target");
  const { items: k8s } = useScopedRelations(id, "k8s_cluster");
  const { items: workloads } = useScopedRelations(id, "k8s_workload");
  const { items: accounts } = useScopedRelations(id, "cloud_account");
  const nothing = targets.length + k8s.length + workloads.length + accounts.length === 0;

  return (
    <AppSection
      appId={id}
      title="Hosting"
      description="Where this environment runs: the deploy target, and whatever sits under it — a Kubernetes workload, cloud resources, servers."
    >
      <QueryState isLoading={query.isLoading} isError={query.isError} error={query.error}>
        {nothing ? (
          <EmptyState
            icon={<Server />}
            title="This environment has no deploy target yet"
            description="Pick where it runs and the cluster, servers or cloud resources under it show up here."
            action={
              <Button variant="outline" size="sm" render={<Link href={`/apps/${id}/environment`} />}>
                Choose where it runs
              </Button>
            }
          />
        ) : (
          <>
            {targets.map((t) => (
              <Frame
                key={t.key}
                crumbs={["hosting", "Deploy target"]}
                description="The machine or service this environment's deploys go to."
                right={<Meta parts={[t.entity.ref.targetType ?? ""]} />}
              >
                <p className="text-sm">
                  <span className="font-medium text-foreground">{t.entity.name}</span>{" "}
                  <span className="text-muted-foreground">
                    — this environment {TARGET_SENTENCE[t.entity.ref.targetType ?? ""] ?? "deploys here"}.
                  </span>
                </p>
                <div className="mt-3 flex flex-wrap gap-2">
                  <Button variant="outline" size="sm" render={<Link href={`/apps/${id}/environment`} />}>
                    Change where it runs
                  </Button>
                  <Button variant="outline" size="sm" render={<Link href="/settings?tab=deploy" />}>
                    All deploy targets
                  </Button>
                </div>
              </Frame>
            ))}
            <KubernetesHosting appId={id} />
            <CloudHosting appId={id} />
          </>
        )}
      </QueryState>
      <AppServers appId={id} />
    </AppSection>
  );
}
