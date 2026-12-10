"use client";

import { useEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { EmptyState, Panel, StatusPill, confirmAction } from "@/components/ops";
import { DiscoverFrame } from "@/components/query/DiscoverFrame";
import { MethodLabel, httpStatusTone, methodTextClass } from "@/components/api/method";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { toast } from "@/components/api/toast";
import {
  type HttpMethod,
  type KeyValue,
} from "@/lib/api-collections";
import {
  useMockStore,
  parseOpenApi,
  routeContentType,
  routeMode,
  routeRequest,
  renderMockBody,
  exampleBodyObject,
  newSqlRoute,
  MOCK_BODY_TYPES,
  type MockRoute,
} from "@/lib/api-mock";
import { SqlRouteEditor } from "@/components/api/SqlRouteEditor";
import { RequestInputsCard } from "@/components/api/RequestInputsCard";
import { useLayoutStore } from "@/lib/store";
import { cn } from "@/lib/utils";
import {
  Check,
  ChevronDown,
  Copy,
  DatabaseZap,
  Eye,
  FileJson,
  MoreHorizontal,
  Pencil,
  Plus,
  Server,
  Trash2,
  Upload,
  Download,
  Play,
} from "lucide-react";

const HTTP_METHODS: HttpMethod[] = ["GET", "POST", "PUT", "PATCH", "DELETE"];
/** Verbs the gateway serves a SQL endpoint on — the ones that carry a body, plus GET. */
const SQL_METHODS: HttpMethod[] = ["GET", "POST", "PUT", "PATCH"];
const STATUS_PRESETS = [200, 201, 204, 400, 401, 403, 404, 500];

export default function MockServerPage() {
  const {
    servers,
    activeServerId,
    activeRouteId,
    select,
    createServer,
    renameServer,
    deleteServer,
    addRoute,
    updateRoute,
    deleteRoute,
    importRoutes,
    importSqlRequest,
  } = useMockStore();

  // A saved SQL API clicked in the sidebar tree opens as a route here.
  const { selectedApiRequest } = useLayoutStore();

  // Selection lives in the mock store, so anything that opens a route (the
  // sidebar, an import) writes it there and this page only reads.
  const server = servers.find((s) => s.id === activeServerId) ?? servers[0];
  const serverId = server?.id ?? "";
  const route = server?.routes.find((r) => r.id === activeRouteId) ?? server?.routes[0] ?? null;

  const isSql = route ? routeMode(route) === "sql" : false;

  const [renaming, setRenaming] = useState(false);
  const [serverName, setServerName] = useState("");
  const openApiRef = useRef<HTMLInputElement>(null);
  const importedRequestId = useRef<string | null>(null);
  const newSqlHandled = useRef(false);

  // "New SQL API" in the sidebar lands here with ?new=sql and expects a route
  // already open. Read from location rather than useSearchParams so the page
  // needs no Suspense boundary.
  useEffect(() => {
    if (newSqlHandled.current) return;
    if (new URLSearchParams(window.location.search).get("new") !== "sql") return;
    newSqlHandled.current = true;
    const target = servers[0]?.id ?? createServer("New Mock Server");
    addRoute(target, newSqlRoute());
    window.history.replaceState(null, "", "/api/mock");
  }, [servers, addRoute, createServer]);

  useEffect(() => {
    if (!selectedApiRequest || selectedApiRequest.source !== "sql") return;
    if (importedRequestId.current === selectedApiRequest.id) return;
    importedRequestId.current = selectedApiRequest.id;
    importSqlRequest(selectedApiRequest);
  }, [selectedApiRequest, importSqlRequest]);

  const patch = (p: Partial<MockRoute>) => {
    if (!server || !route) return;
    updateRoute(server.id, route.id, p);
  };

  const handleOpenApiFile = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    file.text().then((text) => {
      const parsed = parseOpenApi(text);
      if (!parsed) {
        toast.error("Not a recognizable OpenAPI 3 / Swagger 2 JSON document");
        return;
      }
      importRoutes(parsed.name, parsed.routes);
      toast.success(`Imported ${parsed.routes.length} routes from "${parsed.name}"`);
    });
  };

  const handleFileBody = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      patch({ body: String(reader.result), fileName: file.name, contentType: file.type || "application/octet-stream" });
      toast.success(`Attached ${file.name}`);
    };
    reader.readAsDataURL(file);
  };

  // A canned route is served off the mock base; a SQL route is served by the
  // gateway, so until it is deployed there is no URL to show yet.
  const fullUrl = !server || !route ? "" : isSql ? route.deployedUrl ?? "" : `${server.baseUrl}${route.path}`;

  return (
    <div className="flex h-full flex-col overflow-hidden">
      <DiscoverFrame
        crumbs={["api", "mock servers", server?.name ?? "no server", ...(route ? [route.name || route.path] : [])]}
        right={
          route ? (
            <span className="hidden items-center gap-2 text-[11px] text-fg-subtle sm:inline-flex">
              {isSql ? <DatabaseZap className="size-3" /> : <FileJson className="size-3" />}
              {isSql ? "SQL endpoint" : "Mock route"}
            </span>
          ) : undefined
        }
      >
      <div className="flex min-h-0 flex-1 flex-col md:flex-row">

      {/* ── Left: servers + routes ── */}
      <div className="flex max-h-64 w-full shrink-0 flex-col border-b border-border md:max-h-none md:w-72 md:border-b-0 md:border-r">
        {/* Server bar */}
        <div className="shrink-0 space-y-2 border-b border-border p-3">
          <div className="flex items-center gap-2">
            <Select value={serverId} onValueChange={(v) => select(v ?? null, null)}>
              <SelectTrigger className="h-8 flex-1 text-xs"><SelectValue placeholder="Select a mock server" /></SelectTrigger>
              <SelectContent>
                {servers.map((s) => (
                  <SelectItem key={s.id} value={s.id} className="text-xs">{s.name}</SelectItem>
                ))}
              </SelectContent>
            </Select>
            <DropdownMenu>
              <DropdownMenuTrigger render={<Button variant="ghost" size="icon" className="size-8 shrink-0" />}>
                <MoreHorizontal className="size-4" />
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" className="w-44">
                <DropdownMenuItem className="text-xs cursor-pointer" onClick={() => createServer("New Mock Server")}>
                  <Plus className="size-3.5" /> New server
                </DropdownMenuItem>
                <DropdownMenuItem className="text-xs cursor-pointer" onClick={() => { if (server) { setServerName(server.name); setRenaming(true); } }}>
                  <Pencil className="size-3.5" /> Rename server
                </DropdownMenuItem>
                <DropdownMenuItem className="text-xs cursor-pointer" onClick={() => openApiRef.current?.click()}>
                  <Upload className="size-3.5" /> Import OpenAPI
                </DropdownMenuItem>
                <DropdownMenuSeparator />
                <DropdownMenuItem
                  className="cursor-pointer text-xs text-error"
                  onClick={() => {
                    if (!server) return;
                    void (async () => {
                      if (
                        await confirmAction({
                          title: `Delete mock server "${server.name}"?`,
                          description: "The server and all of its routes are removed.",
                          confirmLabel: "Delete server",
                          tone: "danger",
                        })
                      ) {
                        deleteServer(server.id);
                      }
                    })();
                  }}
                >
                  <Trash2 className="size-3.5" /> Delete server
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
            <input ref={openApiRef} type="file" accept=".json,application/json" className="hidden" onChange={handleOpenApiFile} />
          </div>

          {renaming && server && (
            <div className="flex items-center gap-1.5">
              <Input
                autoFocus
                value={serverName}
                onChange={(e) => setServerName(e.target.value)}
                onKeyDown={(e) => { if (e.key === "Enter") { renameServer(server.id, serverName.trim() || server.name); setRenaming(false); } if (e.key === "Escape") setRenaming(false); }}
                className="h-7 text-xs"
              />
              <Button size="icon" variant="ghost" className="size-7" onClick={() => { renameServer(server.id, serverName.trim() || server.name); setRenaming(false); }}>
                <Check className="size-3.5" />
              </Button>
            </div>
          )}

          {server && (
            <div className="flex items-center gap-1.5 truncate text-[11px] text-fg-subtle">
              <Server className="size-3 shrink-0" />
              <span className="truncate">{server.baseUrl}</span>
            </div>
          )}

          <div className="flex items-center gap-1.5">
            <Button
              variant="outline"
              size="sm"
              className="h-7 flex-1 gap-1.5 text-xs"
              disabled={!server}
              onClick={() => { if (server) addRoute(server.id); }}
            >
              <Plus className="size-3" /> Mock route
            </Button>
            <Button
              variant="outline"
              size="sm"
              className="h-7 flex-1 gap-1.5 text-xs"
              disabled={!server}
              onClick={() => { if (server) addRoute(server.id, newSqlRoute()); }}
            >
              <DatabaseZap className="size-3" /> SQL endpoint
            </Button>
          </div>
        </div>

        {/* Route list */}
        <div className="flex-1 overflow-y-auto">
          {!server || server.routes.length === 0 ? (
            <EmptyState icon={<FileJson />} title="No routes" description="Add one or import OpenAPI." className="py-12" />
          ) : (
            <div className="space-y-0.5 p-1.5">
            {server.routes.map((r) => (
              <button
                key={r.id}
                onClick={() => select(server.id, r.id)}
                className={cn(
                  "flex h-9 w-full items-center gap-2 rounded-md px-2 text-left text-xs transition-colors duration-200",
                  route?.id === r.id ? "bg-elev-3 text-foreground" : "text-muted-foreground hover:bg-elev-3",
                  !r.enabled && "opacity-40",
                )}
              >
                <MethodLabel method={r.method} className="w-12" />
                <span className="flex-1 truncate">{r.path}</span>
                {routeMode(r) === "sql" ? (
                  <DatabaseZap className="size-3 shrink-0 text-fg-subtle" />
                ) : (
                  <StatusPill status={httpStatusTone(r.status)} className="w-10 justify-center tabular-nums">{r.status}</StatusPill>
                )}
              </button>
            ))}
            </div>
          )}
        </div>
      </div>

      {/* ── Right: editor + preview ── */}
      <div className="min-w-0 flex-1 overflow-y-auto">
        {!route ? (
          <div className="flex h-full items-center justify-center">
            <EmptyState icon={<Server />} title="Select or create a route" />
          </div>
        ) : (
          <div className="@container w-full space-y-3 p-3 sm:p-4">
            {/* Route header */}
            <div className="flex items-start justify-between gap-4">
              <div className="flex-1 min-w-0 space-y-1">
                <div className="flex items-center gap-2 text-xs font-medium text-primary">
                  {isSql ? (
                    <><DatabaseZap className="size-3.5" /> SQL endpoint</>
                  ) : (
                    <><FileJson className="size-3.5" /> Mock route</>
                  )}
                </div>
                <Input
                  value={route.name}
                  onChange={(e) => patch({ name: e.target.value })}
                  placeholder="Route name"
                  className="h-9 border-0 bg-transparent px-0 text-base font-semibold text-foreground focus-visible:ring-0"
                />
              </div>
              <div className="flex shrink-0 items-center gap-2 pt-1">
                <label className="flex cursor-pointer select-none items-center gap-1.5 text-xs">
                  <input type="checkbox" checked={route.enabled} onChange={(e) => patch({ enabled: e.target.checked })} className="size-3.5 cursor-pointer rounded accent-primary" />
                  <StatusPill status={route.enabled ? "ok" : "neutral"}>{route.enabled ? "enabled" : "disabled"}</StatusPill>
                </label>
                <Button variant="ghost" size="icon" className="size-8 text-fg-subtle hover:text-error" onClick={() => { if (server) deleteRoute(server.id, route.id); }}>
                  <Trash2 className="size-4" />
                </Button>
              </div>
            </div>

            {/* Path + method */}
            <Panel className="[&>div]:space-y-4">
                <div className="flex items-center gap-2">
                  <DropdownMenu>
                    <DropdownMenuTrigger className={cn("inline-flex h-9 w-24 shrink-0 cursor-pointer items-center justify-between rounded-md border border-border bg-elev-3 px-3 text-xs font-medium outline-none transition-colors hover:border-border-strong", methodTextClass(route.method))}>
                      {route.method}<ChevronDown className="ml-1 size-3 text-fg-subtle" />
                    </DropdownMenuTrigger>
                    <DropdownMenuContent align="start" className="w-28">
                      {(isSql ? SQL_METHODS : HTTP_METHODS).map((m) => (
                        <DropdownMenuItem key={m} onClick={() => patch({ method: m })} className={cn("cursor-pointer text-xs font-medium", methodTextClass(m))}>{m}</DropdownMenuItem>
                      ))}
                    </DropdownMenuContent>
                  </DropdownMenu>
                  <Input
                    value={route.path}
                    onChange={(e) => patch({ path: e.target.value })}
                    className="h-9 flex-1 text-xs"
                    placeholder="/api/users/:id"
                    spellCheck={false}
                  />
                </div>
                <div className="flex items-center gap-2 rounded-md border border-border bg-elev-3 px-3 py-2">
                  {fullUrl ? (
                    <>
                      <span className="flex-1 truncate text-xs text-muted-foreground">{fullUrl}</span>
                      <button onClick={() => { navigator.clipboard.writeText(fullUrl); toast.success("URL copied"); }} className="shrink-0 text-fg-subtle transition-colors hover:text-foreground">
                        <Copy className="size-3.5" />
                      </button>
                    </>
                  ) : (
                    <span className="text-xs text-fg-subtle">Not deployed yet — deploy below to get a URL.</span>
                  )}
                </div>

                {/* Status + delay + content-type — canned responses only. */}
                {!isSql && (
                <div className="flex flex-wrap items-end gap-3">
                  <div className="space-y-1.5">
                    <span className="text-[11px] text-fg-subtle">Status</span>
                    <div className="flex items-center gap-1.5">
                      <Input type="number" value={route.status} onChange={(e) => patch({ status: Number(e.target.value) || 200 })} className="h-8 w-20 text-xs tabular-nums" />
                      <Select value={String(route.status)} onValueChange={(v) => patch({ status: Number(v) || 200 })}>
                        <SelectTrigger className="h-8 w-16 text-xs"><SelectValue /></SelectTrigger>
                        <SelectContent>
                          {STATUS_PRESETS.map((s) => (<SelectItem key={s} value={String(s)} className="text-xs tabular-nums">{s}</SelectItem>))}
                        </SelectContent>
                      </Select>
                    </div>
                  </div>
                  <div className="space-y-1.5">
                    <span className="text-[11px] text-fg-subtle">Delay (ms)</span>
                    <Input type="number" min={0} value={route.delayMs} onChange={(e) => patch({ delayMs: Math.max(0, Number(e.target.value) || 0) })} className="h-8 w-24 text-xs tabular-nums" />
                  </div>
                  <div className="min-w-[180px] flex-1 space-y-1.5">
                    <span className="text-[11px] text-fg-subtle">Content-Type</span>
                    <Input value={route.contentType ?? ""} onChange={(e) => patch({ contentType: e.target.value })} placeholder={routeContentType(route)} className="h-8 text-xs" spellCheck={false} />
                  </div>
                </div>
                )}
            </Panel>

            {isSql ? (
              <SqlRouteEditor route={route} patch={patch} />
            ) : (
              <>
            {/* What the route accepts */}
            <RequestInputsCard route={route} patch={patch} />

            {/* Response body */}
            <Panel title="Response body" meta="the payload type this route returns" className="[&>div:last-child]:space-y-3">
                <div className="flex flex-wrap gap-1.5">
                  {MOCK_BODY_TYPES.map((t) => (
                    <button
                      key={t.type}
                      onClick={() => patch({ bodyType: t.type })}
                      className={cn(
                        "rounded-md px-2 py-1 text-xs transition-colors duration-200",
                        route.bodyType === t.type ? "bg-elev-3 text-foreground" : "text-fg-subtle hover:text-foreground",
                      )}
                    >
                      {t.label}
                    </button>
                  ))}
                </div>

                {route.bodyType === "file" ? (
                  <FileBody route={route} onPick={handleFileBody} />
                ) : (
                  <Textarea
                    value={route.body}
                    onChange={(e) => patch({ body: e.target.value })}
                    className="min-h-[200px] font-mono text-xs leading-5 text-muted-foreground"
                    spellCheck={false}
                    placeholder={route.bodyType === "html" ? "<h1>Hello</h1>" : route.bodyType === "xml" ? "<root></root>" : route.bodyType === "json" ? '{ "ok": true }' : "response text"}
                  />
                )}

                {route.bodyType === "json" && <JsonValidity body={route.body} />}
            </Panel>

            {/* Response headers */}
            <Panel title="Response headers">
                <HeaderEditor headers={route.headers} onChange={(h) => patch({ headers: h })} />
            </Panel>

            {/* Preview */}
            <Preview route={route} />
              </>
            )}
          </div>
        )}
      </div>
      </div>
      </DiscoverFrame>
    </div>
  );
}

