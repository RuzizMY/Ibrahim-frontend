"use client";

// Every Ingress route across the fleet, one row per host + path.
//
// Read from the resource cache through cross-cluster search — the same single
// database query `/kubernetes/search` runs — so listing routes contacts no
// cluster. That also means a row is as old as its `seen` column says; the joined
// path with the break named (Service → endpoints → pods) is the live view on a
// cluster's Network tab, which is where each row links.

import { useMemo, useState } from "react";
import Link from "next/link";
import { Route } from "lucide-react";

import { QueryState } from "@/components/api/QueryState";
import { FrameTable, StatusBadge, relTime, useWorkspaceSlug } from "@/components/k8s/shared";
import { Frame, Meta, Pill } from "@/components/ops";
import { Input } from "@/components/ui/input";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { useK8sSearch } from "@/hooks/api/useK8s";
import type { SearchHit } from "@/lib/api/endpoints/k8s";

/** The search route's ceiling. Past it the tail is named, not silently dropped. */
const LIMIT = 500;

interface RouteRow {
  key: string;
  clusterId: string;
  clusterName: string;
  namespace: string;
  ingress: string;
  ingressClass: string | null;
  host: string | null;
  path: string;
  service: string | null;
  port: string | number | null;
  tls: boolean;
  address: string[];
  status: string;
  seenAt: string;
}

const strings = (v: unknown): string[] => (Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : []);

/** One Ingress → its rules. An Ingress with no rule still gets a row, so it is not invisible. */
function rowsOf(hit: SearchHit): RouteRow[] {
  const detail = hit.summary.detail ?? {};
  const tlsHosts = strings(detail.tls);
  const base = {
    clusterId: hit.clusterId,
    clusterName: hit.clusterName,
    namespace: hit.namespace,
    ingress: hit.name,
    ingressClass: typeof detail.ingressClass === "string" ? detail.ingressClass : null,
    address: strings(detail.address),
    status: hit.status,
    seenAt: hit.seenAt,
  };
  const id = `${hit.clusterId}/${hit.namespace}/${hit.name}`;
  const rules = Array.isArray(detail.rules) ? (detail.rules as Array<Record<string, unknown>>) : [];
  if (rules.length === 0) {
    return [{ ...base, key: id, host: null, path: "", service: null, port: null, tls: tlsHosts.length > 0 }];
  }
  return rules.map((r, i) => {
    const host = typeof r.host === "string" && r.host ? r.host : null;
    return {
      ...base,
      key: `${id}#${i}`,
      host,
      path: typeof r.path === "string" ? r.path : "/",
      service: typeof r.service === "string" ? r.service : null,
      port: typeof r.port === "string" || typeof r.port === "number" ? r.port : null,
      tls: host !== null && tlsHosts.includes(host),
    };
  });
}

