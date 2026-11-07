"use client";

// Cross-cluster resource search (PLAN_5 K3).
//
// One query against the backend's resource cache, not a fan-out — which is the
// only reason "find every pod called payment-api" is answerable across 100
// clusters at all. The trade is freshness, so every row shows when the poll last
// saw it and the header says plainly that this is an index, not the API server.

import { Suspense, useMemo, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { Boxes, Layers, Search as SearchIcon, X } from "lucide-react";

import { QueryState } from "@/components/api/QueryState";
import { FrameTable, StatusBadge, relTime, useWorkspaceSlug } from "@/components/k8s/shared";
import { Eyebrow, FilterChips, Frame, Meta } from "@/components/ops";
import { Button } from "@/components/ui/button";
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
import { cn } from "@/lib/utils";

const ANY_KIND = "__any";
const PAGE = 100;

export default function KubernetesSearchPage() {
  return (
    <Suspense>
      <SearchInner />
    </Suspense>
  );
}

function SearchInner() {
  const workspaceSlug = useWorkspaceSlug();
  const meta = useK8sMeta();
  const clusters = useClusters();
  // the command bar links here ("Show failed pods", "Search for …") — the URL seeds the form
  const params = useSearchParams();

  const [q, setQ] = useState(params.get("q") ?? "");
  const [kind, setKind] = useState<string>(params.get("kind") ?? ANY_KIND);
  const [namespace, setNamespace] = useState(params.get("namespace") ?? "");
  const [labelSelector, setLabelSelector] = useState("");
  const [unhealthy, setUnhealthy] = useState(params.get("unhealthy") === "1");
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

  const labelClass = "text-[11px] font-normal text-fg-subtle";

  return (
    <div className="@container w-full space-y-5 p-3 sm:p-4">
      <div className="flex flex-wrap items-end justify-between gap-3 pb-3">
        <div className="min-w-0">
          <Eyebrow>platform · kubernetes</Eyebrow>
          <h1 className="mt-1.5 text-2xl font-semibold tracking-tight">Search</h1>
          <p className="mt-1 max-w-2xl text-[13px] text-muted-foreground">
            Every indexed object across every connected cluster. Served from the platform&apos;s resource cache — so
            it is fast and works while a cluster is down, and each row states when it was last seen.
          </p>
        </div>
        <Button variant="outline" render={<Link href="/kubernetes" />}>
          <Boxes className="mr-2 size-4" />
          Fleet
        </Button>
      </div>

      <Frame
        crumbs={[workspaceSlug, "kubernetes", "search"]}
        right={
          <Button variant="ghost" size="xs" onClick={reset}>
            <X className="size-3" />
            Reset
          </Button>
        }
      >
        <div className="grid gap-3 lg:grid-cols-4">
          <div className="space-y-1.5 lg:col-span-2">
            <Label htmlFor="search-q" className={labelClass}>
              Name contains
            </Label>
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
            <Label className={labelClass}>Kind</Label>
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
            <Label htmlFor="search-ns" className={labelClass}>
              Namespace
            </Label>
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

        <div className="space-y-1.5">
          <Label htmlFor="search-labels" className={labelClass}>
            Label selector
          </Label>
          <Input
            id="search-labels"
            value={labelSelector}
            onChange={(e) => {
              setLabelSelector(e.target.value);
              setOffset(0);
            }}
            placeholder="app=web,tier=frontend"
            className="font-mono text-xs"
          />
        </div>

        <div className="space-y-1.5">
          <Label className={labelClass}>Clusters</Label>
          <div className="flex flex-wrap items-center gap-1.5">
            {(clusters.data?.items ?? []).map((c) => {
              const on = clusterIds.includes(c.id);
              return (
                <button
                  key={c.id}
                  type="button"
                  aria-pressed={on}
                  onClick={() => toggleCluster(c.id)}
                  className={cn(
                    "rounded-md px-2 py-1 text-xs transition-colors duration-200",
                    on ? "bg-elev-3 text-foreground" : "text-fg-subtle hover:text-foreground",
                  )}
                >
                  {c.name}
                </button>
              );
            })}
            {clusterIds.length === 0 && (
              <span className="text-[11px] text-fg-subtle">No filter — searching every cluster.</span>
            )}
          </div>
        </div>
      </Frame>

      <Frame
        crumbs={[workspaceSlug, "kubernetes", "results"]}
        right={<Meta parts={[`${total} match${total === 1 ? "" : "es"}`, "from the index"]} />}
        bodyClassName="p-0 sm:p-0 space-y-0"
      >
        <FilterChips
          options={[
            { value: "all", label: "All objects" },
            { value: "unhealthy", label: "Unhealthy only" },
          ]}
          value={unhealthy ? "unhealthy" : "all"}
          onChange={(v) => {
            setUnhealthy(v === "unhealthy");
            setOffset(0);
          }}
        />
        <p className="px-3 py-2.5 text-[13px] text-muted-foreground sm:px-4">
          Only indexed kinds are searchable ({cachedKinds.join(", ") || "loading"}). The API server stays the source
          of truth — open an object to read it live.
        </p>
        <QueryState
          isLoading={search.isLoading}
          isError={search.isError}
          error={search.error}
          isEmpty={items.length === 0}
          emptyIcon={SearchIcon}
          emptyTitle="Nothing matched"
          emptyText="Widen the filters, or wait for the next cache sync if the object is new."
        >
          <FrameTable className="mx-0 sm:mx-0">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead className="pl-4">cluster</TableHead>
                  <TableHead>kind</TableHead>
                  <TableHead>namespace</TableHead>
                  <TableHead>name</TableHead>
                  <TableHead>status</TableHead>
                  <TableHead>labels</TableHead>
                  <TableHead className="pr-4 text-right">seen</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {items.map((hit) => (
                  <TableRow key={`${hit.clusterId}-${hit.kind}-${hit.namespace}-${hit.name}`}>
                    <TableCell className="pl-4 text-xs">
                      <Link href={`/kubernetes/clusters/${hit.clusterId}`} className="text-muted-foreground hover:text-primary">
                        {hit.clusterName}
                      </Link>
                    </TableCell>
                    <TableCell className="text-xs text-muted-foreground">{hit.kind}</TableCell>
                    <TableCell className="text-xs text-muted-foreground">{hit.namespace || "—"}</TableCell>
                    <TableCell className="text-xs">
                      <Link
                        href={`/kubernetes/clusters/${hit.clusterId}?kind=${hit.kind}&namespace=${encodeURIComponent(hit.namespace)}&name=${encodeURIComponent(hit.name)}`}
                        className="text-foreground hover:text-primary"
                      >
                        {hit.name}
                      </Link>
                    </TableCell>
                    <TableCell>
                      {hit.status ? <StatusBadge status={hit.status} fixed /> : <span className="text-fg-subtle">—</span>}
                    </TableCell>
                    <TableCell className="max-w-xs truncate text-[11px] text-fg-subtle">
                      {Object.entries(hit.labels)
                        .slice(0, 3)
                        .map(([k, v]) => `${k}=${v}`)
                        .join(" ") || "—"}
                    </TableCell>
                    <TableCell className="pr-4 text-right tabular-nums text-[11px] text-fg-subtle">
                      {relTime(hit.seenAt)} ago
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </FrameTable>

          {total > PAGE && (
            <div className="flex items-center justify-between border-t border-border px-3 py-2 sm:px-4">
              <span className="inline-flex items-center gap-1.5 tabular-nums text-[11px] text-fg-subtle">
                <Layers className="size-3" />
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
      </Frame>
    </div>
  );
}
