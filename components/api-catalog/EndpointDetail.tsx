"use client";

// One documented operation, IDE-style (PLAN_4 §1). Everything on this screen is
// read from the normalized model — the raw specification is never re-parsed here.

import { useMemo, useState } from "react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { JsonViewer } from "@/components/ui/json-viewer";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { toast } from "@/components/api/toast";
import { SchemaTable } from "@/components/api-catalog/SchemaTable";
import { MetricsOverlay } from "@/components/api-catalog/MetricsOverlay";
import { useCatalogEndpointMetrics } from "@/hooks/api/useApiCatalog";
import { cn } from "@/lib/utils";
import {
  buildRequest,
  curlSnippet,
  fetchSnippet,
  formatExample,
  methodClass,
  paramPlaceholder,
  paramsIn,
  statusClass,
  typeLabel,
  type RangeOption,
} from "@/lib/api-catalog";
import type { CatalogEndpoint, CatalogSchema } from "@/lib/api/endpoints/api-catalog";
import { Activity, Check, Copy, Info } from "lucide-react";

type Tab = "overview" | "request" | "responses" | "try" | "metrics";

interface Props {
  endpoint: CatalogEndpoint;
  schemas: CatalogSchema[];
  /** Servers from the revision, used when the operation declares none of its own. */
  servers: string[];
  onNavigateSchema: (schema: CatalogSchema) => void;
  range: RangeOption;
  onRangeChange: (range: RangeOption) => void;
}

