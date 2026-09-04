"use client";

// The explorer (PLAN_4 §1): an IDE, not one long Swagger scroll. A tree of
// operations/models on the left, one subject on the right, and — the part Swagger
// and Postman cannot do — live traffic for whatever is selected.

import { useMemo, useState } from "react";
import Link from "next/link";
import { useParams } from "next/navigation";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { ScrollArea } from "@/components/ui/scroll-area";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { QueryState } from "@/components/api/QueryState";
import { toast } from "@/components/api/toast";
import { AddToCollectionDialog } from "@/components/api-catalog/AddToCollectionDialog";
import { EndpointDetail } from "@/components/api-catalog/EndpointDetail";
import { ImportSpecDialog } from "@/components/api-catalog/ImportSpecDialog";
import { MetricsInline } from "@/components/api-catalog/MetricsOverlay";
import { SchemaDetail, schemasReferencing } from "@/components/api-catalog/SchemaTable";
import { isApiError } from "@/lib/api";
import {
  useCatalogApi,
  useCatalogApiMetrics,
  useCatalogEndpoints,
  useCatalogEvents,
  useCatalogSchemas,
  useDeleteSpecVersion,
  usePromoteSpecVersion,
  useResyncSpec,
  useSpecVersions,
} from "@/hooks/api/useApiCatalog";
import { cn } from "@/lib/utils";
import {
  DASH,
  groupByTag,
  matchesFilter,
  methodClass,
  type RangeOption,
} from "@/lib/api-catalog";
import { endpointsToItems } from "@/lib/api-catalog-request";
import type { CatalogEndpoint, CatalogSchema, EndpointMetrics } from "@/lib/api/endpoints/api-catalog";
import {
  AlertTriangle,
  Braces,
  ChevronLeft,
  FileJson,
  FolderPlus,
  Radio,
  RefreshCw,
  Route,
  Trash2,
  Upload,
  Zap,
} from "lucide-react";

const CHILD_LIMIT = 200;
const CURRENT = "current";
const EMPTY: never[] = [];

type Selection =
  | { kind: "overview" }
  | { kind: "endpoint"; id: string }
  | { kind: "schema"; id: string };

const NO_METRICS: EndpointMetrics = {
  source: "none",
  requests: null,
  requestRate: null,
  errorRate: null,
  latencyMs: null,
  availability: null,
};

