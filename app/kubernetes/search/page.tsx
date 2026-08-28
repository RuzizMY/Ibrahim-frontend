"use client";

// Cross-cluster resource search (PLAN_5 K3).
//
// One query against the backend's resource cache, not a fan-out — which is the
// only reason "find every pod called payment-api" is answerable across 100
// clusters at all. The trade is freshness, so every row shows when the poll last
// saw it and the header says plainly that this is an index, not the API server.

import { useMemo, useState } from "react";
import Link from "next/link";
import { Boxes, Layers, Search as SearchIcon, X } from "lucide-react";

import { QueryState } from "@/components/api/QueryState";
import { StatusBadge, relTime } from "@/components/k8s/shared";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { useClusters, useK8sMeta, useK8sSearch } from "@/hooks/api/useK8s";
import type { SearchQuery } from "@/lib/api/endpoints/k8s";

const ANY_KIND = "__any";
const PAGE = 100;

export default function KubernetesSearchPage() {
  const meta = useK8sMeta();
  const clusters = useClusters();

  const [q, setQ] = useState("");
  const [kind, setKind] = useState<string>(ANY_KIND);
  const [namespace, setNamespace] = useState("");
  const [labelSelector, setLabelSelector] = useState("");
  const [unhealthy, setUnhealthy] = useState(false);
  const [clusterIds, setClusterIds] = useState<string[]>([]);
  const [offset, setOffset] = useState(0);

  const query: SearchQuery = useMemo(
    () => ({
      ...(q.trim() ? { q: q.trim() } : {}),
      ...(kind !== ANY_KIND ? { kind: [kind] } : {}),
      ...(namespace.trim() ? { namespace: namespace.trim() } : {}),
      ...(labelSelector.trim() ? { labelSelector: labelSelector.trim() } : {}),
      ...(clusterIds.length ? { clusterId: clusterIds } : {}),
      ...(unhealthy ? { unhealthy: true } : {}),
      limit: PAGE,
      offset,
    }),
    [q, kind, namespace, labelSelector, clusterIds, unhealthy, offset],
  );

  const search = useK8sSearch(query);
  const items = search.data?.items ?? [];
  const total = search.data?.total ?? 0;
  const cachedKinds = meta.data?.cachedKinds ?? [];

  const toggleCluster = (id: string) => {
    setOffset(0);
    setClusterIds((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));
  };

  const reset = () => {
    setQ("");
    setKind(ANY_KIND);
    setNamespace("");
    setLabelSelector("");
    setUnhealthy(false);
    setClusterIds([]);
    setOffset(0);
  };

  return (
    <div className="space-y-6 p-6">
      <div className="flex items-start justify-between gap-4">
        <div>
          <h1 className="text-xl font-semibold">Search</h1>
          <p className="text-sm text-muted-foreground">
            Every indexed object across every connected cluster. Served from the platform&apos;s resource cache — so
            it is fast and works while a cluster is down, and each row states when it was last seen.
          </p>
        </div>
        <Button variant="outline" render={<Link href="/kubernetes" />}>
          <Boxes className="mr-2 h-4 w-4" />
          Fleet
        </Button>
      </div>

      <Card>
        <CardContent className="space-y-4 p-4">
          <div className="grid gap-3 lg:grid-cols-4">
            <div className="space-y-1.5 lg:col-span-2">
              <Label htmlFor="search-q">Name contains</Label>
              <Input
                id="search-q"
                value={q}
                onChange={(e) => {
                  setQ(e.target.value);
                  setOffset(0);
                }}
                placeholder="payment-api"
              />
            </div>
            <div className="space-y-1.5">
              <Label>Kind</Label>
              <Select
                value={kind}
                onValueChange={(v) => {
                  setKind(v ?? ANY_KIND);
                  setOffset(0);
                }}
              >
                <SelectTrigger className="w-full">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value={ANY_KIND}>Any indexed kind</SelectItem>
                  {cachedKinds.map((k) => (
                    <SelectItem key={k} value={k}>
                      {k}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="search-ns">Namespace</Label>
              <Input
                id="search-ns"
                value={namespace}
                onChange={(e) => {
                  setNamespace(e.target.value);
                  setOffset(0);
                }}
                placeholder="production — or team-*"
              />
            </div>
          </div>

          <div className="grid gap-3 lg:grid-cols-2">
            <div className="space-y-1.5">
              <Label htmlFor="search-labels">Label selector</Label>
              <Input
                id="search-labels"
                value={labelSelector}
                onChange={(e) => {
                  setLabelSelector(e.target.value);
                  setOffset(0);
                }}
                placeholder="app=web,tier=frontend"
              />
            </div>
            <div className="flex items-end gap-3">
              <label className="flex items-center gap-2 text-sm">
                <input
                  type="checkbox"
                  checked={unhealthy}
                  onChange={(e) => {
                    setUnhealthy(e.target.checked);
                    setOffset(0);
                  }}
                />
                Unhealthy only
              </label>
              <Button variant="ghost" size="sm" onClick={reset}>
                <X className="mr-2 h-4 w-4" />
                Reset
              </Button>
            </div>
          </div>

          <div className="space-y-1.5">
            <Label>Clusters</Label>
            <div className="flex flex-wrap gap-2">
              {(clusters.data?.items ?? []).map((c) => {
                const on = clusterIds.includes(c.id);
                return (
                  <button key={c.id} type="button" onClick={() => toggleCluster(c.id)}>
                    <Badge
                      variant="outline"
                      className={on ? "border-primary text-primary" : "border-border/60 text-muted-foreground"}
                    >
                      {c.name}
                    </Badge>
                  </button>
                );
              })}
              {clusterIds.length === 0 && (
                <span className="text-xs text-muted-foreground">No filter — searching every cluster.</span>
              )}
            </div>
          </div>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>
            {total} match{total === 1 ? "" : "es"}
          </CardTitle>
          <CardDescription>
            Only indexed kinds are searchable ({cachedKinds.join(", ") || "loading"}). The API server stays the
            source of truth — open an object to read it live.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <QueryState
            isLoading={search.isLoading}
            isError={search.isError}
            error={search.error}
            isEmpty={items.length === 0}
            emptyIcon={SearchIcon}
            emptyTitle="Nothing matched"
            emptyText="Widen the filters, or wait for the next cache sync if the object is new."
          >
            <div className="overflow-x-auto">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Cluster</TableHead>
                    <TableHead>Kind</TableHead>
                    <TableHead>Namespace</TableHead>
                    <TableHead>Name</TableHead>
                    <TableHead>Status</TableHead>
                    <TableHead>Labels</TableHead>
                    <TableHead>Seen</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {items.map((hit) => (
                    <TableRow key={`${hit.clusterId}-${hit.kind}-${hit.namespace}-${hit.name}`}>
                      <TableCell>
                        <Link href={`/kubernetes/clusters/${hit.clusterId}`} className="hover:text-primary">
                          {hit.clusterName}
                        </Link>
                      </TableCell>
                      <TableCell className="text-muted-foreground">{hit.kind}</TableCell>
                      <TableCell className="font-mono text-xs">{hit.namespace || "—"}</TableCell>
                      <TableCell className="font-medium">
                        <Link
                          href={`/kubernetes/clusters/${hit.clusterId}?kind=${hit.kind}&namespace=${encodeURIComponent(hit.namespace)}&name=${encodeURIComponent(hit.name)}`}
                          className="hover:text-primary"
                        >
                          {hit.name}
                        </Link>
                      </TableCell>
                      <TableCell>{hit.status ? <StatusBadge status={hit.status} /> : "—"}</TableCell>
                      <TableCell className="max-w-xs truncate font-mono text-xs text-muted-foreground">
                        {Object.entries(hit.labels)
                          .slice(0, 3)
                          .map(([k, v]) => `${k}=${v}`)
                          .join(" ") || "—"}
                      </TableCell>
                      <TableCell className="tabular-nums text-muted-foreground">{relTime(hit.seenAt)} ago</TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>

            {total > PAGE && (
              <div className="flex items-center justify-between pt-4 text-sm">
                <span className="text-muted-foreground">
                  <Layers className="mr-1 inline h-3.5 w-3.5" />
                  {offset + 1}–{Math.min(offset + PAGE, total)} of {total}
                </span>
                <div className="flex gap-2">
                  <Button
                    variant="outline"
                    size="sm"
                    disabled={offset === 0}
                    onClick={() => setOffset(Math.max(0, offset - PAGE))}
                  >
                    Previous
                  </Button>
                  <Button
                    variant="outline"
                    size="sm"
                    disabled={offset + PAGE >= total}
                    onClick={() => setOffset(offset + PAGE)}
                  >
                    Next
                  </Button>
                </div>
              </div>
            )}
          </QueryState>
        </CardContent>
      </Card>
    </div>
  );
}
