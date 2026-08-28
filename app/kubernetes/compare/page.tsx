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
import { StatusBadge, formatBytes, relTime } from "@/components/k8s/shared";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Label } from "@/components/ui/label";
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

  return (
    <div className="space-y-6 p-6">
      <div className="flex items-start justify-between gap-4">
        <div>
          <h1 className="text-xl font-semibold">Compare clusters</h1>
          <p className="text-sm text-muted-foreground">
            Side-by-side facts from the health snapshots and resource cache. Rows that differ are marked — that is
            the part worth your attention.
          </p>
        </div>
        <Button variant="outline" render={<Link href="/kubernetes" />}>
          <Boxes className="mr-2 h-4 w-4" />
          Fleet
        </Button>
      </div>

      <Card>
        <CardContent className="space-y-2 p-4">
          <Label>Clusters ({selected.length} selected — pick 2 to 8)</Label>
          <div className="flex flex-wrap gap-2">
            {(clusters.data?.items ?? []).map((c) => {
              const on = selected.includes(c.id);
              return (
                <button key={c.id} type="button" onClick={() => toggle(c.id)}>
                  <Badge
                    variant="outline"
                    className={on ? "border-primary text-primary" : "border-border/60 text-muted-foreground"}
                  >
                    {c.name}
                  </Badge>
                </button>
              );
            })}
          </div>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Comparison</CardTitle>
          <CardDescription>
            {compare.data
              ? `${differing.size} field${differing.size === 1 ? "" : "s"} differ across ${facts.length} clusters.`
              : "Select at least two clusters."}
          </CardDescription>
        </CardHeader>
        <CardContent>
          <QueryState
            isLoading={compare.isLoading && selected.length >= 2}
            isError={compare.isError}
            error={compare.error}
            isEmpty={selected.length < 2 || facts.length === 0}
            emptyIcon={Columns3}
            emptyTitle="Pick two or more clusters"
            emptyText="Comparison needs at least two, and shows at most eight at a time."
          >
            <div className="overflow-x-auto">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead className="w-56">Field</TableHead>
                    {facts.map((c) => (
                      <TableHead key={c.id}>
                        <Link href={`/kubernetes/clusters/${c.id}`} className="hover:text-primary">
                          {c.name}
                        </Link>
                      </TableHead>
                    ))}
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {ROWS.map((row) => (
                    <TableRow key={row.field} className={differing.has(row.field) ? "bg-amber-500/5" : undefined}>
                      <TableCell className="text-muted-foreground">
                        {row.label}
                        {differing.has(row.field) && (
                          <Badge variant="outline" className="ml-2 border-amber-500 font-normal text-amber-500">
                            differs
                          </Badge>
                        )}
                      </TableCell>
                      {facts.map((c) => (
                        <TableCell key={c.id} className="align-top">
                          {row.field === "status" ? <StatusBadge status={c.status} /> : row.read(c)}
                        </TableCell>
                      ))}
                    </TableRow>
                  ))}
                  {objectKinds.map((kind) => (
                    <TableRow key={kind} className={differing.has(kind) ? "bg-amber-500/5" : undefined}>
                      <TableCell className="text-muted-foreground">
                        {kind}
                        {differing.has(kind) && (
                          <Badge variant="outline" className="ml-2 border-amber-500 font-normal text-amber-500">
                            differs
                          </Badge>
                        )}
                      </TableCell>
                      {facts.map((c) => (
                        <TableCell key={c.id} className="tabular-nums">
                          {c.objects[kind] ?? 0}
                        </TableCell>
                      ))}
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
          </QueryState>
        </CardContent>
      </Card>
    </div>
  );
}

export default function KubernetesComparePage() {
  return (
    <Suspense
      fallback={
        <div className="flex flex-1 items-center justify-center p-12">
          <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" />
        </div>
      }
    >
      <CompareView />
    </Suspense>
  );
}
