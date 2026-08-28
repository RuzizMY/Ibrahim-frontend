"use client";

// API catalog index (PLAN_4 P2). Every API in the workspace, whatever format its
// specification arrived in.

import { useState } from "react";
import Link from "next/link";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { QueryState } from "@/components/api/QueryState";
import { toast } from "@/components/api/toast";
import { ImportSpecDialog } from "@/components/api-catalog/ImportSpecDialog";
import { isApiError } from "@/lib/api";
import { useCatalogApis, useDeleteCatalogApi } from "@/hooks/api/useApiCatalog";
import type { CatalogApi } from "@/lib/api/endpoints/api-catalog";
import { BookOpen, Radio, Trash2, Upload } from "lucide-react";

const KIND_LABEL: Record<CatalogApi["kind"], string> = {
  rest: "REST",
  graphql: "GraphQL",
  async: "Events",
  grpc: "gRPC",
};

export default function ApiCatalogPage() {
  const query = useCatalogApis();
  const del = useDeleteCatalogApi();
  const [importOpen, setImportOpen] = useState(false);

  const apis = query.data?.items ?? [];

  const handleDelete = async (api: CatalogApi) => {
    if (!window.confirm(`Delete "${api.name}" and every stored revision? This cannot be undone.`)) {
      return;
    }
    try {
      await del.mutateAsync(api.id);
      toast.success("API removed from the catalog.");
    } catch (err) {
      toast.error(isApiError(err) ? err.message : "Could not delete this API.");
    }
  };

  return (
    <div className="p-6 space-y-6">
      <div className="flex items-center justify-between">
        <div className="flex flex-col gap-2">
          <h1 className="text-3xl font-bold tracking-tight">API Catalog</h1>
          <p className="text-muted-foreground">
            Specifications become data: import once, then browse endpoints, models and live traffic
            from one place.
          </p>
        </div>
        <Button onClick={() => setImportOpen(true)}>
          <Upload className="mr-2 h-4 w-4" />
          Import spec
        </Button>
      </div>

      <QueryState
        isLoading={query.isLoading}
        isError={query.isError}
        error={query.error}
        isEmpty={apis.length === 0}
        onRetry={() => query.refetch()}
        emptyIcon={BookOpen}
        emptyTitle="No APIs in the catalog"
        emptyText="Import an OpenAPI 3 or Swagger 2 document — paste it, upload a file, point at a URL, or pull it from git."
      >
        <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
          {apis.map((api) => (
            <Card key={api.id} className="flex flex-col">
              <CardHeader className="pb-3">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0 space-y-1">
                    <CardTitle className="truncate text-base">
                      <Link href={`/api-catalog/${api.slug}`} className="hover:underline">
                        {api.name}
                      </Link>
                    </CardTitle>
                    <CardDescription className="truncate font-mono text-xs">{api.slug}</CardDescription>
                  </div>
                  <Badge variant="outline" className="border-border/60 text-muted-foreground">
                    {KIND_LABEL[api.kind]}
                  </Badge>
                </div>
              </CardHeader>
              <CardContent className="flex flex-1 flex-col justify-between gap-4">
                <div className="space-y-3">
                  {api.description && (
                    <p className="line-clamp-2 text-sm text-muted-foreground">{api.description}</p>
                  )}
                  <div className="flex flex-wrap items-center gap-1.5">
                    {api.observeServiceId ? (
                      <Badge variant="outline" className="border-emerald-500 text-emerald-500">
                        <Radio className="mr-1 h-3 w-3" />
                        metrics linked
                      </Badge>
                    ) : (
                      <Badge variant="outline" className="border-border/60 text-muted-foreground">
                        no metrics link
                      </Badge>
                    )}
                    {api.tags.map((tag) => (
                      <Badge
                        key={tag}
                        variant="outline"
                        className="border-border/60 text-muted-foreground"
                      >
                        {tag}
                      </Badge>
                    ))}
                  </div>
                  {!api.currentVersionId && (
                    <p className="text-xs text-amber-500">No specification imported yet.</p>
                  )}
                </div>
                <div className="flex items-center gap-2">
                  <Link href={`/api-catalog/${api.slug}`} className="flex-1">
                    <Button variant="outline" size="sm" className="w-full">
                      Explore
                    </Button>
                  </Link>
                  <Button
                    variant="ghost"
                    size="icon"
                    aria-label={`Delete ${api.name}`}
                    onClick={() => handleDelete(api)}
                  >
                    <Trash2 className="h-4 w-4 text-muted-foreground" />
                  </Button>
                </div>
              </CardContent>
            </Card>
          ))}
        </div>
      </QueryState>

      <ImportSpecDialog open={importOpen} onOpenChange={setImportOpen} />
    </div>
  );
}
