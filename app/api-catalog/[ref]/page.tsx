"use client";

// The explorer (PLAN_4 §1): an IDE, not one long Swagger scroll. A tree of
// operations/models on the left, one subject on the right, and — the part Swagger
// and Postman cannot do — live traffic for whatever is selected.

import { useMemo, useState } from "react";
import Link from "next/link";
import { useParams } from "next/navigation";
import { Button } from "@/components/ui/button";
import { EmptyState, Frame, KpiRow, KpiTile, Panel, Pill, StatusDot, StatusPill, confirmAction } from "@/components/ops";
import { MethodChip, MethodLabel } from "@/components/api/method";
import { useWorkspaceSlug } from "@/lib/auth-store";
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
  const wsSlug = useWorkspaceSlug();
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
    if (
      !(await confirmAction({
        title: `Delete revision ${activeVersion.version} (${activeVersion.sha256.slice(0, 7)})?`,
        description: "This stored revision of the specification is removed.",
        confirmLabel: "Delete revision",
        tone: "danger",
      }))
    ) {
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
    <div className="@container w-full space-y-5 p-3 sm:p-4">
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
                className="inline-flex items-center gap-1 text-xs text-fg-subtle transition-colors hover:text-foreground"
              >
                <ChevronLeft className="size-3.5" />
                API Catalog
              </Link>

              <div className="flex flex-wrap items-end justify-between gap-4">
                <div className="min-w-0">
                  <div className="mt-1.5 flex flex-wrap items-center gap-2">
                    <h1 className="text-2xl font-semibold tracking-tight">{api.name}</h1>
                    {activeVersion && (
                      <Pill className="tabular-nums">
                        v{activeVersion.version}
                      </Pill>
                    )}
                    {api.observeServiceId ? (
                      <StatusPill status="ok" className="gap-1">
                        <Radio className="size-3" />
                        {overlay?.serviceName ?? "metrics linked"}
                      </StatusPill>
                    ) : null}
                  </div>
                  {api.description && (
                    <p className="mt-1 max-w-2xl text-[13px] text-muted-foreground">{api.description}</p>
                  )}
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  {versions.length > 0 && (
                    <Select value={versionId} onValueChange={(v) => setVersionId(v ?? CURRENT)}>
                      <SelectTrigger className="h-8 w-full text-xs sm:w-64">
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
                      <RefreshCw className={cn("size-3.5", resync.isPending && "animate-spin")} />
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
                      <FolderPlus className="size-3.5" />
                      Add to collection
                    </Button>
                  )}
                  <Button variant="outline" size="sm" onClick={() => setImportOpen(true)}>
                    <Upload className="size-3.5" />
                    New revision
                  </Button>
                  {activeVersion && (
                    <Button
                      variant="ghost"
                      size="icon"
                      aria-label="Delete revision"
                      onClick={handleDeleteVersion}
                    >
                      <Trash2 className="size-4 text-fg-subtle" />
                    </Button>
                  )}
                </div>
              </div>

              {activeVersion && activeVersion.warnings.length > 0 && (
                <div className="flex items-start gap-2 rounded-md bg-warn/12 px-3 py-2.5">
                  <AlertTriangle className="mt-0.5 size-3.5 shrink-0 text-warn" />
                  <div className="space-y-0.5">
                    <p className="text-xs font-medium text-warn">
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
              <Frame crumbs={[wsSlug, "api catalog", api.slug]}>
                <EmptyState
                  icon={<FileJson />}
                  title="No specification yet"
                  description="Import an OpenAPI 3 or Swagger 2 document to populate this catalog entry."
                  action={
                    <Button size="sm" className="cta" onClick={() => setImportOpen(true)}>
                      <Upload className="size-3.5" />
                      Import spec
                    </Button>
                  }
                />
              </Frame>
            ) : (
              /* ---- explorer ---- */
              <Frame
                crumbs={[
                  wsSlug,
                  "api catalog",
                  api.slug,
                  selection.kind === "overview"
                    ? "overview"
                    : selection.kind === "endpoint"
                      ? selectedEndpoint
                        ? `${selectedEndpoint.method} ${selectedEndpoint.path}`
                        : "endpoint"
                      : selectedSchema?.name ?? "schema",
                ]}
              >
              <div className="grid gap-4 lg:grid-cols-[18rem_minmax(0,1fr)]">
                {/* tree */}
                <div className="space-y-3">
                  <Input
                    value={filter}
                    onChange={(e) => setFilter(e.target.value)}
                    placeholder="Filter operations and models"
                    className="h-8 text-xs"
                  />
                  <ScrollArea className="h-72 lg:h-[calc(100vh-18rem)] rounded-lg border border-border bg-elev-2">
                    <div className="space-y-4 p-2">
                      <button
                        type="button"
                        onClick={() => setSelection({ kind: "overview" })}
                        className={cn(
                          "flex h-8 w-full items-center gap-2 rounded-md px-2 text-left text-xs text-muted-foreground transition-colors duration-200 hover:bg-elev-3",
                          selection.kind === "overview" && "bg-elev-3 text-foreground",
                        )}
                      >
                        <Zap className="size-3.5 text-fg-subtle" />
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
                            <p className="px-2 pt-1.5 text-[11px] text-fg-subtle">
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
                              "block h-8 w-full truncate rounded-md px-2 text-left text-xs text-muted-foreground transition-colors duration-200 hover:bg-elev-3 hover:text-foreground",
                              selection.kind === "schema" &&
                                selection.id === schema.id &&
                                "bg-elev-3 text-foreground",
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
                              className="truncate px-2 py-1 text-xs text-muted-foreground"
                            >
                              {event.channel}
                            </div>
                          ))}
                        </TreeSection>
                      )}
                    </div>
                  </ScrollArea>
                  {truncated && (
                    <p className="text-[11px] tabular-nums text-fg-subtle">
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
                      <EmptyState icon={<Route />} title="That operation is not part of this revision." />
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
                      <EmptyState icon={<Braces />} title="That model is not part of this revision." />
                    ))}
                </div>
              </div>
              </Frame>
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
        <Icon className="size-3.5 text-fg-subtle" />
        <span className="text-xs font-medium text-foreground">{title}</span>
        <span className="ml-auto text-[11px] tabular-nums text-fg-subtle">{count}</span>
      </div>
      {count === 0 && empty ? (
        <p className="px-2 py-1 text-xs text-fg-subtle">{empty}</p>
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
        "flex h-8 w-full items-center gap-2 rounded-md px-2 text-left transition-colors duration-200 hover:bg-elev-3",
        active && "bg-elev-3",
      )}
    >
      <MethodLabel method={endpoint.method} className="w-11" />
      <span
        className={cn(
          "truncate text-xs",
          endpoint.deprecated ? "text-muted-foreground line-through" : "text-muted-foreground",
          active && "text-foreground",
        )}
      >
        {endpoint.path}
      </span>
      {/* a filled dot means this operation is carrying real traffic right now */}
      {measured && <StatusDot status="ok" className="ml-auto" />}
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
        <h2 className="text-base font-semibold">Overview</h2>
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

      <KpiRow>
        <KpiTile label="Operations" value={endpoints.length} />
        <KpiTile label="Models" value={schemaCount} />
        <KpiTile
          label="Measured"
          status={coverage && coverage.deployed + coverage.service > 0 ? "ok" : undefined}
          value={coverage ? coverage.deployed + coverage.service : DASH}
          hint={coverage ? `of ${coverage.total} documented` : undefined}
        />
        <KpiTile
          label="Undocumented routes"
          status={undocumented.length > 0 ? "warn" : undefined}
          value={undocumented.length}
          hint="carrying traffic"
        />
      </KpiRow>

      {undocumented.length > 0 && (
        <Panel title="Undocumented routes" meta="serving traffic · no matching operation">
            <ul className="divide-y divide-border">
            {undocumented.slice(0, 10).map((u) => (
              <li key={u.path} className="flex h-9 items-center justify-between gap-3 text-xs">
                <span className="flex min-w-0 items-center gap-2.5">
                  <StatusDot status="warn" />
                  <span className="truncate text-foreground">{u.path}</span>
                </span>
                <span className="shrink-0 text-[11px] tabular-nums text-fg-subtle">
                  {u.samples.toLocaleString()} samples
                </span>
              </li>
            ))}
            </ul>
        </Panel>
      )}

      <div className="overflow-hidden rounded-lg border border-border bg-elev-2">
        <Table className="text-xs">
          <TableHeader>
            <TableRow className="text-[11px]">
              <TableHead className="w-[12%] font-normal text-fg-subtle">method</TableHead>
              <TableHead className="font-normal text-fg-subtle">path</TableHead>
              <TableHead className="w-[35%] text-right font-normal text-fg-subtle">
                {isLoading ? "loading metrics…" : "live"}
              </TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {endpoints.map((endpoint) => (
              <TableRow
                key={endpoint.id}
                className="cursor-pointer transition-colors hover:bg-elev-3"
                onClick={() => onSelect(endpoint.id)}
              >
                <TableCell>
                  <MethodChip method={endpoint.method} className="w-16" />
                </TableCell>
                <TableCell className="min-w-0">
                  <p className="truncate text-xs text-foreground">{endpoint.path}</p>
                  {endpoint.summary && (
                    <p className="truncate text-[11px] text-fg-subtle">{endpoint.summary}</p>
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
