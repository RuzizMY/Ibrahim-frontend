"use client";

// Shown by a scoped screen (Applications, Traffic, Changes) when the scope bar
// names no cluster: these read live from one API server, so they need one.

import { Boxes } from "lucide-react";

import { QueryState } from "@/components/api/QueryState";
import { k8sTone, relTime } from "@/components/k8s/shared";
import { FocusRow, Frame } from "@/components/ops";
import { useClusters } from "@/hooks/api/useK8s";
import { useK8sScope } from "@/lib/k8s-scope";

export function PickCluster({ crumbs, purpose }: { crumbs: string[]; purpose: string }) {
  const clusters = useClusters();
  const setCluster = useK8sScope((s) => s.setCluster);
  const items = clusters.data?.items ?? [];
  return (
    <Frame crumbs={[...crumbs, "Pick a cluster"]}>
      <p className="text-[13px] text-muted-foreground">
        {purpose} Pick the cluster to look at — it stays picked on every Kubernetes screen until you change it in the scope
        bar.
      </p>
      <QueryState
        isLoading={clusters.isLoading}
        isError={clusters.isError}
        error={clusters.error}
        isEmpty={items.length === 0}
        emptyIcon={Boxes}
        emptyTitle="No clusters connected"
        emptyText="Connect one from Infrastructure."
      >
        <div>
          {items.map((c) => (
            <FocusRow
              key={c.id}
              status={k8sTone(c.status)}
              name={c.name}
              secondary={[c.provider, c.region, c.lastSeenAt ? `seen ${relTime(c.lastSeenAt)} ago` : "never probed"]
                .filter(Boolean)
                .join(" · ")}
              chip={c.status}
              onSelect={() => setCluster(c.id)}
            />
          ))}
        </div>
      </QueryState>
    </Frame>
  );
}
