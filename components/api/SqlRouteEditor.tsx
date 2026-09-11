"use client";

// The SQL API builder, as the editor for a `mode: "sql"` mock-server route.
// It owns everything a canned route does not have — data source, query,
// parameters, auth / cache / CORS policy and the gateway deployment — while the
// mock page keeps owning the route's name, method and path.

import { useEffect, useMemo, useState } from "react";
import { useMutation } from "@tanstack/react-query";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { Textarea } from "@/components/ui/textarea";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { useLayoutStore } from "@/lib/store";
import { api, isApiError } from "@/lib/api";
import { toast } from "@/components/api/toast";
import {
  useDataSources,
  useApiCollections,
  useCreateApiCollection,
  usePutCollectionItems,
  useDeployEndpoint,
  useEndpointStats,
} from "@/hooks/api";
import { requestToApiItem, upsertItem } from "@/lib/api-collections-map";
import {
  defaultEndpointConfig,
  defaultMockResponse,
  newApiRequest,
  type EndpointConfig,
  type HttpMethod,
} from "@/lib/api-collections";
import type {
  DeployEndpointInput,
  EndpointAuth,
  RuntimeEndpoint,
} from "@/lib/api/endpoints/api-builder";
import {
  SQL_PARAM_IN,
  reconcileSqlParams,
  type MockRoute,
  type SqlParam,
  type SqlParamIn,
} from "@/lib/api-mock";
import {
  Check,
  Copy,
  DatabaseZap,
  Globe,
  KeyRound,
  Loader2,
  Play,
  Rocket,
  Save,
  ShieldCheck,
  Timer,
  Trash2,
} from "lucide-react";
import { cn } from "@/lib/utils";

const TTL_PRESETS = [
  { label: "30s", seconds: 30 },
  { label: "5m", seconds: 300 },
  { label: "1h", seconds: 3600 },
  { label: "24h", seconds: 86400 },
];

const CORS_METHODS: HttpMethod[] = ["GET", "POST", "PUT", "PATCH", "DELETE"];
const GENERATED_COLLECTION_NAME = "Generated APIs";

function formatTtl(seconds: number) {
  if (seconds % 86400 === 0 && seconds >= 86400) return `${seconds / 86400}d`;
  if (seconds % 3600 === 0 && seconds >= 3600) return `${seconds / 3600}h`;
  if (seconds % 60 === 0 && seconds >= 60) return `${seconds / 60}m`;
  return `${seconds}s`;
}

/** Map the UI EndpointConfig auth block to the backend EndpointAuth union. */
function toAuthInput(auth: EndpointConfig["auth"]): EndpointAuth {
  if (auth.mode === "jwt") {
    const algorithm = auth.jwtAlgorithm ?? "HS256";
    return {
      mode: "jwt",
      algorithm,
      issuer: auth.jwtIssuer || undefined,
      audience: auth.jwtAudience || undefined,
      ...(algorithm === "HS256"
        ? { secret: auth.jwtSecret || undefined }
        : { jwksUrl: auth.jwtSecret || undefined }),
    };
  }
  if (auth.mode === "keycloak") {
    return {
      mode: "keycloak",
      url: auth.keycloakUrl ?? "",
      realm: auth.keycloakRealm ?? "",
      clientId: auth.keycloakClientId ?? "",
      requiredRole: auth.keycloakRole || undefined,
    };
  }
  return { mode: "none" };
}

/** Normalize a SQL proxy result (shape varies) into { columns, rows }. */
function parseRows(res: unknown): { columns: string[]; rows: Record<string, unknown>[] } {
  let rows: Record<string, unknown>[] = [];
  if (Array.isArray(res)) rows = res as Record<string, unknown>[];
  else if (res && typeof res === "object") {
    const o = res as Record<string, unknown>;
    if (Array.isArray(o.rows)) rows = o.rows as Record<string, unknown>[];
    else if (Array.isArray(o.data)) rows = o.data as Record<string, unknown>[];
    else if (Array.isArray(o.items)) rows = o.items as Record<string, unknown>[];
  }
  const columns = rows[0] ? Object.keys(rows[0]) : [];
  return { columns, rows };
}

