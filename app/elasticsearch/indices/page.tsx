"use client";

import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Input } from "@/components/ui/input";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Search, Database } from "lucide-react";
import { api, isApiError } from "@/lib/api";
import { QueryState } from "@/components/api/QueryState";
import { useLayoutStore } from "@/lib/store";
import { useWorkspaceSlug } from "@/lib/auth-store";
import {
  Eyebrow,
  Frame,
  KpiRow,
  KpiTile,
  Meta,
  PanelHeader,
  StatusPill,
  statusTone,
} from "@/components/ops";
import { useSourceCrumb } from "@/components/query/DiscoverFrame";

interface IndexRow {
  name: string;
  health: string;
  docs: string;
  size: string;
  status: string;
}

function readStr(row: Record<string, unknown>, ...keys: string[]): string {
  for (const key of keys) {
    const value = row[key];
    if (value !== undefined && value !== null && value !== "") {
      return String(value);
    }
  }
  return "";
}

function formatBytes(value: string): string {
  const bytes = Number(value);
  if (!Number.isFinite(bytes) || bytes <= 0) return value;
  const units = ["B", "KB", "MB", "GB", "TB", "PB"];
  const i = Math.min(Math.floor(Math.log(bytes) / Math.log(1024)), units.length - 1);
  const size = bytes / Math.pow(1024, i);
  return `${size.toFixed(i === 0 ? 0 : 1)} ${units[i]}`;
}

function parseIndex(item: unknown): IndexRow {
  const row = (item && typeof item === "object" ? item : {}) as Record<string, unknown>;
  // store.size / storeSize are pre-formatted; sizeBytes is raw bytes.
  const rawSize = readStr(row, "store.size", "storeSize");
  const size = rawSize || formatBytes(readStr(row, "sizeBytes"));
  return {
    name: readStr(row, "name", "index"),
    health: readStr(row, "health"),
    docs: readStr(row, "docs.count", "docsCount"),
    size,
    status: readStr(row, "status"),
  };
}

export default function IndicesPage() {
  const [search, setSearch] = useState("");
  const { selectedSource, selectedSourceType } = useLayoutStore();
  const workspaceSlug = useWorkspaceSlug();
  const sourceName = useSourceCrumb(selectedSource);

  const query = useQuery({
    queryKey: ["es-indices", selectedSource],
    queryFn: () => api.query.es.indices(selectedSource!),
    enabled: !!selectedSource && selectedSourceType === "elasticsearch",
  });

  const indices: IndexRow[] = (query.data?.items ?? []).map(parseIndex);
  const filteredIndices = indices.filter((idx) =>
    idx.name.toLowerCase().includes(search.toLowerCase())
  );

  const countBy = (h: string) => indices.filter((idx) => idx.health === h).length;

  return (
    <div className="@container mx-auto w-full max-w-7xl space-y-5 p-4 lg:p-6">
      <div className="pb-3">
        <Eyebrow>data · elasticsearch</Eyebrow>
        <h1 className="mt-1.5 text-2xl font-semibold tracking-tight">Indices</h1>
        <p className="mt-1 text-[13px] text-muted-foreground">Manage and monitor Elasticsearch indices.</p>
      </div>

      {selectedSource && indices.length > 0 && (
        <KpiRow>
          <KpiTile label="Indices" value={indices.length} />
          <KpiTile label="Green" status="ok" value={countBy("green")} />
          <KpiTile label="Yellow" status="warn" value={countBy("yellow")} />
          <KpiTile label="Red" status="error" value={countBy("red")} />
        </KpiRow>
      )}

      <Frame
        crumbs={[workspaceSlug, "elasticsearch", sourceName || "no source", "indices"]}
        right={
          selectedSource && indices.length > 0 ? (
            <Meta parts={[`${filteredIndices.length} of ${indices.length}`]} />
          ) : undefined
        }
      >
        <div className="flex flex-wrap items-center justify-between gap-3">
          <PanelHeader title="Index management" meta="every index in the current cluster" className="min-w-0 flex-1" />
          <div className="relative w-full shrink-0 sm:w-64">
            <Search className="absolute left-2.5 top-1/2 size-3.5 -translate-y-1/2 text-fg-subtle" />
            <Input
              type="search"
              placeholder="Search indices..."
              className="h-8 pl-8 text-xs"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
          </div>
        </div>
        {!selectedSource ? (
          <QueryState
            isLoading={false}
            isEmpty
            emptyIcon={Database}
            emptyTitle="No source selected"
            emptyText="Select an Elasticsearch source from the sidebar"
          >
            {null}
          </QueryState>
        ) : (
          <QueryState
            isLoading={query.isLoading}
            isError={query.isError}
            error={isApiError(query.error) ? query.error : undefined}
            isEmpty={indices.length === 0}
            emptyIcon={Database}
            emptyTitle="No indices found"
            emptyText="This cluster has no indices to display."
            onRetry={() => query.refetch()}
          >
            <div className="-mx-3 -mb-3 overflow-x-auto border-t border-border sm:-mx-4 sm:-mb-4">
              <Table className="text-xs">
                <TableHeader>
                  <TableRow className="text-[11px]">
                    <TableHead className="px-3 font-normal text-fg-subtle sm:px-4">index</TableHead>
                    <TableHead className="w-[100px] font-normal text-fg-subtle">health</TableHead>
                    <TableHead className="text-right font-normal text-fg-subtle">documents</TableHead>
                    <TableHead className="text-right font-normal text-fg-subtle">size</TableHead>
                    <TableHead className="px-3 font-normal text-fg-subtle sm:px-4">status</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {filteredIndices.length === 0 ? (
                    <TableRow>
                      <TableCell colSpan={5} className="h-24 text-center text-[13px] text-fg-subtle">
                        No indices found matching &quot;{search}&quot;
                      </TableCell>
                    </TableRow>
                  ) : (
                    filteredIndices.map((idx) => (
                      <TableRow key={idx.name} className="cursor-pointer transition-colors hover:bg-elev-3">
                        <TableCell className="px-3 text-foreground sm:px-4">{idx.name}</TableCell>
                        <TableCell>
                          <StatusPill
                            status={idx.health ? statusTone(idx.health) : "neutral"}
                            className="w-[74px] justify-center"
                          >
                            {idx.health || "unknown"}
                          </StatusPill>
                        </TableCell>
                        <TableCell className="text-right tabular-nums text-muted-foreground">
                          {idx.docs || "—"}
                        </TableCell>
                        <TableCell className="text-right tabular-nums text-muted-foreground">
                          {idx.size || "—"}
                        </TableCell>
                        <TableCell className="px-3 text-muted-foreground sm:px-4">{idx.status || "—"}</TableCell>
                      </TableRow>
                    ))
                  )}
                </TableBody>
              </Table>
            </div>
          </QueryState>
        )}
      </Frame>
    </div>
  );
}