function CopyButton({ text, label = "Copy" }: { text: string; label?: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <Button
      variant="outline"
      size="sm"
      className="h-7 text-xs"
      onClick={async () => {
        try {
          await navigator.clipboard.writeText(text);
          setCopied(true);
          setTimeout(() => setCopied(false), 1500);
        } catch {
          toast.error("Clipboard is unavailable in this context.");
        }
      }}
    >
      {copied ? <Check className="mr-1 h-3 w-3" /> : <Copy className="mr-1 h-3 w-3" />}
      {copied ? "Copied" : label}
    </Button>
  );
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
      <h3 className="text-sm font-medium capitalize">{location} parameters</h3>
      <div className="rounded-md border border-border/60">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead className="w-[28%]">Name</TableHead>
              <TableHead className="w-[22%]">Type</TableHead>
              <TableHead>Description</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {params.map((p) => {
              const target = schemas.find(
                (s) => s.ref === (p.schema as { $ref?: string } | undefined)?.$ref,
              );
              return (
                <TableRow key={`${p.in}-${p.name}`}>
                  <TableCell className="align-top font-mono text-xs">
                    {p.name}
                    {p.required && <span className="ml-1 text-destructive">*</span>}
                    {p.deprecated && (
                      <Badge variant="outline" className="ml-2 border-amber-500 text-amber-500">
                        deprecated
                      </Badge>
                    )}
                  </TableCell>
                  <TableCell className="align-top">
                    {target ? (
                      <button
                        type="button"
                        onClick={() => onNavigateSchema(target)}
                        className="font-mono text-xs text-primary hover:underline"
                      >
                        {typeLabel(p.schema)}
                      </button>
                    ) : (
                      <span className="font-mono text-xs text-muted-foreground">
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
  onNavigateSchema,
  range,
  onRangeChange,
}: Props) {
  const [tab, setTab] = useState<Tab>("overview");
  const [values, setValues] = useState<Record<string, string>>({});

  // a spec can declare the same server URL more than once (per-operation overrides
  // that repeat the root list, or a literal duplicate entry) — the URL is the React
  // key for both the server list and the Select, so collapse duplicates first
  const serverOptions = useMemo(() => {
    const declared = endpoint.servers.length > 0 ? endpoint.servers : servers;
    return Array.from(new Set(declared));
  }, [endpoint.servers, servers]);
  const [server, setServer] = useState(serverOptions[0] ?? "");

  const metricsQuery = useCatalogEndpointMetrics(tab === "metrics" ? endpoint.id : "", { range });

  const draft = useMemo(
    () => buildRequest(endpoint, server || "https://api.example.com", values),
    [endpoint, server, values],
  );

  const hasParams = endpoint.parameters.length > 0;
  const hasBody = endpoint.requestBody.length > 0;

  return (
    <div className="space-y-5">
      <div className="space-y-2">
        <div className="flex flex-wrap items-center gap-2">
          <Badge variant="outline" className={cn("font-mono", methodClass(endpoint.method))}>
            {endpoint.method}
          </Badge>
          <code className="font-mono text-lg text-foreground">{endpoint.path}</code>
          {endpoint.deprecated && (
            <Badge variant="outline" className="border-amber-500 text-amber-500">
              deprecated
            </Badge>
          )}
        </div>
        {endpoint.summary && <p className="text-sm text-foreground">{endpoint.summary}</p>}
        <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
          {endpoint.operationId && <span className="font-mono">{endpoint.operationId}</span>}
          {endpoint.tags.map((t) => (
            <Badge key={t} variant="outline" className="border-border/60 text-muted-foreground">
              {t}
            </Badge>
          ))}
        </div>
      </div>

      <Tabs value={tab} onValueChange={(v) => setTab((v as Tab) ?? "overview")}>
        <TabsList variant="line" className="h-8">
          <TabsTrigger value="overview" className="px-3 text-xs">Overview</TabsTrigger>
          <TabsTrigger value="request" className="px-3 text-xs">
            Request
            {(hasParams || hasBody) && (
              <span className="ml-1.5 text-[10px] text-muted-foreground">
                {endpoint.parameters.length + endpoint.requestBody.length}
              </span>
            )}
          </TabsTrigger>
          <TabsTrigger value="responses" className="px-3 text-xs">
            Responses
            <span className="ml-1.5 text-[10px] text-muted-foreground">
              {endpoint.responses.length}
            </span>
          </TabsTrigger>
          <TabsTrigger value="try" className="px-3 text-xs">Try it</TabsTrigger>
          <TabsTrigger value="metrics" className="px-3 text-xs">
            <Activity className="mr-1 h-3 w-3" />
            Metrics
          </TabsTrigger>
        </TabsList>

        {/* ---- overview ---- */}
        <TabsContent value="overview" className="space-y-4 pt-4">
          {endpoint.description ? (
            <p className="whitespace-pre-wrap text-sm text-muted-foreground">{endpoint.description}</p>
          ) : (
            <p className="text-sm text-muted-foreground">
              This operation has no description in the specification.
            </p>
          )}

          <div className="grid gap-3 sm:grid-cols-2">
            <Card>
              <CardHeader className="pb-2">
                <CardTitle className="text-sm font-medium">Servers</CardTitle>
              </CardHeader>
              <CardContent className="space-y-1">
                {serverOptions.length > 0 ? (
                  serverOptions.map((s) => (
                    <p key={s} className="font-mono text-xs text-muted-foreground">{s}</p>
                  ))
                ) : (
                  <p className="text-xs text-muted-foreground">None declared.</p>
                )}
              </CardContent>
            </Card>
            <Card>
              <CardHeader className="pb-2">
                <CardTitle className="text-sm font-medium">Security</CardTitle>
              </CardHeader>
              <CardContent>
                {endpoint.security.length > 0 ? (
                  <JsonViewer data={endpoint.security} />
                ) : (
                  <p className="text-xs text-muted-foreground">
                    No security requirement — this operation is documented as public.
                  </p>
                )}
              </CardContent>
            </Card>
          </div>
        </TabsContent>

        {/* ---- request ---- */}
        <TabsContent value="request" className="space-y-5 pt-4">
          {!hasParams && !hasBody && (
            <p className="text-sm text-muted-foreground">This operation takes no input.</p>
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
                <h3 className="text-sm font-medium">Request body</h3>
                <Badge variant="outline" className="border-border/60 font-mono text-muted-foreground">
                  {body.contentType}
                </Badge>
                {body.required && (
                  <Badge variant="outline" className="border-destructive text-destructive">
                    required
                  </Badge>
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
            <p className="text-sm text-muted-foreground">
              This operation declares no responses — a governance warning worth fixing at the source.
            </p>
          )}
          {endpoint.responses.map((res, i) => (
            <div key={`${res.status}-${res.contentType ?? ""}-${i}`} className="space-y-2">
              <div className="flex flex-wrap items-center gap-2">
                <Badge variant="outline" className={cn("font-mono", statusClass(res.status))}>
                  {res.status}
                </Badge>
                {res.contentType && (
                  <span className="font-mono text-xs text-muted-foreground">{res.contentType}</span>
                )}
                {res.description && <span className="text-sm text-foreground">{res.description}</span>}
              </div>
              {res.schema != null && (
                <SchemaTable schema={res.schema} schemas={schemas} onNavigate={onNavigateSchema} />
              )}
              {res.example != null && <JsonViewer data={res.example} />}
            </div>
          ))}
        </TabsContent>

        {/* ---- try it ---- */}
        <TabsContent value="try" className="space-y-4 pt-4">
          <div className="flex items-start gap-2 rounded-md border border-border/60 bg-muted/30 px-3 py-2.5">
            <Info className="mt-0.5 h-4 w-4 shrink-0 text-muted-foreground" />
            <p className="text-xs text-muted-foreground">
              This builds the exact request from the specification. Sending it from the browser is not
              wired yet — it needs a server-side ad-hoc send route so calls stay behind the SSRF guard.
              Copy the request below, or rebuild it in the API Builder.
            </p>
          </div>

          {serverOptions.length > 1 && (
            <div className="space-y-1.5">
              <Label className="text-xs">Server</Label>
              <Select value={server} onValueChange={(v) => setServer(v ?? serverOptions[0] ?? "")}>
                <SelectTrigger className="w-full">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {serverOptions.map((s) => (
                    <SelectItem key={s} value={s}>{s}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          )}

          {(["path", "query", "header"] as const).map((location) => {
            const params = paramsIn(endpoint, location);
            if (params.length === 0) return null;
            return (
              <div key={location} className="space-y-2">
                <h3 className="text-sm font-medium capitalize">{location}</h3>
                <div className="grid gap-2 sm:grid-cols-2">
                  {params.map((p) => (
                    <div key={p.name} className="space-y-1.5">
                      <Label className="text-xs font-mono">
                        {p.name}
                        {p.required && <span className="ml-1 text-destructive">*</span>}
                      </Label>
                      <Input
                        value={values[`${location}:${p.name}`] ?? ""}
                        onChange={(e) =>
                          setValues((prev) => ({ ...prev, [`${location}:${p.name}`]: e.target.value }))
                        }
                        placeholder={paramPlaceholder(p)}
                        className="font-mono text-xs"
                      />
                    </div>
                  ))}
                </div>
              </div>
            );
          })}

          <Card>
            <CardHeader className="flex-row items-center justify-between gap-3 space-y-0 pb-2">
              <CardTitle className="text-sm font-medium">Request</CardTitle>
              <div className="flex gap-2">
                <CopyButton text={curlSnippet(draft)} label="curl" />
                <CopyButton text={fetchSnippet(draft)} label="fetch" />
              </div>
            </CardHeader>
            <CardContent className="space-y-2">
              <p className="break-all font-mono text-xs">
                <span className={cn("font-semibold", methodClass(draft.method).split(" ")[1])}>
                  {draft.method}
                </span>{" "}
                {draft.url}
              </p>
              <pre className="overflow-x-auto rounded-md border border-border/60 bg-muted/30 p-3 font-mono text-xs text-muted-foreground">
                {curlSnippet(draft)}
              </pre>
              {draft.body && (
                <pre className="overflow-x-auto rounded-md border border-border/60 bg-muted/30 p-3 font-mono text-xs text-muted-foreground">
                  {formatExample(draft.body)}
                </pre>
              )}
            </CardContent>
          </Card>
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
            <p className="py-10 text-center text-sm text-muted-foreground">
              {metricsQuery.isError ? "Could not load metrics." : "Loading metrics…"}
            </p>
          )}
        </TabsContent>
      </Tabs>
    </div>
  );
}