/** Coerce an example value the way the runtime coerces an incoming one. */
function exampleValue(p: SqlParam): string | number | boolean | null {
  if (p.example === "") return null;
  if (p.type === "number") {
    const n = Number(p.example);
    return Number.isNaN(n) ? null : n;
  }
  if (p.type === "boolean") return p.example === "true" || p.example === "1";
  return p.example;
}

/**
 * Bind `{{name}}` placeholders to positional parameters the way the server's
 * `bindQuery` does, so "Test query" runs the same statement the deployed
 * endpoint will — a value is never pasted into the SQL text.
 */
function bindQuery(
  query: string,
  params: SqlParam[],
  dialect: "postgresql" | "mysql",
): { query: string; params: unknown[] } {
  const values: unknown[] = [];
  const bound = query.replace(/\{\{(\w+)\}\}/g, (match, name: string) => {
    const param = params.find((p) => p.name === name);
    if (!param) return match;
    values.push(exampleValue(param));
    return dialect === "mysql" ? "?" : `$${values.length}`;
  });
  return { query: bound, params: values };
}

function Field({ label, children, className }: { label: string; children: React.ReactNode; className?: string }) {
  return (
    <div className={cn("space-y-1.5", className)}>
      <span className="text-xs text-muted-foreground">{label}</span>
      {children}
    </div>
  );
}

function Toggle({ checked, onChange, label }: { checked: boolean; onChange: (v: boolean) => void; label: string }) {
  return (
    <label className="flex items-center gap-2 text-xs cursor-pointer select-none">
      <input
        type="checkbox"
        checked={checked}
        onChange={(e) => onChange(e.target.checked)}
        className="h-3.5 w-3.5 rounded accent-primary cursor-pointer"
      />
      <span className={checked ? "text-foreground" : "text-muted-foreground"}>{label}</span>
    </label>
  );
}

export interface SqlRouteEditorProps {
  route: MockRoute;
  patch: (p: Partial<MockRoute>) => void;
}