// ─── File body ────────────────────────────────────────────────────────────

function FileBody({ route, onPick }: { route: MockRoute; onPick: (e: React.ChangeEvent<HTMLInputElement>) => void }) {
  const ref = useRef<HTMLInputElement>(null);
  const sizeKb = route.body.startsWith("data:") ? Math.round((route.body.length * 0.75) / 1024) : 0;
  return (
    <div className="flex flex-col items-center gap-2 rounded-md border border-dashed border-border-strong p-6 text-center">
      <Upload className="size-6 text-fg-subtle" />
      {route.fileName ? (
        <p className="text-xs"><span className="font-medium text-foreground">{route.fileName}</span> <span className="tabular-nums text-fg-subtle">· ~{sizeKb} KB · {route.contentType}</span></p>
      ) : (
        <p className="text-xs text-muted-foreground">No file attached</p>
      )}
      <Button variant="outline" size="sm" className="h-7 gap-1.5 text-xs" onClick={() => ref.current?.click()}>
        <Upload className="size-3" /> {route.fileName ? "Replace file" : "Attach file"}
      </Button>
      <input ref={ref} type="file" className="hidden" onChange={onPick} />
    </div>
  );
}

// ─── JSON validity hint ───────────────────────────────────────────────────

function JsonValidity({ body }: { body: string }) {
  let ok = true;
  try { JSON.parse(body); } catch { ok = false; }
  if (!body.trim()) return null;
  return ok ? (
    <p className="flex items-center gap-1.5 text-xs text-ok"><Check className="size-3" /> Valid JSON</p>
  ) : (
    <p className="text-xs text-error">Invalid JSON — will be served as-is.</p>
  );
}

