"use client";

// One documented operation, IDE-style (PLAN_4 §1). Everything on this screen is
// read from the normalized model — the raw specification is never re-parsed here.

import { useMemo, useState } from "react";
import { Button } from "@/components/ui/button";
import { EmptyState, Panel, Pill, StatusPill } from "@/components/ops";
import { MethodChip, httpStatusTone } from "@/components/api/method";
import { JsonViewer } from "@/components/ui/json-viewer";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { SchemaTable } from "@/components/api-catalog/SchemaTable";
import { MetricsOverlay } from "@/components/api-catalog/MetricsOverlay";
import { TryItPanel } from "@/components/api-catalog/TryItPanel";
import { useCatalogEndpointMetrics } from "@/hooks/api/useApiCatalog";
import { cn } from "@/lib/utils";
import {
  paramsIn,
  typeLabel,
  type RangeOption,
} from "@/lib/api-catalog";
import type { CatalogEndpoint, CatalogSchema } from "@/lib/api/endpoints/api-catalog";
import { Activity } from "lucide-react";

type Tab = "overview" | "request" | "responses" | "try" | "metrics";

interface Props {
  endpoint: CatalogEndpoint;
  schemas: CatalogSchema[];
  /** Servers from the revision, used when the operation declares none of its own. */
  servers: string[];
  /** The revision's security schemes — what "Try it" seeds its auth block from. */
  securitySchemes: Record<string, unknown>;
  /** Proposed name when "Try it" saves this operation into a new collection. */
  apiName: string;
  onNavigateSchema: (schema: CatalogSchema) => void;
  range: RangeOption;
  onRangeChange: (range: RangeOption) => void;
}

function ParamTable({
  endpoint,
  location,
  schemas,
  onNavigateSchema,
}: {
  endpoint: CatalogEndpoint;
  location: "path" | "query" | "header" | "cookie";
  schemas: CatalogSchema[];
  onNavigateSchema: (schema: CatalogSchema) => void;
}) {
  const params = paramsIn(endpoint, location);
  if (params.length === 0) return null;
  return (
    <div className="space-y-2">
      <h3 className="text-xs font-medium capitalize text-foreground">{location} parameters</h3>
      <div className="overflow-hidden rounded-lg border border-border bg-elev-2">
        <Table className="text-xs">
          <TableHeader>
            <TableRow className="text-[11px]">
              <TableHead className="w-[28%] font-normal text-fg-subtle">name</TableHead>
              <TableHead className="w-[22%] font-normal text-fg-subtle">type</TableHead>
              <TableHead className="font-normal text-fg-subtle">description</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {params.map((p) => {
              const target = schemas.find(
                (s) => s.ref === (p.schema as { $ref?: string } | undefined)?.$ref,
              );
              return (
                <TableRow key={`${p.in}-${p.name}`}>
                  <TableCell className="align-top text-xs text-foreground">
                    {p.name}
                    {p.required && <span className="ml-1 text-error">*</span>}
                    {p.deprecated && (
                      <StatusPill status="warn" className="ml-2 font-sans">
                        deprecated
                      </StatusPill>
                    )}
                  </TableCell>
                  <TableCell className="align-top">
                    {target ? (
                      <button
                        type="button"
                        onClick={() => onNavigateSchema(target)}
                        className="text-xs text-primary hover:underline"
                      >
                        {typeLabel(p.schema)}
                      </button>
                    ) : (
                      <span className="text-xs text-muted-foreground">
                        {typeLabel(p.schema)}
                      </span>
                    )}
                  </TableCell>
                  <TableCell className="align-top text-xs text-muted-foreground">
                    {p.description ?? ""}
                  </TableCell>
                </TableRow>
              );
            })}
          </TableBody>
        </Table>
      </div>
    </div>
  );
}

