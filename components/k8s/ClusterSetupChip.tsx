"use client";

// "Setup 4/7" on a Kubernetes deploy target's row (KUBERNETES.md §28.2).
//
// The checklist is keyed by the /kubernetes cluster record, because the apply
// engine and Helm are. A target with no record gets "Set up this cluster", which
// adopts it first — a pointer to the target's own kubeconfig, never a copy.

import Link from "next/link";
import { useRouter } from "next/navigation";
import { Loader2, ListChecks } from "lucide-react";

import { toast } from "@/components/api/toast";
import { StatusDot } from "@/components/ops";
import { Button } from "@/components/ui/button";
import { useClusterSetup, useClusters, useCreateCluster } from "@/hooks/api/useK8s";
import { isApiError } from "@/lib/api";

import { setupSummaryTone } from "./ClusterSetupPanel";

export function ClusterSetupChip({ targetId, targetName }: { targetId: string; targetName: string }) {
  const router = useRouter();
  const clusters = useClusters();
  const cluster = clusters.data?.items.find((c) => c.deployTargetId === targetId) ?? null;
  const setup = useClusterSetup(cluster?.id ?? null);
  const adopt = useCreateCluster();

  if (clusters.isLoading) return null;

  if (!cluster) {
    return (
      <Button
        variant="ghost"
        size="xs"
        disabled={adopt.isPending}
        onClick={async () => {
          try {
            const created = await adopt.mutateAsync({ name: targetName, connect: { mode: "deploy_target", targetId } });
            router.push(`/kubernetes/clusters/${created.id}`);
          } catch (err) {
            toast.error(isApiError(err) ? err.message : "Could not open cluster setup");
          }
        }}
      >
        {adopt.isPending ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <ListChecks className="h-3.5 w-3.5" />}
        Set up this cluster
      </Button>
    );
  }

  const href = `/kubernetes/clusters/${cluster.id}`;
  return (
    <Link
      href={href}
      className="inline-flex items-center gap-1.5 rounded-md bg-elev-3 px-2 py-0.5 text-[11px] tabular-nums text-muted-foreground hover:text-foreground"
    >
      {setup.data ? (
        <>
          <StatusDot status={setupSummaryTone(setup.data)} />
          Setup {setup.data.summary.ok}/{setup.data.summary.total}
        </>
      ) : setup.isLoading ? (
        <>
          <Loader2 className="size-3 animate-spin" /> Setup
        </>
      ) : (
        // the checklist could not be read (a viewer, or an unreachable cluster): still a way in
        <>
          <StatusDot status="neutral" /> Setup
        </>
      )}
    </Link>
  );
}