// ─── Header editor ────────────────────────────────────────────────────────

function HeaderEditor({ headers, onChange }: { headers: KeyValue[]; onChange: (h: KeyValue[]) => void }) {
  const update = (i: number, patch: Partial<KeyValue>) => onChange(headers.map((h, idx) => (idx === i ? { ...h, ...patch } : h)));
  const remove = (i: number) => onChange(headers.filter((_, idx) => idx !== i));
  const add = () => onChange([...headers, { key: "", value: "", enabled: true }]);
  return (
    <div className="space-y-2">
      {headers.length === 0 ? (
        <p className="text-xs text-fg-subtle">No custom headers</p>
      ) : (
        headers.map((h, i) => (
          <div key={i} className="group flex items-center gap-2">
            <input type="checkbox" checked={h.enabled} onChange={(e) => update(i, { enabled: e.target.checked })} className="size-3.5 shrink-0 rounded accent-primary" />
            <Input value={h.key} onChange={(e) => update(i, { key: e.target.value })} placeholder="Header" className="h-7 flex-1 text-xs" spellCheck={false} />
            <Input value={h.value} onChange={(e) => update(i, { value: e.target.value })} placeholder="Value" className="h-7 flex-1 text-xs" spellCheck={false} />
            <button onClick={() => remove(i)} className="shrink-0 text-fg-subtle opacity-0 transition-opacity hover:text-error hover:!opacity-100 group-hover:opacity-60"><Trash2 className="size-3.5" /></button>
          </div>
        ))
      )}
      <Button variant="ghost" size="sm" className="h-7 gap-1.5 text-xs" onClick={add}><Plus className="size-3" /> Add header</Button>
    </div>
  );
}