export function EndpointDetail({
  endpoint,
  schemas,
  servers,
  securitySchemes,
  apiName,
  onNavigateSchema,
  range,
  onRangeChange,
}: Props) {
  const [tab, setTab] = useState<Tab>("overview");

  // a spec can declare the same server URL more than once (per-operation overrides
  // that repeat the root list, or a literal duplicate entry) — the URL is the React
  // key for both the server list and the Select, so collapse duplicates first
  const serverOptions = useMemo(() => {
    const declared = endpoint.servers.length > 0 ? endpoint.servers : servers;
    return Array.from(new Set(declared));
  }, [endpoint.servers, servers]);

  const metricsQuery = useCatalogEndpointMetrics(tab === "metrics" ? endpoint.id : "", { range });

  const hasParams = endpoint.parameters.length > 0;
  const hasBody = endpoint.requestBody.length > 0;

  return (
    <div className="space-y-5">
      <div className="space-y-2">
        <div className="flex flex-wrap items-center gap-2">
          <MethodChip method={endpoint.method} />
          <span className="text-base text-foreground">{endpoint.path}</span>
          {endpoint.deprecated && (
            <StatusPill status="warn">
              deprecated
            </StatusPill>
          )}
        </div>
        {endpoint.summary && <p className="text-[13px] text-foreground">{endpoint.summary}</p>}
        <div className="flex flex-wrap items-center gap-2 text-[11px] text-fg-subtle">
          {endpoint.operationId && <span>{endpoint.operationId}</span>}
          {endpoint.tags.map((t) => (
            <Pill key={t} className="text-[11px]">
              {t}
            </Pill>
          ))}
        </div>
      </div>

      <Tabs value={tab} onValueChange={(v) => setTab((v as Tab) ?? "overview")}>
        <TabsList className="group-data-horizontal/tabs:h-8">
          <TabsTrigger value="overview" className="flex-none px-3 text-xs">Overview</TabsTrigger>
          <TabsTrigger value="request" className="flex-none px-3 text-xs">
            Request
            {(hasParams || hasBody) && (
              <span className="text-[11px] tabular-nums text-fg-subtle">
                {endpoint.parameters.length + endpoint.requestBody.length}
              </span>
            )}
          </TabsTrigger>
          <TabsTrigger value="responses" className="flex-none px-3 text-xs">
            Responses
            <span className="text-[11px] tabular-nums text-fg-subtle">
              {endpoint.responses.length}
            </span>
          </TabsTrigger>
          <TabsTrigger value="try" className="flex-none px-3 text-xs">Try it</TabsTrigger>
          <TabsTrigger value="metrics" className="flex-none px-3 text-xs">
            <Activity className="size-3" />
            Metrics
          </TabsTrigger>
        </TabsList>

        {/* ---- overview ---- */}
        <TabsContent value="overview" className="space-y-4 pt-4">
          {endpoint.description ? (
            <p className="whitespace-pre-wrap text-[13px] text-muted-foreground">{endpoint.description}</p>
          ) : (
            <p className="text-[13px] text-fg-subtle">
              This operation has no description in the specification.
            </p>
          )}

          <div className="grid gap-3 sm:grid-cols-2">
            <Panel title="Servers" className="[&>div:last-child]:space-y-1">
                {serverOptions.length > 0 ? (
                  serverOptions.map((s) => (
                    <p key={s} className="truncate text-xs text-muted-foreground">{s}</p>
                  ))
                ) : (
                  <p className="text-xs text-fg-subtle">None declared.</p>
                )}
            </Panel>
            <Panel title="Security">
                {endpoint.security.length > 0 ? (
                  <JsonViewer data={endpoint.security} />
                ) : (
                  <p className="text-xs text-fg-subtle">
                    No security requirement — this operation is documented as public.
                  </p>
                )}
            </Panel>
          </div>
        </TabsContent>

        {/* ---- request ---- */}
        <TabsContent value="request" className="space-y-5 pt-4">
          {!hasParams && !hasBody && (
            <p className="text-[13px] text-fg-subtle">This operation takes no input.</p>
          )}
          {(["path", "query", "header", "cookie"] as const).map((location) => (
            <ParamTable
              key={location}
              endpoint={endpoint}
              location={location}
              schemas={schemas}
              onNavigateSchema={onNavigateSchema}
            />
          ))}
          {endpoint.requestBody.map((body, i) => (
            <div key={`${body.contentType}-${i}`} className="space-y-2">
              <div className="flex items-center gap-2">
                <h3 className="text-xs font-medium text-foreground">Request body</h3>
                <Pill className="text-[11px]">
                  {body.contentType}
                </Pill>
                {body.required && (
                  <StatusPill status="error">
                    required
                  </StatusPill>
                )}
              </div>
              <SchemaTable schema={body.schema} schemas={schemas} onNavigate={onNavigateSchema} />
              {body.example != null && <JsonViewer data={body.example} />}
            </div>
          ))}
        </TabsContent>

        {/* ---- responses ---- */}
        <TabsContent value="responses" className="space-y-5 pt-4">
          {endpoint.responses.length === 0 && (
            <p className="text-[13px] text-fg-subtle">
              This operation declares no responses — a governance warning worth fixing at the source.
            </p>
          )}
          {endpoint.responses.map((res, i) => (
            <div key={`${res.status}-${res.contentType ?? ""}-${i}`} className="space-y-2">
              <div className="flex flex-wrap items-center gap-2">
                <StatusPill status={httpStatusTone(res.status)} className="w-14 justify-center tabular-nums">
                  {res.status}
                </StatusPill>
                {res.contentType && (
                  <span className="text-[11px] text-fg-subtle">{res.contentType}</span>
                )}
                {res.description && <span className="text-[13px] text-foreground">{res.description}</span>}
              </div>
              {res.schema != null && (
                <SchemaTable schema={res.schema} schemas={schemas} onNavigate={onNavigateSchema} />
              )}
              {res.example != null && <JsonViewer data={res.example} />}
            </div>
          ))}
        </TabsContent>

        {/* ---- try it ---- */}
        <TabsContent value="try" className="pt-4">
          <TryItPanel
            endpoint={endpoint}
            schemas={schemas}
            servers={serverOptions}
            securitySchemes={securitySchemes}
            apiName={apiName}
          />
        </TabsContent>

        {/* ---- metrics (P3 overlay) ---- */}
        <TabsContent value="metrics" className="pt-4">
          {metricsQuery.data ? (
            <MetricsOverlay
              detail={metricsQuery.data}
              range={range}
              onRangeChange={onRangeChange}
              isFetching={metricsQuery.isFetching}
            />
          ) : (
            <EmptyState
              icon={<Activity />}
              title={metricsQuery.isError ? "Could not load metrics." : "Loading metrics…"}
            />
          )}
        </TabsContent>
      </Tabs>
    </div>
  );
}
