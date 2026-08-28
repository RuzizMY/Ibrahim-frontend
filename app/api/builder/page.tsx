"use client";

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
  METHOD_BG,
  type EndpointConfig,
  type HttpMethod,
} from "@/lib/api-collections";
import type {
  DeployEndpointInput,
  EndpointAuth,
  RuntimeEndpoint,
} from "@/lib/api/endpoints/api-builder";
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
  Server,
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

function slugify(name: string) {
  return name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "") || "my-api";
}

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

// ─── Small field helpers ───────────────────────────────────────────────────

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

// ─── Page ──────────────────────────────────────────────────────────────────

export default function SqlApiBuilderPage() {
  const { selectedApiRequest, setApiRequest } = useLayoutStore();
  const editing = selectedApiRequest?.source === "sql" ? selectedApiRequest : null;

  // Live SQL data sources (postgres / mysql).
  const sourcesQ = useDataSources();
  const sqlSources = useMemo(
    () => (sourcesQ.data?.items ?? []).filter((s) => s.type === "postgresql" || s.type === "mysql"),
    [sourcesQ.data],
  );

  // Collections (for persisting the generated request).
  const collectionsQ = useApiCollections();
  const createColM = useCreateApiCollection();
  const putItemsM = usePutCollectionItems();
  const deployM = useDeployEndpoint();

  // Definition
  const [name, setName] = useState("");
  const [method, setMethod] = useState<HttpMethod>("GET");
  const [path, setPath] = useState("/v1/generated/my-api");
  const [pathTouched, setPathTouched] = useState(false);
  const [datasourceId, setDatasourceId] = useState("");
  const [query, setQuery] = useState("SELECT id, name, email\nFROM users\nLIMIT {{limit}};");

  // Policies
  const [endpoint, setEndpoint] = useState<EndpointConfig>(defaultEndpointConfig());

  // UI state
  const [savedId, setSavedId] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [deployed, setDeployed] = useState<RuntimeEndpoint | null>(null);
  const statsQ = useEndpointStats(deployed?.id ?? "");

  // Test query (real SQL proxy).
  const testM = useMutation({
    mutationFn: (sourceId: string) => api.query.sql.execute(sourceId, { query, maxRows: 50 }),
  });
  const testResult = testM.data != null ? parseRows(testM.data) : null;

  // Default the data source once sources load.
  useEffect(() => {
    if (!datasourceId && sqlSources.length > 0) setDatasourceId(sqlSources[0].id);
  }, [datasourceId, sqlSources]);

  // Populate when opening an existing SQL API from the sidebar.
  useEffect(() => {
    if (!editing) return;
    setName(editing.name);
    setMethod(editing.method === "POST" ? "POST" : "GET");
    setPath(editing.url.replace(/^https?:\/\/[^/]+/, "") || "/v1/generated/my-api");
    setPathTouched(true);
    if (editing.sql?.datasourceId) setDatasourceId(editing.sql.datasourceId);
    setQuery(editing.sql?.query ?? "");
    setEndpoint(editing.endpoint ?? defaultEndpointConfig());
    setSavedId(editing.id);
    setDeployed(null);
  }, [editing]);

  // Keep path in sync with name until the user edits path manually.
  useEffect(() => {
    if (!pathTouched && !editing) setPath(`/v1/generated/${slugify(name || "my-api")}`);
  }, [name, pathTouched, editing]);

  const detectedParams = useMemo(() => {
    const out = new Set<string>();
    for (const m of query.matchAll(/\{\{(\w+)\}\}/g)) out.add(m[1]);
    return [...out];
  }, [query]);

  const fullUrl = deployed?.url ?? path;
  const deployment = endpoint.deployment;
  const isDeployed = deployed != null || deployment.status === "deployed";

  // ─── Actions ────────────────────────────────────────────────────────────

  async function persist(): Promise<string> {
    const id = savedId ?? `req-sql-${crypto.randomUUID().slice(0, 8)}`;
    const req = newApiRequest({
      id,
      name: name.trim() || "Untitled SQL API",
      method,
      url: fullUrl,
      source: "sql",
      sql: { datasourceId, query },
      endpoint,
      params: detectedParams.map((p) => ({ key: p, value: "", enabled: true })),
      mockResponse: defaultMockResponse(),
    });
    const item = requestToApiItem(req);

    let collection = (collectionsQ.data?.items ?? []).find((c) => c.name === GENERATED_COLLECTION_NAME);
    if (!collection) {
      collection = await createColM.mutateAsync({ name: GENERATED_COLLECTION_NAME });
    }
    const items = upsertItem(collection.items, item);
    await putItemsM.mutateAsync({ id: collection.id, items });
    setSavedId(id);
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
    const body: DeployEndpointInput = {
      path,
      method: method as DeployEndpointInput["method"],
      source: {
        kind: "sql",
        datasourceId,
        query,
        params: detectedParams.map((p) => ({ name: p, in: "query", required: false })),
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
      setEndpoint((e) => ({ ...e, deployment: { ...e.deployment, status: "deployed", url: ep.url } }));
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

  const patchAuth = (patch: Partial<EndpointConfig["auth"]>) =>
    setEndpoint((e) => ({ ...e, auth: { ...e.auth, ...patch } }));
  const patchCache = (patch: Partial<EndpointConfig["cache"]>) =>
    setEndpoint((e) => ({ ...e, cache: { ...e.cache, ...patch } }));
  const patchCors = (patch: Partial<EndpointConfig["cors"]>) =>
    setEndpoint((e) => ({ ...e, cors: { ...e.cors, ...patch } }));

  const isSaving = createColM.isPending || putItemsM.isPending;

  // ─── Render ─────────────────────────────────────────────────────────────

  return (
    <div className="h-full overflow-y-auto bg-background">
      <div className="p-6 space-y-6 max-w-4xl">

        {/* Header */}
        <div className="flex items-start justify-between gap-4">
          <div className="space-y-1 flex-1 min-w-0">
            <div className="flex items-center gap-2 text-xs text-muted-foreground">
              <DatabaseZap className="h-3.5 w-3.5 text-primary" />
              <span>SQL API Builder</span>
              {isDeployed ? (
                <Badge variant="outline" className="border-emerald-500 text-emerald-500 text-[10px] h-5">deployed</Badge>
              ) : (
                <Badge variant="outline" className="border-border text-muted-foreground text-[10px] h-5">{savedId ? "draft" : "unsaved"}</Badge>
              )}
            </div>
            <Input
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="Name your API — e.g. Top Users"
              className="h-9 text-base font-medium border-0 bg-transparent px-0 focus-visible:ring-0 focus-visible:ring-offset-0"
            />
          </div>
          <div className="flex items-center gap-2 shrink-0 pt-1">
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

        {/* ── Definition ── */}
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-sm">
              <Server className="h-4 w-4 text-primary" />
              Definition
            </CardTitle>
            <CardDescription className="text-xs">
              Endpoint is generated from a SQL query against a connected data source. Use{" "}
              <code className="font-mono text-[11px] bg-muted px-1 rounded">{"{{param}}"}</code> for query parameters.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="flex items-center gap-2">
              <Select value={method} onValueChange={(v) => setMethod((v as HttpMethod) ?? "GET")}>
                <SelectTrigger className={cn("h-9 w-28 font-mono text-xs font-bold", METHOD_BG[method])}>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="GET" className="font-mono text-xs">GET</SelectItem>
                  <SelectItem value="POST" className="font-mono text-xs">POST</SelectItem>
                </SelectContent>
              </Select>
              <Input
                value={path}
                onChange={(e) => { setPath(e.target.value); setPathTouched(true); }}
                className="flex-1 h-9 font-mono text-xs bg-muted/30"
                placeholder="/v1/generated/my-api"
                spellCheck={false}
              />
            </div>

            <Field label="Data source">
              <Select value={datasourceId} onValueChange={(v) => setDatasourceId(v ?? "")}>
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
                onChange={(e) => setQuery(e.target.value)}
                className="font-mono text-xs min-h-[160px] bg-zinc-950/60"
                spellCheck={false}
              />
            </Field>

            <div className="flex items-center justify-between gap-3">
              <div className="flex items-center gap-1.5 flex-wrap">
                <span className="text-xs text-muted-foreground">Parameters:</span>
                {detectedParams.length === 0 ? (
                  <span className="text-xs text-muted-foreground/50">none detected</span>
                ) : (
                  detectedParams.map((p) => (
                    <Badge key={p} variant="outline" className="font-mono text-[10px] h-5 border-sky-500/40 text-sky-400">{p}</Badge>
                  ))
                )}
              </div>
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
{`curl ${endpoint.auth.mode !== "none" ? `-H "Authorization: Bearer $TOKEN" ` : ""}\\
  "${fullUrl}${detectedParams.length ? `?${detectedParams.map((p) => `${p}=…`).join("&")}` : ""}"`}
                </pre>
              </div>
            )}
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