export function FleetIngressRoutes() {
  const workspaceSlug = useWorkspaceSlug();
  const [filter, setFilter] = useState("");
  const search = useK8sSearch({ kind: ["ingresses"], limit: LIMIT });

  const rows = useMemo(
    () =>
      (search.data?.items ?? [])
        .flatMap(rowsOf)
        .sort(
          (a, b) =>
            (a.host ?? "￿").localeCompare(b.host ?? "￿") ||
            a.path.localeCompare(b.path) ||
            a.clusterName.localeCompare(b.clusterName),
        ),
    [search.data],
  );

  const needle = filter.trim().toLowerCase();
  const visible = useMemo(
    () =>
      needle
        ? rows.filter((r) =>
            [r.host, r.path, r.service, r.clusterName, r.namespace, r.ingress, r.ingressClass]
              .filter(Boolean)
              .some((v) => String(v).toLowerCase().includes(needle)),
          )
        : rows,
    [rows, needle],
  );

  const ingresses = search.data?.items.length ?? 0;
  const total = search.data?.total ?? 0;

  return (
    <Frame
      crumbs={[workspaceSlug, "kubernetes", "ingress routes"]}
      right={
        <Meta
          parts={[
            `${rows.length} route${rows.length === 1 ? "" : "s"}`,
            `${ingresses} ingress${ingresses === 1 ? "" : "es"}`,
            "from the resource cache",
          ]}
        />
      }
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-[13px] text-muted-foreground">
          Every host and path an Ingress routes, across all clusters. Open a cluster&apos;s Network tab for the live
          path behind a route.
        </p>
        <Input
          value={filter}
          onChange={(e) => setFilter(e.target.value)}
          placeholder="Filter by host, service, cluster…"
          className="h-8 w-full text-xs sm:w-64"
        />
      </div>
      {total > ingresses && (
        <p className="text-xs text-warn">
          Showing the first {ingresses} of {total} ingresses — use Search to reach the rest.
        </p>
      )}
      <QueryState
        isLoading={search.isLoading}
        isError={search.isError}
        error={search.error}
        isEmpty={visible.length === 0}
        emptyIcon={Route}
        emptyTitle={rows.length === 0 ? "No ingress routes indexed" : "No route matches the filter"}
        emptyText={
          rows.length === 0
            ? "No Ingress was found at the last cache sync. The cache syncs on a backend schedule."
            : "Try a host, a service name or a cluster."
        }
      >
        <FrameTable>
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead className="pl-4">host</TableHead>
                <TableHead>path</TableHead>
                <TableHead>service</TableHead>
                <TableHead>cluster</TableHead>
                <TableHead>namespace · ingress</TableHead>
                <TableHead>class</TableHead>
                <TableHead>https</TableHead>
                <TableHead>address</TableHead>
                <TableHead>status</TableHead>
                <TableHead className="pr-4 text-right">seen</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {visible.map((r) => (
                <TableRow key={r.key}>
                  <TableCell className="pl-4 text-xs">
                    {r.host ? (
                      <a
                        href={`${r.tls ? "https" : "http"}://${r.host}${r.path.startsWith("/") ? r.path : ""}`}
                        target="_blank"
                        rel="noreferrer"
                        className="text-foreground hover:text-primary"
                      >
                        {r.host}
                      </a>
                    ) : (
                      <span className="text-fg-subtle" title="The rule names no host, so it matches every host">
                        any host
                      </span>
                    )}
                  </TableCell>
                  <TableCell className="text-xs text-muted-foreground">{r.path || "—"}</TableCell>
                  <TableCell className="text-xs text-muted-foreground">
                    {r.service ? (
                      <>
                        <span className="text-foreground">{r.service}</span>
                        {r.port !== null && <span className="tabular-nums text-fg-subtle">:{r.port}</span>}
                      </>
                    ) : (
                      "—"
                    )}
                  </TableCell>
                  <TableCell className="text-xs">
                    <Link href={`/kubernetes/clusters/${r.clusterId}`} className="text-foreground hover:text-primary">
                      {r.clusterName}
                    </Link>
                  </TableCell>
                  <TableCell className="text-xs text-muted-foreground">
                    {r.namespace} <span className="text-fg-subtle">·</span> {r.ingress}
                  </TableCell>
                  <TableCell>
                    {r.ingressClass ? (
                      <Pill className="px-2 py-0 text-[11px]">{r.ingressClass}</Pill>
                    ) : (
                      <span className="text-xs text-fg-subtle">—</span>
                    )}
                  </TableCell>
                  <TableCell className="text-xs">
                    {r.tls ? <span className="text-ok">tls</span> : <span className="text-fg-subtle">http only</span>}
                  </TableCell>
                  <TableCell className="tabular-nums text-xs text-muted-foreground">
                    {r.address.length > 0 ? r.address.join(", ") : "—"}
                  </TableCell>
                  <TableCell>
                    <StatusBadge status={r.status} fixed />
                  </TableCell>
                  <TableCell className="pr-4 text-right tabular-nums text-[11px] text-fg-subtle">
                    {relTime(r.seenAt)} ago
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </FrameTable>
      </QueryState>
    </Frame>
  );
}