export default function ApiCatalogExplorerPage() {
  const params = useParams<{ ref: string }>();
  const ref = params.ref;

  const [versionId, setVersionId] = useState<string>(CURRENT);
  const [selection, setSelection] = useState<Selection>({ kind: "overview" });
  const [filter, setFilter] = useState("");
  const [range, setRange] = useState<RangeOption>("24h");
  const [importOpen, setImportOpen] = useState(false);
  const [addAllOpen, setAddAllOpen] = useState(false);

  const versionArg = versionId === CURRENT ? undefined : versionId;

  const apiQuery = useCatalogApi(ref);
  const versionsQuery = useSpecVersions(ref);
  const endpointsQuery = useCatalogEndpoints(ref, { version: versionArg, limit: CHILD_LIMIT });
  const schemasQuery = useCatalogSchemas(ref, { version: versionArg, limit: CHILD_LIMIT });
  const eventsQuery = useCatalogEvents(ref, { version: versionArg, limit: CHILD_LIMIT });
  const metricsQuery = useCatalogApiMetrics(ref, { version: versionArg, range });

  const resync = useResyncSpec();
  const promote = usePromoteSpecVersion();
  const deleteVersion = useDeleteSpecVersion();

  const api = apiQuery.data;
  // shared EMPTY so the `??` fallback keeps a stable identity — a fresh []
  // every render would invalidate every useMemo below
  const versions = versionsQuery.data?.items ?? EMPTY;
  const endpoints = endpointsQuery.data?.items ?? EMPTY;
  const schemas = schemasQuery.data?.items ?? EMPTY;
  const events = eventsQuery.data?.items ?? EMPTY;
  const overlay = metricsQuery.data;

  const activeVersion = useMemo(
    () => versions.find((v) => (versionId === CURRENT ? v.isCurrent : v.id === versionId)) ?? null,
    [versions, versionId],
  );

  const metricsByEndpoint = useMemo(() => {
    const map = new Map<string, EndpointMetrics>();
    for (const row of overlay?.endpoints ?? []) map.set(row.endpointId, row.metrics);
    return map;
  }, [overlay]);

  // The revision's first server is what a whole-catalog import writes its URLs
  // against; the dialog offers to swap it for {{base_url}}, which is what makes
  // one imported collection usable against every environment.
  const baseServer = activeVersion?.servers[0] ?? "";
  const collectionItems = useMemo(
    () => (baseServer ? endpointsToItems(endpoints, { baseUrl: baseServer, schemas, securitySchemes: activeVersion?.securitySchemes ?? {} }) : []),
    [endpoints, schemas, baseServer, activeVersion],
  );

  const filtered = useMemo(
    () => endpoints.filter((e) => matchesFilter(e, filter)),
    [endpoints, filter],
  );
  const groups = useMemo(() => groupByTag(filtered), [filtered]);
  const filteredSchemas = useMemo(
    () => schemas.filter((s) => !filter || s.name.toLowerCase().includes(filter.toLowerCase())),
    [schemas, filter],
  );

  const selectedEndpoint =
    selection.kind === "endpoint" ? endpoints.find((e) => e.id === selection.id) : undefined;
  const selectedSchema =
    selection.kind === "schema" ? schemas.find((s) => s.id === selection.id) : undefined;

  const truncated =
    endpointsQuery.data?.nextCursor != null || schemasQuery.data?.nextCursor != null;

  const navigateSchema = (schema: CatalogSchema) => setSelection({ kind: "schema", id: schema.id });

  const handleResync = async () => {
    if (!api) return;
    try {
      const result = await resync.mutateAsync({ id: api.id, version: versionArg });
      toast.success(
        result.unchanged
          ? "Already up to date — the source has not changed."
          : `Re-synced: ${result.counts.endpoints} endpoints.`,
      );
    } catch (err) {
      toast.error(isApiError(err) ? err.message : "Could not re-sync this revision.");
    }
  };

  const handlePromote = async () => {
    if (!activeVersion) return;
    try {
      await promote.mutateAsync(activeVersion.id);
      setVersionId(CURRENT);
      toast.success("Revision promoted to current.");
    } catch (err) {
      toast.error(isApiError(err) ? err.message : "Could not promote this revision.");
    }
  };

  const handleDeleteVersion = async () => {
    if (!activeVersion) return;
    if (!window.confirm(`Delete revision ${activeVersion.version} (${activeVersion.sha256.slice(0, 7)})?`)) {
      return;
    }
    try {
      await deleteVersion.mutateAsync(activeVersion.id);
      setVersionId(CURRENT);
      setSelection({ kind: "overview" });
      toast.success("Revision deleted.");
    } catch (err) {
      toast.error(isApiError(err) ? err.message : "Could not delete this revision.");
    }
  };

  return (
    <div className="p-6 space-y-6">
      <QueryState
        isLoading={apiQuery.isLoading}
        isError={apiQuery.isError}
        error={apiQuery.error}
        onRetry={() => apiQuery.refetch()}
      >
        {api && (
          <>
            {/* ---- header ---- */}
            <div className="space-y-4">
              <Link
                href="/api-catalog"
                className="inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground"
              >
                <ChevronLeft className="h-4 w-4" />
                API Catalog
              </Link>

              <div className="flex flex-wrap items-start justify-between gap-4">
                <div className="space-y-1.5">
                  <div className="flex flex-wrap items-center gap-2">
                    <h1 className="text-2xl font-bold tracking-tight">{api.name}</h1>
                    {activeVersion && (
                      <Badge variant="outline" className="border-border/60 text-muted-foreground">
                        v{activeVersion.version}
                      </Badge>
                    )}
                    {api.observeServiceId ? (
                      <Badge variant="outline" className="border-emerald-500 text-emerald-500">
                        <Radio className="mr-1 h-3 w-3" />
                        {overlay?.serviceName ?? "metrics linked"}
                      </Badge>
                    ) : null}
                  </div>
                  {api.description && (
                    <p className="max-w-2xl text-sm text-muted-foreground">{api.description}</p>
                  )}
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  {versions.length > 0 && (
                    <Select value={versionId} onValueChange={(v) => setVersionId(v ?? CURRENT)}>
                      <SelectTrigger className="h-8 w-64 text-xs">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value={CURRENT}>Current revision</SelectItem>
                        {versions.map((v) => (
                          <SelectItem key={v.id} value={v.id}>
                            v{v.version} · {v.sha256.slice(0, 7)}
                            {v.isCurrent ? " (current)" : ""}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  )}
                  {activeVersion && !activeVersion.isCurrent && (
                    <Button variant="outline" size="sm" onClick={handlePromote} disabled={promote.isPending}>
                      Promote
                    </Button>
                  )}
                  {activeVersion && activeVersion.sourceKind !== "upload" && (
                    <Button variant="outline" size="sm" onClick={handleResync} disabled={resync.isPending}>
                      <RefreshCw className={cn("mr-1.5 h-3.5 w-3.5", resync.isPending && "animate-spin")} />
                      Re-sync
                    </Button>
                  )}
                  {endpoints.length > 0 && (
                    <Button
                      variant="outline"
                      size="sm"
                      onClick={() => setAddAllOpen(true)}
                      disabled={!baseServer}
                      title={
                        baseServer
                          ? "Save every operation in this revision as a collection of requests"
                          : "This revision declares no server, so there is nothing to send requests against"
                      }
                    >
                      <FolderPlus className="mr-1.5 h-3.5 w-3.5" />
                      Add to collection
                    </Button>
                  )}
                  <Button variant="outline" size="sm" onClick={() => setImportOpen(true)}>
                    <Upload className="mr-1.5 h-3.5 w-3.5" />
                    New revision
                  </Button>
                  {activeVersion && (
                    <Button
                      variant="ghost"
                      size="icon"
                      aria-label="Delete revision"
                      onClick={handleDeleteVersion}
                    >
                      <Trash2 className="h-4 w-4 text-muted-foreground" />
                    </Button>
                  )}
                </div>
              </div>

              {activeVersion && activeVersion.warnings.length > 0 && (
                <div className="flex items-start gap-2 rounded-md border border-amber-500/40 bg-amber-500/5 px-3 py-2.5">
                  <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-500" />
                  <div className="space-y-0.5">
                    <p className="text-xs font-medium text-amber-500">
                      {activeVersion.warnings.length} parser warning
                      {activeVersion.warnings.length === 1 ? "" : "s"}
                    </p>
                    <ul className="space-y-0.5 text-xs text-muted-foreground">
                      {activeVersion.warnings.slice(0, 5).map((w) => (
                        <li key={w}>{w}</li>
                      ))}
                    </ul>
                  </div>
                </div>
              )}
            </div>

            {!api.currentVersionId ? (
              <div className="flex flex-col items-center gap-3 rounded-md border border-dashed border-border/60 py-16 text-center">
                <div className="flex h-11 w-11 items-center justify-center rounded-full bg-muted">
                  <FileJson className="h-5 w-5 text-muted-foreground" />
                </div>
                <div className="space-y-1">
                  <p className="text-sm font-medium text-foreground">No specification yet</p>
                  <p className="max-w-sm text-sm text-muted-foreground">
                    Import an OpenAPI 3 or Swagger 2 document to populate this catalog entry.
                  </p>
                </div>
                <Button size="sm" onClick={() => setImportOpen(true)}>
                  <Upload className="mr-1.5 h-3.5 w-3.5" />
                  Import spec
                </Button>
              </div>
            ) : (
              /* ---- explorer ---- */
              <div className="grid gap-6 lg:grid-cols-[18rem_minmax(0,1fr)]">
                {/* tree */}
                <div className="space-y-3">
                  <Input
                    value={filter}
                    onChange={(e) => setFilter(e.target.value)}
                    placeholder="Filter operations and models"
                    className="h-8 text-xs"
                  />
                  <ScrollArea className="h-[calc(100vh-18rem)] rounded-md border border-border/60">
                    <div className="space-y-4 p-2">
                      <button
                        type="button"
                        onClick={() => setSelection({ kind: "overview" })}
                        className={cn(
                          "flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left text-xs transition-colors hover:bg-muted",
                          selection.kind === "overview" && "bg-muted text-foreground",
                        )}
                      >
                        <Zap className="h-3.5 w-3.5 text-muted-foreground" />
                        Overview
                      </button>

                      <TreeSection
                        icon={Route}
                        title="Endpoints"
                        count={filtered.length}
                        empty="No matching operations"
                      >
                        {groups.map((group) => (
                          <div key={group.tag} className="space-y-0.5">
                            <p className="px-2 pt-1.5 text-[10px] uppercase tracking-wide text-muted-foreground">
                              {group.tag}
                            </p>
                            {group.endpoints.map((endpoint) => (
                              <EndpointRow
                                key={endpoint.id}
                                endpoint={endpoint}
                                active={selection.kind === "endpoint" && selection.id === endpoint.id}
                                measured={metricsByEndpoint.get(endpoint.id)?.source !== "none"}
                                onSelect={() => setSelection({ kind: "endpoint", id: endpoint.id })}
                              />
                            ))}
                          </div>
                        ))}
                      </TreeSection>

                      <TreeSection
                        icon={Braces}
                        title="Schemas"
                        count={filteredSchemas.length}
                        empty="No models"
                      >
                        {filteredSchemas.map((schema) => (
                          <button
                            key={schema.id}
                            type="button"
                            onClick={() => setSelection({ kind: "schema", id: schema.id })}
                            className={cn(
                              "block w-full truncate rounded-md px-2 py-1 text-left font-mono text-xs text-muted-foreground transition-colors hover:bg-muted hover:text-foreground",
                              selection.kind === "schema" &&
                                selection.id === schema.id &&
                                "bg-muted text-foreground",
                            )}
                          >
                            {schema.name}
                          </button>
                        ))}
                      </TreeSection>

                      {events.length > 0 && (
                        <TreeSection icon={Radio} title="Events" count={events.length} empty="">
                          {events.map((event) => (
                            <div
                              key={event.id}
                              className="truncate px-2 py-1 font-mono text-xs text-muted-foreground"
                            >
                              {event.channel}
                            </div>
                          ))}
                        </TreeSection>
                      )}
                    </div>
                  </ScrollArea>
                  {truncated && (
                    <p className="text-[11px] text-muted-foreground">
                      Showing the first {CHILD_LIMIT} of each — this revision is larger than one page.
                    </p>
                  )}
                </div>

                {/* detail */}
                <div className="min-w-0">
                  {selection.kind === "overview" && (
                    <OverviewPanel
                      endpoints={endpoints}
                      metricsByEndpoint={metricsByEndpoint}
                      overlay={overlay}
                      isLoading={metricsQuery.isLoading}
                      range={range}
                      onRangeChange={setRange}
                      onSelect={(id) => setSelection({ kind: "endpoint", id })}
                      schemaCount={schemas.length}
                    />
                  )}

                  {selection.kind === "endpoint" &&
                    (selectedEndpoint ? (
                      <EndpointDetail
                        endpoint={selectedEndpoint}
                        schemas={schemas}
                        servers={activeVersion?.servers ?? []}
                        securitySchemes={activeVersion?.securitySchemes ?? {}}
                        apiName={api.name}
                        onNavigateSchema={navigateSchema}
                        range={range}
                        onRangeChange={setRange}
                      />
                    ) : (
                      <p className="text-sm text-muted-foreground">
                        That operation is not part of this revision.
                      </p>
                    ))}

                  {selection.kind === "schema" &&
                    (selectedSchema ? (
                      <SchemaDetail
                        schema={selectedSchema}
                        schemas={schemas}
                        onNavigate={navigateSchema}
                        usedBy={schemasReferencing(selectedSchema.ref, schemas)}
                      />
                    ) : (
                      <p className="text-sm text-muted-foreground">
                        That model is not part of this revision.
                      </p>
                    ))}
                </div>
              </div>
            )}

            <ImportSpecDialog open={importOpen} onOpenChange={setImportOpen} apiId={api.id} />

            <AddToCollectionDialog
              open={addAllOpen}
              onOpenChange={setAddAllOpen}
              items={collectionItems}
              subject={`${endpoints.length} operation${endpoints.length === 1 ? "" : "s"} from ${api.name}`}
              server={baseServer}
              suggestedName={api.name}
            />
          </>
        )}
      </QueryState>
    </div>
  );
}

// ---- tree pieces -------------------------------------------------------------

function TreeSection({
  icon: Icon,
  title,
  count,
  empty,
  children,
}: {
  icon: typeof Route;
  title: string;
  count: number;
  empty: string;
  children: React.ReactNode;
}) {
  return (
    <div className="space-y-1">
      <div className="flex items-center gap-2 px-2">
        <Icon className="h-3.5 w-3.5 text-muted-foreground" />
        <span className="text-xs font-medium text-foreground">{title}</span>
        <span className="ml-auto text-[10px] text-muted-foreground">{count}</span>
      </div>
      {count === 0 && empty ? (
        <p className="px-2 py-1 text-xs text-muted-foreground">{empty}</p>
      ) : (
        children
      )}
    </div>
  );
}

function EndpointRow({
  endpoint,
  active,
  measured,
  onSelect,
}: {
  endpoint: CatalogEndpoint;
  active: boolean;
  measured: boolean;
  onSelect: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onSelect}
      className={cn(
        "flex w-full items-center gap-2 rounded-md px-2 py-1 text-left transition-colors hover:bg-muted",
        active && "bg-muted",
      )}
    >
      <span
        className={cn(
          "shrink-0 font-mono text-[10px] font-semibold",
          methodClass(endpoint.method).split(" ")[1],
        )}
      >
        {endpoint.method}
      </span>
      <span
        className={cn(
          "truncate font-mono text-xs",
          endpoint.deprecated ? "text-muted-foreground line-through" : "text-muted-foreground",
          active && "text-foreground",
        )}
      >
        {endpoint.path}
      </span>
      {/* a filled dot means this operation is carrying real traffic right now */}
      {measured && <span className="ml-auto h-1.5 w-1.5 shrink-0 rounded-full bg-emerald-500" />}
    </button>
  );
}

// ---- overview ----------------------------------------------------------------

function OverviewPanel({
  endpoints,
  metricsByEndpoint,
  overlay,
  isLoading,
  range,
  onRangeChange,
  onSelect,
  schemaCount,
}: {
  endpoints: CatalogEndpoint[];
  metricsByEndpoint: Map<string, EndpointMetrics>;
  overlay: ReturnType<typeof useCatalogApiMetrics>["data"];
  isLoading: boolean;
  range: RangeOption;
  onRangeChange: (range: RangeOption) => void;
  onSelect: (id: string) => void;
  schemaCount: number;
}) {
  const coverage = overlay?.coverage;
  const undocumented = overlay?.undocumented ?? [];

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="text-lg font-semibold tracking-tight">Overview</h2>
        <Select value={range} onValueChange={(v) => onRangeChange((v as RangeOption) ?? "24h")}>
          <SelectTrigger className="h-8 w-28 text-xs">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {(["15m", "1h", "6h", "24h", "7d"] as const).map((r) => (
              <SelectItem key={r} value={r}>
                Last {r}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>

      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <StatBox label="Operations" value={String(endpoints.length)} />
        <StatBox label="Models" value={String(schemaCount)} />
        <StatBox
          label="Measured"
          value={coverage ? String(coverage.deployed + coverage.service) : DASH}
          hint={coverage ? `of ${coverage.total} documented` : undefined}
        />
        <StatBox
          label="Undocumented routes"
          value={String(undocumented.length)}
          hint="carrying traffic"
          tone={undocumented.length > 0 ? "warn" : undefined}
        />
      </div>

      {undocumented.length > 0 && (
        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-sm font-medium">Undocumented routes</CardTitle>
          </CardHeader>
          <CardContent className="space-y-1">
            <p className="pb-1 text-xs text-muted-foreground">
              These paths are serving traffic but no operation in this revision matches them.
            </p>
            {undocumented.slice(0, 10).map((u) => (
              <div key={u.path} className="flex items-center justify-between gap-3 text-xs">
                <code className="truncate font-mono text-muted-foreground">{u.path}</code>
                <span className="shrink-0 tabular-nums text-muted-foreground">
                  {u.samples.toLocaleString()} samples
                </span>
              </div>
            ))}
          </CardContent>
        </Card>
      )}

      <div className="rounded-md border border-border/60">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead className="w-[12%]">Method</TableHead>
              <TableHead>Path</TableHead>
              <TableHead className="w-[35%] text-right">
                {isLoading ? "Loading metrics…" : "Live"}
              </TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {endpoints.map((endpoint) => (
              <TableRow
                key={endpoint.id}
                className="cursor-pointer"
                onClick={() => onSelect(endpoint.id)}
              >
                <TableCell>
                  <Badge variant="outline" className={cn("font-mono", methodClass(endpoint.method))}>
                    {endpoint.method}
                  </Badge>
                </TableCell>
                <TableCell className="min-w-0">
                  <p className="truncate font-mono text-xs text-foreground">{endpoint.path}</p>
                  {endpoint.summary && (
                    <p className="truncate text-xs text-muted-foreground">{endpoint.summary}</p>
                  )}
                </TableCell>
                <TableCell className="text-right">
                  <div className="flex justify-end">
                    <MetricsInline metrics={metricsByEndpoint.get(endpoint.id) ?? NO_METRICS} />
                  </div>
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </div>
    </div>
  );
}

function StatBox({
  label,
  value,
  hint,
  tone,
}: {
  label: string;
  value: string;
  hint?: string;
  tone?: "warn";
}) {
  return (
    <div className="rounded-md border border-border/60 bg-muted/30 px-3 py-2.5">
      <p className="text-[11px] uppercase tracking-wide text-muted-foreground">{label}</p>
      <p
        className={cn(
          "mt-1 text-xl font-semibold tabular-nums text-foreground",
          tone === "warn" && "text-amber-500",
        )}
      >
        {value}
      </p>
      {hint && <p className="text-[11px] text-muted-foreground">{hint}</p>}
    </div>
  );
}
