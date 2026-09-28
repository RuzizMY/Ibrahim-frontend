"use client";

// Cluster comparison (PLAN_5 K3).
//
// The table is the easy half. The half that matters is `differences`: with six
// clusters on screen, "which of these is not like the others" is the actual
// question, and answering it by reading nine rows of identical numbers is a task
// a computer should do. So differing fields are listed first and the matching
// ones are available but out of the way.

import { Suspense, useEffect, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { Boxes, Columns3, Loader2 } from "lucide-react";

import { QueryState } from "@/components/api/QueryState";
import { FrameTable, StatusBadge, formatBytes, relTime, useWorkspaceSlug } from "@/components/k8s/shared";
import { Eyebrow, Frame, Meta, StatusPill } from "@/components/ops";
import { Button } from "@/components/ui/button";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { useClusters, useK8sCompare } from "@/hooks/api/useK8s";
import type { ClusterFacts } from "@/lib/api/endpoints/k8s";
import { cn } from "@/lib/utils";

/** Facts that are worth seeing whether or not they differ. */
const ROWS: Array<{ field: string; label: string; read: (c: ClusterFacts) => string }> = [
  { field: "status", label: "Status", read: (c) => c.status },
  { field: "version", label: "Server version", read: (c) => c.version ?? "—" },
  { field: "distribution", label: "Distribution", read: (c) => c.distribution },
  { field: "provider", label: "Provider", read: (c) => `${c.provider}${c.region ? ` · ${c.region}` : ""}` },
  { field: "nodes", label: "Nodes", read: (c) => `${c.nodesReady}/${c.nodes} ready` },
  { field: "kubeletVersions", label: "Kubelet versions", read: (c) => c.kubeletVersions.join(", ") || "—" },
  {
    field: "nodePools",
    label: "Node pools",
    read: (c) =>
      c.nodePools.map((p) => `${p.name}${p.instanceType ? ` (${p.instanceType})` : ""} ×${p.nodes}`).join(", ") || "—",
  },
  { field: "cpuCores", label: "CPU capacity", read: (c) => `${c.cpuCores} cores` },
  { field: "memoryBytes", label: "Memory capacity", read: (c) => formatBytes(c.memoryBytes) },
  { field: "namespaces", label: "Namespaces", read: (c) => String(c.namespaces) },
  { field: "pods", label: "Pods", read: (c) => String(c.pods) },
  {
    field: "labels",
    label: "Labels",
    read: (c) =>
      Object.entries(c.labels)
        .map(([k, v]) => `${k}=${v}`)
        .join(" ") || "—",
  },
  {
    field: "freshness",
    label: "Last probe · last sync",
    read: (c) => `${c.lastSeenAt ? `${relTime(c.lastSeenAt)} ago` : "never"} · ${c.cacheSeenAt ? `${relTime(c.cacheSeenAt)} ago` : "never"}`,
  },
];

function CompareView() {
  const router = useRouter();
  const workspaceSlug = useWorkspaceSlug();
  const params = useSearchParams();
  const clusters = useClusters();

  const [selected, setSelected] = useState<string[]>([]);

  // the URL is the source of truth so a comparison can be shared as a link
  useEffect(() => {
    setSelected(params.getAll("clusterId"));
  }, [params]);

  const apply = (ids: string[]) => {
    setSelected(ids);
    router.replace(ids.length ? `/kubernetes/compare?${ids.map((id) => `clusterId=${id}`).join("&")}` : "/kubernetes/compare");
  };

  const toggle = (id: string) =>
    apply(selected.includes(id) ? selected.filter((x) => x !== id) : [...selected, id]);

  const compare = useK8sCompare(selected);
  const facts = compare.data?.clusters ?? [];
  const differing = new Set((compare.data?.differences ?? []).map((d) => d.field));

  // object-count rows are data-driven: whichever kinds the cache holds for these
  // clusters, not a list this file has to keep in sync with the reader
  const objectKinds = [...new Set(facts.flatMap((c) => Object.keys(c.objects)))].sort();

  const differsPill = (
    <StatusPill status="warn" className="ml-2">
      differs
    </StatusPill>
  );

  return (
    <div className="space-y-3 p-4 sm:p-6">
      <div className="flex flex-wrap items-end justify-between gap-3 pb-3">
        <div className="min-w-0">
          <Eyebrow>platform · kubernetes</Eyebrow>
          <h1 className="mt-1.5 text-2xl font-semibold tracking-tight">Compare clusters</h1>
          <p className="mt-1 max-w-2xl text-[13px] text-muted-foreground">
            Side-by-side facts from the health snapshots and resource cache. Rows that differ are marked — that is
            the part worth your attention.
          </p>
        </div>
        <Button variant="outline" render={<Link href="/kubernetes" />}>
          <Boxes className="mr-2 size-4" />
          Fleet
        </Button>
      </div>

      <Frame
        crumbs={[workspaceSlug, "kubernetes", "compare"]}
        right={<Meta parts={[`${selected.length} selected`, "pick 2 to 8"]} />}
        bodyClassName="p-0 sm:p-0 space-y-0"
      >
        <div className="flex flex-wrap items-center gap-1.5 border-b border-border px-3 py-2.5 sm:px-4">
          {(clusters.data?.items ?? []).map((c) => {
            const on = selected.includes(c.id);
            return (
              <button
                key={c.id}
                type="button"
                aria-pressed={on}
                onClick={() => toggle(c.id)}
                className={cn(
                  "rounded-md px-2 py-1 text-xs transition-colors duration-200",
                  on ? "bg-elev-3 text-foreground" : "text-fg-subtle hover:text-foreground",
                )}
              >
                {c.name}
              </button>
            );
          })}
        </div>
        <p className="px-3 py-2.5 text-[13px] text-muted-foreground sm:px-4">
          {compare.data
            ? `${differing.size} field${differing.size === 1 ? "" : "s"} differ across ${facts.length} clusters.`
            : "Select at least two clusters."}
        </p>
        <QueryState
          isLoading={compare.isLoading && selected.length >= 2}
          isError={compare.isError}
          error={compare.error}
          isEmpty={selected.length < 2 || facts.length === 0}
          emptyIcon={Columns3}
          emptyTitle="Pick two or more clusters"
          emptyText="Comparison needs at least two, and shows at most eight at a time."
        >
          <FrameTable className="mx-0 sm:mx-0">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead className="w-56 pl-4">field</TableHead>
                  {facts.map((c) => (
                    <TableHead key={c.id}>
                      <Link href={`/kubernetes/clusters/${c.id}`} className="text-foreground hover:text-primary">
                        {c.name}
                      </Link>
                    </TableHead>
                  ))}
                </TableRow>
              </TableHeader>
              <TableBody>
                {ROWS.map((row) => (
                  <TableRow key={row.field}>
                    <TableCell className="pl-4 text-xs text-fg-subtle">
                      {row.label}
                      {differing.has(row.field) && differsPill}
                    </TableCell>
                    {facts.map((c) => (
                      <TableCell
                        key={c.id}
                        className={cn(
                          "align-top tabular-nums text-xs",
                          differing.has(row.field) ? "text-foreground" : "text-muted-foreground",
                        )}
                      >
                        {row.field === "status" ? <StatusBadge status={c.status} /> : row.read(c)}
                      </TableCell>
                    ))}
                  </TableRow>
                ))}
                {objectKinds.map((kind) => (
                  <TableRow key={kind}>
                    <TableCell className="pl-4 text-xs text-fg-subtle">
                      {kind}
                      {differing.has(kind) && differsPill}
                    </TableCell>
                    {facts.map((c) => (
                      <TableCell
                        key={c.id}
                        className={cn(
                          "tabular-nums text-xs",
                          differing.has(kind) ? "text-foreground" : "text-muted-foreground",
                        )}
                      >
                        {c.objects[kind] ?? 0}
                      </TableCell>
                    ))}
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </FrameTable>
        </QueryState>
      </Frame>
    </div>
  );
}

export default function KubernetesComparePage() {
  return (
    <Suspense
      fallback={
        <div className="flex flex-1 items-center justify-center p-12">
          <Loader2 className="size-6 animate-spin text-fg-subtle" />
        </div>
      }
    >
      <CompareView />
    </Suspense>
  );
}
