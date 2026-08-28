"use client";

import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Badge } from "@/components/ui/badge";
import { Search, Database } from "lucide-react";
import { api, isApiError } from "@/lib/api";
import { QueryState } from "@/components/api/QueryState";
import { useLayoutStore } from "@/lib/store";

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

  const query = useQuery({
    queryKey: ["es-indices", selectedSource],
    queryFn: () => api.query.es.indices(selectedSource!),
    enabled: !!selectedSource && selectedSourceType === "elasticsearch",
  });

  const indices: IndexRow[] = (query.data?.items ?? []).map(parseIndex);
  const filteredIndices = indices.filter((idx) =>
    idx.name.toLowerCase().includes(search.toLowerCase())
  );

  return (
    <div className="p-6 space-y-6">
      <div className="flex flex-col gap-2">
        <h1 className="text-3xl font-bold tracking-tight">Indices</h1>
        <p className="text-muted-foreground">Manage and monitor Elasticsearch indices.</p>
      </div>

      <Card>
        <CardHeader>
          <div className="flex items-center justify-between">
            <div>
              <CardTitle>Index Management</CardTitle>
              <CardDescription>A list of all indices in the current cluster.</CardDescription>
            </div>
            <div className="relative w-64">
              <Search className="absolute left-2.5 top-2.5 h-4 w-4 text-muted-foreground" />
              <Input
                type="search"
                placeholder="Search indices..."
                className="pl-8"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
              />
            </div>
          </div>
        </CardHeader>
        <CardContent>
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
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Index Name</TableHead>
                    <TableHead>Health</TableHead>
                    <TableHead>Document Count</TableHead>
                    <TableHead>Size</TableHead>
                    <TableHead>Status</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {filteredIndices.length === 0 ? (
                    <TableRow>
                      <TableCell colSpan={5} className="text-center h-24 text-muted-foreground">
                        No indices found matching &quot;{search}&quot;
                      </TableCell>
                    </TableRow>
                  ) : (
                    filteredIndices.map((idx) => (
                      <TableRow key={idx.name} className="cursor-pointer hover:bg-muted/50">
                        <TableCell className="font-medium font-mono text-sm">{idx.name}</TableCell>
                        <TableCell>
                          <Badge
                            variant="outline"
                            className={
                              idx.health === "green"
                                ? "border-emerald-500 text-emerald-500"
                                : idx.health === "yellow"
                                ? "border-amber-500 text-amber-500"
                                : "border-destructive text-destructive"
                            }
                          >
                            {idx.health || "unknown"}
                          </Badge>
                        </TableCell>
                        <TableCell>{idx.docs || "—"}</TableCell>
                        <TableCell>{idx.size || "—"}</TableCell>
                        <TableCell className="text-muted-foreground">{idx.status || "—"}</TableCell>
                      </TableRow>
                    ))
                  )}
                </TableBody>
              </Table>
            </QueryState>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
