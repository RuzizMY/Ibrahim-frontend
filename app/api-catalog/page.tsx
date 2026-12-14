"use client";

// API catalog index (PLAN_4 P2). Every API in the workspace, whatever format its
// specification arrived in.

import { useState } from "react";
import Link from "next/link";
import { Button } from "@/components/ui/button";
import { Frame, GlowCard, KpiRow, KpiTile, Meta, Pill, StatusDot, StatusPill, confirmAction, ValueSkeleton } from "@/components/ops";
import { useAuthStore } from "@/lib/auth-store";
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
  const workspace = useAuthStore((st) => st.workspaces.find((w) => w.id === st.activeWorkspaceId) ?? null);

  const handleDelete = async (api: CatalogApi) => {
    if (
      !(await confirmAction({
        title: `Delete "${api.name}" from the catalog?`,
        description: "Every stored revision is deleted too. This cannot be undone.",
        confirmLabel: "Delete API",
        tone: "danger",
      }))
    ) {
      return;
    }
    try {
      await del.mutateAsync(api.id);
      toast.success("API removed from the catalog.");
    } catch (err) {
      toast.error(isApiError(err) ? err.message : "Could not delete this API.");
    }
  };

  const linked = apis.filter((a) => a.observeServiceId).length;
  const withoutSpec = apis.filter((a) => !a.currentVersionId).length;

  return (
    <div className="@container w-full space-y-5 p-3 sm:p-4">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">API Catalog</h1>
          <p className="mt-1 text-[13px] text-muted-foreground">
            Specifications become data: import once, then browse endpoints, models and live traffic
            from one place.
          </p>
        </div>
        {/* The one brand CTA on this screen. */}
        <Button size="sm" className="cta" onClick={() => setImportOpen(true)}>
          <Upload className="size-3.5" />
          Import spec
        </Button>
      </div>

      <KpiRow>
        <KpiTile label="APIs" value={query.isLoading ? <ValueSkeleton /> : apis.length} />
        <KpiTile label="Metrics linked" status={linked > 0 ? "ok" : "neutral"} value={linked} unit={`/ ${apis.length}`} />
        <KpiTile label="Awaiting a specification" status={withoutSpec > 0 ? "warn" : "neutral"} value={withoutSpec} />
        <KpiTile label="Tags" value={new Set(apis.flatMap((a) => a.tags)).size} />
      </KpiRow>

      <Frame
        crumbs={[workspace?.slug ?? "workspace", "api", "Catalog"]}
        description="Imported specifications and the operations each one describes."
        right={<Meta parts={[`${apis.length} ${apis.length === 1 ? "API" : "APIs"}`]} />}
      >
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
        <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
          {apis.map((api) => (
            <GlowCard key={api.id} className="flex flex-col p-4 [&>div.relative]:flex [&>div.relative]:flex-1 [&>div.relative]:flex-col">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0 space-y-0.5">
                    <p className="truncate text-sm font-semibold text-foreground">
                      <Link href={`/api-catalog/${api.slug}`} className="hover:underline">
                        {api.name}
                      </Link>
                    </p>
                    <p className="truncate text-[11px] text-fg-subtle">{api.slug}</p>
                  </div>
                  <Pill className="shrink-0 text-[11px]">{KIND_LABEL[api.kind]}</Pill>
                </div>
              <div className="mt-3 flex flex-1 flex-col justify-between gap-4">
                <div className="space-y-3">
                  {api.description && (
                    <p className="line-clamp-2 text-[13px] text-muted-foreground">{api.description}</p>
                  )}
                  <div className="flex flex-wrap items-center gap-1.5">
                    {api.observeServiceId ? (
                      <StatusPill status="ok" className="gap-1">
                        <Radio className="size-3" />
                        metrics linked
                      </StatusPill>
                    ) : (
                      <StatusPill status="neutral">no metrics link</StatusPill>
                    )}
                    {api.tags.map((tag) => (
                      <Pill key={tag} className="text-[11px]">
                        {tag}
                      </Pill>
                    ))}
                  </div>
                  {!api.currentVersionId && (
                    <p className="flex items-center gap-2 text-xs text-warn"><StatusDot status="warn" />No specification imported yet.</p>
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
                    <Trash2 className="size-4 text-fg-subtle" />
                  </Button>
                </div>
              </div>
            </GlowCard>
          ))}
        </div>
      </QueryState>
      </Frame>

      <ImportSpecDialog open={importOpen} onOpenChange={setImportOpen} />
    </div>
  );
}