export function SqlRouteEditor({ route, patch }: SqlRouteEditorProps) {
  const { setApiRequest } = useLayoutStore();

  // Live SQL data sources (postgres / mysql).
  const sourcesQ = useDataSources();
  const sqlSources = useMemo(
    () => (sourcesQ.data?.items ?? []).filter((s) => s.type === "postgresql" || s.type === "mysql"),
    [sourcesQ.data],
  );

  // Collections (for mirroring the route into the sidebar tree).
  const collectionsQ = useApiCollections();
  const createColM = useCreateApiCollection();
  const putItemsM = usePutCollectionItems();
  const deployM = useDeployEndpoint();

  const datasourceId = route.sql?.datasourceId ?? "";
  const query = route.sql?.query ?? "";
  const endpoint = route.endpoint ?? defaultEndpointConfig();

  const [copied, setCopied] = useState(false);
  const [deployed, setDeployed] = useState<RuntimeEndpoint | null>(null);
  const statsQ = useEndpointStats(deployed?.id ?? "");

  const testM = useMutation({
    mutationFn: (sourceId: string) => {
      const dialect = sqlSources.find((d) => d.id === sourceId)?.type === "mysql" ? "mysql" : "postgresql";
      const bound = bindQuery(query, params, dialect);
      return api.query.sql.execute(sourceId, { query: bound.query, params: bound.params, maxRows: 50 });
    },
  });
  const testResult = testM.data != null ? parseRows(testM.data) : null;

  // Default the data source once sources load.
  useEffect(() => {
    if (!datasourceId && sqlSources.length > 0) {
      patch({ sql: { datasourceId: sqlSources[0].id, query } });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [datasourceId, sqlSources]);

  // Derived from the query text, so a placeholder added or removed shows up
  // without a save; edits are written back to the route.
  const params = useMemo(() => reconcileSqlParams(route), [route]);
  const setParams = (next: SqlParam[]) => patch({ sqlParams: next });
  const patchParam = (i: number, p: Partial<SqlParam>) =>
    setParams(params.map((x, idx) => (idx === i ? { ...x, ...p } : x)));

  const deployedUrl = deployed?.url ?? route.deployedUrl;
  const fullUrl = deployedUrl ?? route.path;
  const isDeployed = deployedUrl != null || endpoint.deployment.status === "deployed";

  const setSql = (p: Partial<{ datasourceId: string; query: string }>) =>
    patch({ sql: { datasourceId, query, ...p } });
  const setEndpoint = (p: (e: EndpointConfig) => EndpointConfig) => patch({ endpoint: p(endpoint) });
  const patchAuth = (p: Partial<EndpointConfig["auth"]>) =>
    setEndpoint((e) => ({ ...e, auth: { ...e.auth, ...p } }));
  const patchCache = (p: Partial<EndpointConfig["cache"]>) =>
    setEndpoint((e) => ({ ...e, cache: { ...e.cache, ...p } }));
  const patchCors = (p: Partial<EndpointConfig["cors"]>) =>
    setEndpoint((e) => ({ ...e, cors: { ...e.cors, ...p } }));

  // ─── Actions ────────────────────────────────────────────────────────────

  /** Mirror the route into the "Generated APIs" collection so the sidebar lists it. */
  async function persist(): Promise<string> {
    const id = route.requestId ?? `req-sql-${crypto.randomUUID().slice(0, 8)}`;
    const req = newApiRequest({
      id,
      name: route.name.trim() || "Untitled SQL API",
      method: route.method,
      url: fullUrl,
      source: "sql",
      sql: { datasourceId, query },
      endpoint,
      params: params.map((p) => ({ key: p.name, value: p.example, enabled: true })),
      mockResponse: defaultMockResponse(),
    });
    const item = requestToApiItem(req);

    let collection = (collectionsQ.data?.items ?? []).find((c) => c.name === GENERATED_COLLECTION_NAME);
    if (!collection) {
      collection = await createColM.mutateAsync({ name: GENERATED_COLLECTION_NAME });
    }
    const items = upsertItem(collection.items, item);
    await putItemsM.mutateAsync({ id: collection.id, items });
    patch({ requestId: id });
    setApiRequest(req);
    return id;
  }

  async function handleSave() {
    try {
      await persist();
      toast.success("API saved");
    } catch (err) {
      toast.error(isApiError(err) ? err.message : "Failed to save");
    }
  }

  async function handleDeploy() {
    if (!datasourceId) {
      toast.error("Select a data source first");
      return;
    }
    // DELETE and the header-only verbs carry nothing to bind and are not offered.
    if (!["GET", "POST", "PUT", "PATCH"].includes(route.method)) {
      toast.error("A SQL endpoint deploys as GET, POST, PUT or PATCH");
      return;
    }
    const body: DeployEndpointInput = {
      path: route.path,
      method: route.method as DeployEndpointInput["method"],
      source: {
        kind: "sql",
        datasourceId,
        query,
        params: params.map((p) => ({ name: p.name, in: p.in, type: p.type, required: p.required })),
      },
      auth: toAuthInput(endpoint.auth),
      cache: {
        enabled: endpoint.cache.enabled,
        ttlSeconds: endpoint.cache.ttlSeconds,
        strategy: endpoint.cache.strategy,
        varyByQuery: endpoint.cache.varyByQuery,
        varyByAuth: endpoint.cache.varyByAuth,
      },
      cors: {
        origins: endpoint.cors.origins.split("\n").map((o) => o.trim()).filter(Boolean),
        methods: endpoint.cors.methods,
        headers: endpoint.cors.headers.split(",").map((h) => h.trim()).filter(Boolean),
        credentials: endpoint.cors.credentials,
        maxAgeSeconds: endpoint.cors.maxAgeSeconds,
      },
      environment: endpoint.deployment.environment,
    };
    try {
      await persist();
      const ep = await deployM.mutateAsync(body);
      setDeployed(ep);
      patch({
        deployedUrl: ep.url,
        endpoint: { ...endpoint, deployment: { ...endpoint.deployment, status: "deployed", url: ep.url } },
      });
      toast.success("Endpoint deployed");
    } catch (err) {
      if (isApiError(err) && err.status === 409) toast.error("That method + path is already taken");
      else toast.error(isApiError(err) ? err.message : "Deploy failed");
    }
  }

  function handleCopyUrl() {
    navigator.clipboard.writeText(fullUrl);
    setCopied(true);
    setTimeout(() => setCopied(false), 1800);
  }

  const isSaving = createColM.isPending || putItemsM.isPending;

  // The sample call has to match where the params actually bind: query string in
  // the URL, path params substituted, body params in a JSON payload, a raw one
  // sent as the whole body.
  const sampleCurl = (() => {
    const lines: string[] = [];
    if (route.method !== "GET") lines.push(`-X ${route.method}`);
    if (endpoint.auth.mode !== "none") lines.push(`-H "Authorization: Bearer $TOKEN"`);

    const rawParam = params.find((p) => p.in === "body_raw");
    const jsonFields = params.filter((p) => p.in === "body");
    if (rawParam) {
      lines.push(`-H "Content-Type: text/plain"`);
      lines.push(`--data-raw '${rawParam.example || "…"}'`);
    } else if (jsonFields.length > 0) {
      const payload = JSON.stringify(
        Object.fromEntries(jsonFields.map((p) => [p.name, exampleValue(p) ?? "…"])),
      );
      lines.push(`-H "Content-Type: application/json"`);
      lines.push(`-d '${payload}'`);
    }

    let url = fullUrl;
    for (const p of params.filter((x) => x.in === "path")) {
      url = url.replace(`:${p.name}`, encodeURIComponent(p.example || "…"));
    }
    const qs = params
      .filter((p) => p.in === "query")
      .map((p) => `${encodeURIComponent(p.name)}=${encodeURIComponent(p.example || "…")}`)
      .join("&");
    lines.push(`"${qs ? `${url}?${qs}` : url}"`);
    return ["curl", ...lines].join(" \\\n  ");
  })();

  // ─── Render ─────────────────────────────────────────────────────────────

  return (
    <>
      {/* ── Query ── */}
      <Card>
        <CardHeader>
          <div className="flex items-start justify-between gap-4">
            <div className="space-y-1.5">
              <CardTitle className="flex items-center gap-2 text-sm">
                <DatabaseZap className="h-4 w-4 text-primary" />
                Query
                {isDeployed ? (
                  <Badge variant="outline" className="border-emerald-500 text-emerald-500 text-[10px] h-5">deployed</Badge>
                ) : (
                  <Badge variant="outline" className="border-border text-muted-foreground text-[10px] h-5">
                    {route.requestId ? "draft" : "unsaved"}
                  </Badge>
                )}
              </CardTitle>
              <CardDescription className="text-xs">
                The response is generated from a SQL query against a connected data source. Use{" "}
                <code className="font-mono text-[11px] bg-muted px-1 rounded">{"{{param}}"}</code> for query parameters.
              </CardDescription>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              <Button variant="outline" size="sm" className="gap-1.5 text-xs" onClick={handleSave} disabled={isSaving}>
                {isSaving ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Save className="h-3.5 w-3.5" />}
                Save
              </Button>
              <Button size="sm" className="gap-1.5 text-xs min-w-[92px]" onClick={handleDeploy} disabled={deployM.isPending}>
                {deployM.isPending ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Rocket className="h-3.5 w-3.5" />}
                {deployM.isPending ? "Deploying" : isDeployed ? "Redeploy" : "Deploy"}
              </Button>
            </div>
          </div>
        </CardHeader>
        <CardContent className="space-y-4">
          <Field label="Data source">
            <Select value={datasourceId} onValueChange={(v) => setSql({ datasourceId: v ?? "" })}>
              <SelectTrigger className="h-8 text-xs w-72">
                <SelectValue placeholder={sqlSources.length ? "Select a SQL source" : "No SQL sources connected"} />
              </SelectTrigger>
              <SelectContent>
                {sqlSources.map((ds) => (
                  <SelectItem key={ds.id} value={ds.id} className="text-xs">
                    {ds.name} <span className="text-muted-foreground">· {ds.type}</span>
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </Field>

          <Field label="SQL query">
            <Textarea
              value={query}
              onChange={(e) => setSql({ query: e.target.value })}
              className="font-mono text-xs min-h-[160px] bg-zinc-950/60"
              spellCheck={false}
            />
          </Field>

          {/* ── Parameters ── */}
          <div className="space-y-2">
            <div className="flex items-center justify-between gap-3">
              <span className="text-xs text-muted-foreground">
                Parameters — where each <code className="font-mono bg-muted px-1 rounded">{"{{name}}"}</code> comes from
              </span>
              <Button
                variant="outline"
                size="sm"
                className="gap-1.5 text-xs shrink-0"
                onClick={() => datasourceId && testM.mutate(datasourceId)}
                disabled={testM.isPending || !datasourceId}
              >
                {testM.isPending ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Play className="h-3.5 w-3.5" />}
                Test query
              </Button>
            </div>

            {params.length === 0 ? (
              <p className="text-xs text-muted-foreground/50">
                None detected — add <code className="font-mono bg-muted px-1 rounded">{"{{name}}"}</code> to the query and it appears here.
              </p>
            ) : (
              <>
                {params.map((p, i) => (
                  <div key={p.name} className="flex items-center gap-2">
                    <Badge variant="outline" className="font-mono text-[10px] h-7 px-2 border-sky-500/40 text-sky-400 shrink-0 w-32 justify-start truncate">
                      {p.name}
                    </Badge>
                    <Select value={p.in} onValueChange={(v) => patchParam(i, { in: (v as SqlParamIn) ?? "query" })}>
                      <SelectTrigger className="h-7 text-xs w-32"><SelectValue /></SelectTrigger>
                      <SelectContent>
                        {SQL_PARAM_IN.map((o) => (
                          <SelectItem key={o.value} value={o.value} className="text-xs">{o.label}</SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                    <Select value={p.type} onValueChange={(v) => patchParam(i, { type: (v as SqlParam["type"]) ?? "string" })}>
                      <SelectTrigger className="h-7 text-xs w-24"><SelectValue /></SelectTrigger>
                      <SelectContent>
                        <SelectItem value="string" className="text-xs">string</SelectItem>
                        <SelectItem value="number" className="text-xs">number</SelectItem>
                        <SelectItem value="boolean" className="text-xs">boolean</SelectItem>
                      </SelectContent>
                    </Select>
                    <Input
                      value={p.example}
                      onChange={(e) => patchParam(i, { example: e.target.value })}
                      placeholder="test value"
                      className="h-7 font-mono text-xs flex-1"
                      spellCheck={false}
                    />
                    <label className="flex items-center gap-1 text-[11px] text-muted-foreground cursor-pointer select-none shrink-0">
                      <input
                        type="checkbox"
                        checked={p.required}
                        onChange={(e) => patchParam(i, { required: e.target.checked })}
                        className="h-3.5 w-3.5 rounded accent-primary cursor-pointer"
                      />
                      required
                    </label>
                  </div>
                ))}
                <p className="text-[11px] text-muted-foreground">
                  A body parameter reads a named field, and JSON, form-data and URL-encoded bodies all present fields the
                  same way. <span className="text-foreground/80">Whole body</span> binds the unparsed payload — text, XML,
                  anything else. Test values are used here and in the sample call; they are never deployed.
                </p>
              </>
            )}
          </div>

          {testM.isError && (
            <div className="rounded-md border border-destructive/40 bg-destructive/5 px-3 py-2 text-xs text-destructive">
              {isApiError(testM.error) ? testM.error.message : "Query failed"}
            </div>
          )}

          {testResult && (
            <div className="rounded-md border border-border overflow-hidden">
              <div className="flex items-center gap-2 px-3 py-1.5 bg-muted/30 border-b border-border text-xs text-muted-foreground">
                <Check className="h-3 w-3 text-emerald-500" />
                <span><span className="text-foreground font-medium">{testResult.rows.length}</span> rows · {sqlSources.find((d) => d.id === datasourceId)?.name}</span>
              </div>
              {testResult.rows.length > 0 ? (
                <div className="overflow-x-auto max-h-64">
                  <table className="w-full text-xs font-mono">
                    <thead>
                      <tr className="border-b border-border/60 bg-muted/20 text-muted-foreground">
                        {testResult.columns.map((col) => (
                          <th key={col} className="text-left px-3 py-1.5 font-medium">{col}</th>
                        ))}
                      </tr>
                    </thead>
                    <tbody>
                      {testResult.rows.map((row, ri) => (
                        <tr key={ri} className="border-b border-border/30 last:border-0 hover:bg-muted/20">
                          {testResult.columns.map((col) => (
                            <td key={col} className="px-3 py-1.5 text-foreground/80">{String(row[col] ?? "")}</td>
                          ))}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              ) : (
                <div className="px-3 py-3 text-xs text-muted-foreground">Query returned no rows.</div>
              )}
            </div>
          )}
        </CardContent>
      </Card>

      {/* ── Authentication ── */}
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2 text-sm">
            <ShieldCheck className="h-4 w-4 text-primary" />
            Authentication
          </CardTitle>
          <CardDescription className="text-xs">Require callers to present a valid token before the query runs.</CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="flex gap-2">
            {([
              { mode: "none", label: "Public" },
              { mode: "jwt", label: "JWT" },
              { mode: "keycloak", label: "IDP (Keycloak)" },
            ] as const).map((opt) => (
              <button
                key={opt.mode}
                onClick={() => patchAuth({ mode: opt.mode })}
                className={cn(
                  "text-xs px-3 py-1.5 rounded border transition-colors",
                  endpoint.auth.mode === opt.mode
                    ? "bg-primary/10 border-primary/30 text-primary font-medium"
                    : "border-border text-muted-foreground hover:text-foreground"
                )}
              >
                {opt.label}
              </button>
            ))}
          </div>

          {endpoint.auth.mode === "jwt" && (
            <div className="grid grid-cols-2 gap-3">
              <Field label="Algorithm">
                <Select
                  value={endpoint.auth.jwtAlgorithm ?? "HS256"}
                  onValueChange={(v) => patchAuth({ jwtAlgorithm: (v as "HS256" | "RS256" | "ES256") ?? "HS256" })}
                >
                  <SelectTrigger className="h-8 text-xs w-full font-mono"><SelectValue /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="HS256" className="font-mono text-xs">HS256</SelectItem>
                    <SelectItem value="RS256" className="font-mono text-xs">RS256</SelectItem>
                    <SelectItem value="ES256" className="font-mono text-xs">ES256</SelectItem>
                  </SelectContent>
                </Select>
              </Field>
              <Field label={endpoint.auth.jwtAlgorithm === "HS256" ? "Shared secret" : "JWKS URL / public key"}>
                <Input
                  value={endpoint.auth.jwtSecret ?? ""}
                  onChange={(e) => patchAuth({ jwtSecret: e.target.value })}
                  placeholder={endpoint.auth.jwtAlgorithm === "HS256" ? "{{jwt_secret}}" : "https://…/.well-known/jwks.json"}
                  className="h-8 font-mono text-xs"
                  spellCheck={false}
                />
              </Field>
              <Field label="Issuer (iss)">
                <Input value={endpoint.auth.jwtIssuer ?? ""} onChange={(e) => patchAuth({ jwtIssuer: e.target.value })} placeholder="ibrahim.dev" className="h-8 font-mono text-xs" spellCheck={false} />
              </Field>
              <Field label="Audience (aud)">
                <Input value={endpoint.auth.jwtAudience ?? ""} onChange={(e) => patchAuth({ jwtAudience: e.target.value })} placeholder="api" className="h-8 font-mono text-xs" spellCheck={false} />
              </Field>
            </div>
          )}

          {endpoint.auth.mode === "keycloak" && (
            <div className="grid grid-cols-2 gap-3">
              <Field label="Server URL" className="col-span-2">
                <Input value={endpoint.auth.keycloakUrl ?? ""} onChange={(e) => patchAuth({ keycloakUrl: e.target.value })} placeholder="https://sso.example.com" className="h-8 font-mono text-xs" spellCheck={false} />
              </Field>
              <Field label="Realm">
                <Input value={endpoint.auth.keycloakRealm ?? ""} onChange={(e) => patchAuth({ keycloakRealm: e.target.value })} placeholder="production" className="h-8 font-mono text-xs" spellCheck={false} />
              </Field>
              <Field label="Client ID">
                <Input value={endpoint.auth.keycloakClientId ?? ""} onChange={(e) => patchAuth({ keycloakClientId: e.target.value })} placeholder="ibrahim-api" className="h-8 font-mono text-xs" spellCheck={false} />
              </Field>
              <Field label="Required role (optional)" className="col-span-2">
                <Input value={endpoint.auth.keycloakRole ?? ""} onChange={(e) => patchAuth({ keycloakRole: e.target.value })} placeholder="api-reader" className="h-8 font-mono text-xs" spellCheck={false} />
              </Field>
            </div>
          )}

          {endpoint.auth.mode !== "none" && (
            <div className="flex items-center gap-2 text-xs text-muted-foreground bg-muted/30 rounded-md px-3 py-2">
              <KeyRound className="h-3.5 w-3.5 shrink-0" />
              Callers must send <code className="font-mono bg-muted px-1 rounded">Authorization: Bearer &lt;token&gt;</code> — invalid or missing tokens get 401.
            </div>
          )}
        </CardContent>
      </Card>

      {/* ── Cache ── */}
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2 text-sm"><Timer className="h-4 w-4 text-primary" />Cache</CardTitle>
          <CardDescription className="text-xs">Serve repeated calls from cache instead of re-running the query.</CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          <Toggle checked={endpoint.cache.enabled} onChange={(v) => patchCache({ enabled: v })} label="Enable response caching" />
          {endpoint.cache.enabled && (
            <>
              <div className="flex items-end gap-3 flex-wrap">
                <Field label="TTL (seconds)">
                  <Input
                    type="number"
                    min={1}
                    value={endpoint.cache.ttlSeconds}
                    onChange={(e) => patchCache({ ttlSeconds: Math.max(1, Number(e.target.value) || 1) })}
                    className="h-8 w-28 font-mono text-xs"
                  />
                </Field>
                <div className="flex gap-1.5 pb-0.5">
                  {TTL_PRESETS.map((p) => (
                    <button
                      key={p.label}
                      onClick={() => patchCache({ ttlSeconds: p.seconds })}
                      className={cn(
                        "text-xs px-2 py-1 rounded border transition-colors",
                        endpoint.cache.ttlSeconds === p.seconds ? "bg-primary/10 border-primary/30 text-primary" : "border-border text-muted-foreground hover:text-foreground"
                      )}
                    >
                      {p.label}
                    </button>
                  ))}
                </div>
                <Field label="Store">
                  <Select value={endpoint.cache.strategy} onValueChange={(v) => patchCache({ strategy: (v as "in-memory" | "redis") ?? "in-memory" })}>
                    <SelectTrigger className="h-8 text-xs w-36"><SelectValue /></SelectTrigger>
                    <SelectContent>
                      <SelectItem value="in-memory" className="text-xs">In-memory</SelectItem>
                      <SelectItem value="redis" className="text-xs">Redis</SelectItem>
                    </SelectContent>
                  </Select>
                </Field>
              </div>
              <div className="flex items-center gap-6">
                <Toggle checked={endpoint.cache.varyByQuery} onChange={(v) => patchCache({ varyByQuery: v })} label="Vary by query parameters" />
                <Toggle checked={endpoint.cache.varyByAuth} onChange={(v) => patchCache({ varyByAuth: v })} label="Vary by authenticated user" />
              </div>
              <p className="text-xs text-muted-foreground">
                Responses cached for <span className="text-foreground font-medium">{formatTtl(endpoint.cache.ttlSeconds)}</span>{" "}
                in {endpoint.cache.strategy === "redis" ? "Redis" : "gateway memory"} · sends{" "}
                <code className="font-mono bg-muted px-1 rounded">Cache-Control: max-age={endpoint.cache.ttlSeconds}</code>
              </p>
            </>
          )}
        </CardContent>
      </Card>

      {/* ── CORS ── */}
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2 text-sm"><Globe className="h-4 w-4 text-primary" />CORS Policy</CardTitle>
          <CardDescription className="text-xs">Control which browser origins may call this endpoint.</CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          <Field label="Allowed origins (one per line, * for any)">
            <Textarea
              value={endpoint.cors.origins}
              onChange={(e) => patchCors({ origins: e.target.value })}
              placeholder={"https://app.example.com\nhttps://admin.example.com"}
              className="font-mono text-xs min-h-[64px]"
              spellCheck={false}
            />
          </Field>
          <Field label="Allowed methods">
            <div className="flex gap-2 flex-wrap">
              {CORS_METHODS.map((m) => {
                const active = endpoint.cors.methods.includes(m);
                return (
                  <button
                    key={m}
                    onClick={() => patchCors({ methods: active ? endpoint.cors.methods.filter((x) => x !== m) : [...endpoint.cors.methods, m] })}
                    className={cn(
                      "text-xs font-mono px-2.5 py-1 rounded border transition-colors",
                      active ? "bg-primary/10 border-primary/30 text-primary font-medium" : "border-border text-muted-foreground hover:text-foreground"
                    )}
                  >
                    {m}
                  </button>
                );
              })}
            </div>
          </Field>
          <div className="grid grid-cols-2 gap-3">
            <Field label="Allowed headers">
              <Input value={endpoint.cors.headers} onChange={(e) => patchCors({ headers: e.target.value })} className="h-8 font-mono text-xs" spellCheck={false} />
            </Field>
            <Field label="Preflight max-age (seconds)">
              <Input
                type="number"
                min={0}
                value={endpoint.cors.maxAgeSeconds}
                onChange={(e) => patchCors({ maxAgeSeconds: Math.max(0, Number(e.target.value) || 0) })}
                className="h-8 w-32 font-mono text-xs"
              />
            </Field>
          </div>
          <Toggle checked={endpoint.cors.credentials} onChange={(v) => patchCors({ credentials: v })} label="Allow credentials (cookies / Authorization header)" />
        </CardContent>
      </Card>

      {/* ── Deploy ── */}
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2 text-sm"><Rocket className="h-4 w-4 text-primary" />Deployment</CardTitle>
          <CardDescription className="text-xs">Publish the endpoint to the Ibrahim API gateway.</CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          <Field label="Environment">
            <Select
              value={endpoint.deployment.environment}
              onValueChange={(v) => setEndpoint((e) => ({ ...e, deployment: { ...e.deployment, environment: (v as "production" | "staging") ?? "production" } }))}
            >
              <SelectTrigger className="h-8 text-xs w-44"><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value="production" className="text-xs">Production</SelectItem>
                <SelectItem value="staging" className="text-xs">Staging</SelectItem>
              </SelectContent>
            </Select>
          </Field>

          {isDeployed && (
            <div className="space-y-3">
              <div className="flex items-center gap-2 rounded-md border border-emerald-500/30 bg-emerald-500/5 px-3 py-2">
                <div className="h-2 w-2 rounded-full bg-emerald-500 shrink-0" />
                <code className="font-mono text-xs text-foreground flex-1 truncate">{fullUrl}</code>
                <button onClick={handleCopyUrl} className="text-muted-foreground hover:text-foreground shrink-0">
                  {copied ? <Check className="h-3.5 w-3.5 text-emerald-400" /> : <Copy className="h-3.5 w-3.5" />}
                </button>
              </div>

              {deployed && (
                <div className="grid grid-cols-4 gap-2">
                  {[
                    { label: "Requests 24h", value: statsQ.data?.requests24h },
                    { label: "p95", value: statsQ.data ? `${statsQ.data.p95Ms}ms` : undefined },
                    { label: "Cache hit", value: statsQ.data ? `${statsQ.data.cacheHitPct}%` : undefined },
                    { label: "Errors", value: statsQ.data?.errors },
                  ].map((s) => (
                    <div key={s.label} className="rounded-md border border-border bg-muted/20 px-2 py-1.5">
                      <p className="text-[10px] text-muted-foreground">{s.label}</p>
                      <p className="text-sm font-semibold">{statsQ.isLoading ? "…" : s.value ?? 0}</p>
                    </div>
                  ))}
                </div>
              )}

              <pre className="rounded-md bg-zinc-950 p-3 font-mono text-[11px] text-foreground/80 overflow-x-auto">
{sampleCurl}
              </pre>
            </div>
          )}
        </CardContent>
      </Card>
    </>
  );
}