// ─── Preview ──────────────────────────────────────────────────────────────

function Preview({ route }: { route: MockRoute }) {
  const [open, setOpen] = useState(false);
  const [rendered, setRendered] = useState(false);

  const run = () => { setOpen(true); setRendered(false); setTimeout(() => setRendered(true), Math.min(route.delayMs, 2000)); };

  // The preview answers as the runtime would: declared example values are
  // substituted into the body, so a route that echoes its inputs is visible
  // here rather than only once it is called.
  const spec = routeRequest(route);
  const byIn = (where: "query" | "path" | "header" | "cookie") =>
    Object.fromEntries(spec.params.filter((p) => p.in === where).map((p) => [p.name, p.example]));
  const sampleUrl = (() => {
    const qs = spec.params
      .filter((p) => p.in === "query" && p.example)
      .map((p) => `${encodeURIComponent(p.name)}=${encodeURIComponent(p.example)}`)
      .join("&");
    const withPath = route.path.replace(/:([A-Za-z0-9_]+)/g, (m, name: string) => {
      const declared = spec.params.find((p) => p.in === "path" && p.name === name);
      return declared?.example || m;
    });
    return qs ? `${withPath}?${qs}` : withPath;
  })();

  const body = route.bodyType === "file" ? route.body : renderMockBody(route.body, {
    query: byIn("query"),
    path: byIn("path"),
    header: byIn("header"),
    cookie: byIn("cookie"),
    body: exampleBodyObject(spec),
    // the runtime's rawBody is whatever text was sent — for a JSON body, the JSON
    rawBody: spec.bodyType === "raw" || spec.bodyType === "xml" || spec.bodyType === "json" ? spec.example : "",
  }, route.bodyType === "json" ? "json" : undefined);

  let jsonPretty = body;
  if (route.bodyType === "json") { try { jsonPretty = JSON.stringify(JSON.parse(body), null, 2); } catch { /* keep raw */ } }

  return (
    <Panel>
        <div className="flex items-center justify-between gap-3 text-xs">
          <span className="flex items-center gap-2 font-medium text-foreground"><Eye className="size-4 text-fg-subtle" /> Preview</span>
          <Button size="sm" variant="outline" className="h-7 gap-1.5 text-xs" onClick={run}><Play className="size-3" /> Render response</Button>
        </div>
      {open && (
        <div className="mt-3 space-y-2">
          <div className="flex flex-wrap items-center gap-2 text-xs">
            <StatusPill status={httpStatusTone(route.status)} className="tabular-nums">{route.status}</StatusPill>
            <span className="text-[11px] text-fg-subtle">{routeContentType(route)}</span>
            {route.delayMs > 0 && <span className="text-[11px] tabular-nums text-fg-subtle">· {route.delayMs}ms delay</span>}
          </div>
          {sampleUrl !== route.path && (
            <p className="text-[11px] text-muted-foreground">
              {route.method} {sampleUrl}
            </p>
          )}
          {!rendered ? (
            <div className="flex h-24 items-center justify-center text-xs tabular-nums text-fg-subtle">Waiting {route.delayMs}ms…</div>
          ) : route.bodyType === "html" ? (
            <iframe title="preview" sandbox="" srcDoc={body} className="h-64 w-full rounded-md border border-border bg-white" />
          ) : route.bodyType === "file" ? (
            route.body.startsWith("data:") ? (
              <a href={route.body} download={route.fileName} className="inline-flex items-center gap-1.5 text-xs text-primary hover:underline"><Download className="size-3.5" /> Download {route.fileName}</a>
            ) : (
              <p className="text-xs text-fg-subtle">No file attached</p>
            )
          ) : (
            <pre className="max-h-64 overflow-x-auto whitespace-pre-wrap break-all rounded-md border border-border bg-card p-3 font-mono text-[11px] leading-5 text-muted-foreground">{jsonPretty}</pre>
          )}
        </div>
      )}
    </Panel>
  );
}
