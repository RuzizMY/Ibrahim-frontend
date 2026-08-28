"use client";

import { useRef, useState } from "react";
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
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { toast } from "@/components/api/toast";
import {
  METHOD_BG,
  METHOD_COLOR,
  type HttpMethod,
  type KeyValue,
} from "@/lib/api-collections";
import {
  useMockStore,
  parseOpenApi,
  routeContentType,
  MOCK_BODY_TYPES,
  type MockRoute,
} from "@/lib/api-mock";
import { cn } from "@/lib/utils";
import {
  Check,
  ChevronDown,
  Copy,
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
const STATUS_PRESETS = [200, 201, 204, 400, 401, 403, 404, 500];

export default function MockServerPage() {
  const { servers, createServer, renameServer, deleteServer, addRoute, updateRoute, deleteRoute, importRoutes } =
    useMockStore();

  const [activeServerId, setActiveServerId] = useState("");
  const serverId = activeServerId || servers[0]?.id || "";
  const server = servers.find((s) => s.id === serverId);

  const [selectedRouteId, setSelectedRouteId] = useState<string | null>(null);
  const route = server?.routes.find((r) => r.id === selectedRouteId) ?? server?.routes[0] ?? null;

  const [renaming, setRenaming] = useState(false);
  const [serverName, setServerName] = useState("");
  const openApiRef = useRef<HTMLInputElement>(null);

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
      const id = importRoutes(parsed.name, parsed.routes);
      setActiveServerId(id);
      setSelectedRouteId(parsed.routes[0]?.id ?? null);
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

  const fullUrl = server && route ? `${server.baseUrl}${route.path}` : "";

  return (
    <div className="flex h-full overflow-hidden bg-background">

      {/* ── Left: servers + routes ── */}
      <div className="w-72 border-r border-border bg-card flex flex-col shrink-0">
        {/* Server bar */}
        <div className="p-3 border-b border-border space-y-2 shrink-0">
          <div className="flex items-center gap-2">
            <Select value={serverId} onValueChange={(v) => { setActiveServerId(v ?? ""); setSelectedRouteId(null); }}>
              <SelectTrigger className="h-8 text-xs flex-1"><SelectValue placeholder="Select a mock server" /></SelectTrigger>
              <SelectContent>
                {servers.map((s) => (
                  <SelectItem key={s.id} value={s.id} className="text-xs">{s.name}</SelectItem>
                ))}
              </SelectContent>
            </Select>
            <DropdownMenu>
              <DropdownMenuTrigger render={<Button variant="ghost" size="icon" className="h-8 w-8 shrink-0" />}>
                <MoreHorizontal className="h-4 w-4" />
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" className="w-44">
                <DropdownMenuItem className="text-xs cursor-pointer" onClick={() => { const id = createServer("New Mock Server"); setActiveServerId(id); setSelectedRouteId(null); }}>
                  <Plus className="h-3.5 w-3.5" /> New server
                </DropdownMenuItem>
                <DropdownMenuItem className="text-xs cursor-pointer" onClick={() => { if (server) { setServerName(server.name); setRenaming(true); } }}>
                  <Pencil className="h-3.5 w-3.5" /> Rename server
                </DropdownMenuItem>
                <DropdownMenuItem className="text-xs cursor-pointer" onClick={() => openApiRef.current?.click()}>
                  <Upload className="h-3.5 w-3.5" /> Import OpenAPI
                </DropdownMenuItem>
                <DropdownMenuSeparator />
                <DropdownMenuItem
                  className="text-xs cursor-pointer text-destructive"
                  onClick={() => { if (server && window.confirm(`Delete "${server.name}"?`)) { deleteServer(server.id); setActiveServerId(""); } }}
                >
                  <Trash2 className="h-3.5 w-3.5" /> Delete server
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
              <Button size="icon" variant="ghost" className="h-7 w-7" onClick={() => { renameServer(server.id, serverName.trim() || server.name); setRenaming(false); }}>
                <Check className="h-3.5 w-3.5" />
              </Button>
            </div>
          )}

          {server && (
            <div className="flex items-center gap-1.5 text-[10px] font-mono text-muted-foreground truncate">
              <Server className="h-3 w-3 shrink-0 text-primary/60" />
              <span className="truncate">{server.baseUrl}</span>
            </div>
          )}

          <Button
            variant="outline"
            size="sm"
            className="h-7 w-full text-xs gap-1.5"
            disabled={!server}
            onClick={() => { if (server) { const id = addRoute(server.id); setSelectedRouteId(id); } }}
          >
            <Plus className="h-3 w-3" /> New route
          </Button>
        </div>

        {/* Route list */}
        <div className="flex-1 overflow-y-auto">
          {!server || server.routes.length === 0 ? (
            <div className="flex flex-col items-center justify-center py-12 text-muted-foreground/40 text-xs gap-2 px-4 text-center">
              <FileJson className="h-6 w-6" />
              <span>No routes. Add one or import OpenAPI.</span>
            </div>
          ) : (
            server.routes.map((r) => (
              <button
                key={r.id}
                onClick={() => setSelectedRouteId(r.id)}
                className={cn(
                  "w-full flex items-center gap-2 px-3 py-2 text-xs border-b border-border/30 text-left",
                  route?.id === r.id ? "bg-primary/10" : "hover:bg-muted",
                  !r.enabled && "opacity-40",
                )}
              >
                <span className={cn("font-mono font-bold text-[9px] w-8 shrink-0", METHOD_COLOR[r.method])}>{r.method}</span>
                <span className="truncate flex-1 font-mono text-foreground/80">{r.path}</span>
                <Badge variant="outline" className="h-4 text-[9px] shrink-0 tabular-nums">{r.status}</Badge>
              </button>
            ))
          )}
        </div>
      </div>

      {/* ── Right: editor + preview ── */}
      <div className="flex-1 overflow-y-auto">
        {!route ? (
          <div className="flex h-full items-center justify-center text-muted-foreground/40 text-sm">
            Select or create a route
          </div>
        ) : (
          <div className="p-6 space-y-5 max-w-3xl">
            {/* Route header */}
            <div className="flex items-start justify-between gap-4">
              <div className="flex-1 min-w-0 space-y-1">
                <div className="flex items-center gap-2 text-xs text-muted-foreground">
                  <FileJson className="h-3.5 w-3.5 text-primary" /> Mock route
                </div>
                <Input
                  value={route.name}
                  onChange={(e) => patch({ name: e.target.value })}
                  placeholder="Route name"
                  className="h-9 text-base font-medium border-0 bg-transparent px-0 focus-visible:ring-0"
                />
              </div>
              <div className="flex items-center gap-2 shrink-0 pt-1">
                <label className="flex items-center gap-1.5 text-xs cursor-pointer select-none">
                  <input type="checkbox" checked={route.enabled} onChange={(e) => patch({ enabled: e.target.checked })} className="h-3.5 w-3.5 rounded accent-primary cursor-pointer" />
                  <span className={route.enabled ? "text-emerald-500" : "text-muted-foreground"}>{route.enabled ? "enabled" : "disabled"}</span>
                </label>
                <Button variant="ghost" size="icon" className="h-8 w-8 text-muted-foreground hover:text-destructive" onClick={() => { if (server) { deleteRoute(server.id, route.id); setSelectedRouteId(null); } }}>
                  <Trash2 className="h-4 w-4" />
                </Button>
              </div>
            </div>

            {/* Path + method */}
            <Card>
              <CardContent className="pt-6 space-y-4">
                <div className="flex items-center gap-2">
                  <DropdownMenu>
                    <DropdownMenuTrigger className={cn("inline-flex items-center justify-between h-9 w-24 px-3 rounded-md border text-xs font-mono font-bold shrink-0 cursor-pointer outline-none", METHOD_BG[route.method])}>
                      {route.method}<ChevronDown className="h-3 w-3 ml-1" />
                    </DropdownMenuTrigger>
                    <DropdownMenuContent align="start" className="w-28">
                      {HTTP_METHODS.map((m) => (
                        <DropdownMenuItem key={m} onClick={() => patch({ method: m })} className={cn("font-mono font-bold text-xs cursor-pointer", METHOD_COLOR[m])}>{m}</DropdownMenuItem>
                      ))}
                    </DropdownMenuContent>
                  </DropdownMenu>
                  <Input
                    value={route.path}
                    onChange={(e) => patch({ path: e.target.value })}
                    className="flex-1 h-9 font-mono text-xs bg-muted/30"
                    placeholder="/api/users/:id"
                    spellCheck={false}
                  />
                </div>
                <div className="flex items-center gap-2 rounded-md border border-border bg-muted/20 px-3 py-2">
                  <code className="font-mono text-xs text-foreground/70 flex-1 truncate">{fullUrl}</code>
                  <button onClick={() => { navigator.clipboard.writeText(fullUrl); toast.success("URL copied"); }} className="text-muted-foreground hover:text-foreground shrink-0">
                    <Copy className="h-3.5 w-3.5" />
                  </button>
                </div>

                {/* Status + delay + content-type */}
                <div className="flex items-end gap-3 flex-wrap">
                  <div className="space-y-1.5">
                    <span className="text-xs text-muted-foreground">Status</span>
                    <div className="flex items-center gap-1.5">
                      <Input type="number" value={route.status} onChange={(e) => patch({ status: Number(e.target.value) || 200 })} className="h-8 w-20 font-mono text-xs" />
                      <Select value={String(route.status)} onValueChange={(v) => patch({ status: Number(v) || 200 })}>
                        <SelectTrigger className="h-8 text-xs w-16"><SelectValue /></SelectTrigger>
                        <SelectContent>
                          {STATUS_PRESETS.map((s) => (<SelectItem key={s} value={String(s)} className="text-xs font-mono">{s}</SelectItem>))}
                        </SelectContent>
                      </Select>
                    </div>
                  </div>
                  <div className="space-y-1.5">
                    <span className="text-xs text-muted-foreground">Delay (ms)</span>
                    <Input type="number" min={0} value={route.delayMs} onChange={(e) => patch({ delayMs: Math.max(0, Number(e.target.value) || 0) })} className="h-8 w-24 font-mono text-xs" />
                  </div>
                  <div className="space-y-1.5 flex-1 min-w-[180px]">
                    <span className="text-xs text-muted-foreground">Content-Type</span>
                    <Input value={route.contentType ?? ""} onChange={(e) => patch({ contentType: e.target.value })} placeholder={routeContentType(route)} className="h-8 font-mono text-xs" spellCheck={false} />
                  </div>
                </div>
              </CardContent>
            </Card>

            {/* Response body */}
            <Card>
              <CardHeader>
                <CardTitle className="text-sm">Response body</CardTitle>
                <CardDescription className="text-xs">Choose the payload type this route returns.</CardDescription>
              </CardHeader>
              <CardContent className="space-y-3">
                <div className="flex gap-1.5 flex-wrap">
                  {MOCK_BODY_TYPES.map((t) => (
                    <button
                      key={t.type}
                      onClick={() => patch({ bodyType: t.type })}
                      className={cn(
                        "text-xs px-3 py-1.5 rounded border transition-colors",
                        route.bodyType === t.type ? "bg-primary/10 border-primary/30 text-primary font-medium" : "border-border text-muted-foreground hover:text-foreground",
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
                    className="font-mono text-xs min-h-[200px] bg-muted/30 text-foreground"
                    spellCheck={false}
                    placeholder={route.bodyType === "html" ? "<h1>Hello</h1>" : route.bodyType === "xml" ? "<root></root>" : route.bodyType === "json" ? '{ "ok": true }' : "response text"}
                  />
                )}

                {route.bodyType === "json" && <JsonValidity body={route.body} />}
              </CardContent>
            </Card>

            {/* Response headers */}
            <Card>
              <CardHeader><CardTitle className="text-sm">Response headers</CardTitle></CardHeader>
              <CardContent>
                <HeaderEditor headers={route.headers} onChange={(h) => patch({ headers: h })} />
              </CardContent>
            </Card>

            {/* Preview */}
            <Preview route={route} />
          </div>
        )}
      </div>
    </div>
  );
}

// ─── File body ────────────────────────────────────────────────────────────

function FileBody({ route, onPick }: { route: MockRoute; onPick: (e: React.ChangeEvent<HTMLInputElement>) => void }) {
  const ref = useRef<HTMLInputElement>(null);
  const sizeKb = route.body.startsWith("data:") ? Math.round((route.body.length * 0.75) / 1024) : 0;
  return (
    <div className="rounded-md border border-dashed border-border p-6 flex flex-col items-center gap-2 text-center">
      <Upload className="h-6 w-6 text-muted-foreground/50" />
      {route.fileName ? (
        <p className="text-xs"><span className="text-foreground font-medium">{route.fileName}</span> <span className="text-muted-foreground">· ~{sizeKb} KB · {route.contentType}</span></p>
      ) : (
        <p className="text-xs text-muted-foreground">No file attached</p>
      )}
      <Button variant="outline" size="sm" className="h-7 text-xs gap-1.5" onClick={() => ref.current?.click()}>
        <Upload className="h-3 w-3" /> {route.fileName ? "Replace file" : "Attach file"}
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
    <p className="text-xs text-emerald-500 flex items-center gap-1.5"><Check className="h-3 w-3" /> Valid JSON</p>
  ) : (
    <p className="text-xs text-destructive">Invalid JSON — will be served as-is.</p>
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
        <p className="text-xs text-muted-foreground/50">No custom headers</p>
      ) : (
        headers.map((h, i) => (
          <div key={i} className="flex items-center gap-2 group">
            <input type="checkbox" checked={h.enabled} onChange={(e) => update(i, { enabled: e.target.checked })} className="h-3.5 w-3.5 rounded accent-primary shrink-0" />
            <Input value={h.key} onChange={(e) => update(i, { key: e.target.value })} placeholder="Header" className="h-7 font-mono text-xs flex-1" spellCheck={false} />
            <Input value={h.value} onChange={(e) => update(i, { value: e.target.value })} placeholder="Value" className="h-7 font-mono text-xs flex-1" spellCheck={false} />
            <button onClick={() => remove(i)} className="opacity-0 group-hover:opacity-60 hover:!opacity-100 text-muted-foreground hover:text-destructive shrink-0"><Trash2 className="h-3.5 w-3.5" /></button>
          </div>
        ))
      )}
      <Button variant="ghost" size="sm" className="h-7 text-xs gap-1.5" onClick={add}><Plus className="h-3 w-3" /> Add header</Button>
    </div>
  );
}

// ─── Preview ──────────────────────────────────────────────────────────────

function Preview({ route }: { route: MockRoute }) {
  const [open, setOpen] = useState(false);
  const [rendered, setRendered] = useState(false);

  const run = () => { setOpen(true); setRendered(false); setTimeout(() => setRendered(true), Math.min(route.delayMs, 2000)); };

  let jsonPretty = route.body;
  if (route.bodyType === "json") { try { jsonPretty = JSON.stringify(JSON.parse(route.body), null, 2); } catch { /* keep raw */ } }

  return (
    <Card>
      <CardHeader>
        <div className="flex items-center justify-between">
          <CardTitle className="text-sm flex items-center gap-2"><Eye className="h-4 w-4 text-primary" /> Preview</CardTitle>
          <Button size="sm" variant="outline" className="h-7 text-xs gap-1.5" onClick={run}><Play className="h-3 w-3" /> Render response</Button>
        </div>
      </CardHeader>
      {open && (
        <CardContent className="space-y-2">
          <div className="flex items-center gap-2 text-xs">
            <Badge variant="outline" className="h-5 font-mono tabular-nums border-emerald-500/40 text-emerald-400">{route.status}</Badge>
            <span className="font-mono text-muted-foreground">{routeContentType(route)}</span>
            {route.delayMs > 0 && <span className="text-muted-foreground/60">· {route.delayMs}ms delay</span>}
          </div>
          {!rendered ? (
            <div className="h-24 flex items-center justify-center text-muted-foreground/50 text-xs">Waiting {route.delayMs}ms…</div>
          ) : route.bodyType === "html" ? (
            <iframe title="preview" sandbox="" srcDoc={route.body} className="w-full h-64 rounded-md border border-border bg-white" />
          ) : route.bodyType === "file" ? (
            route.body.startsWith("data:") ? (
              <a href={route.body} download={route.fileName} className="inline-flex items-center gap-1.5 text-xs text-primary hover:underline"><Download className="h-3.5 w-3.5" /> Download {route.fileName}</a>
            ) : (
              <p className="text-xs text-muted-foreground/50">No file attached</p>
            )
          ) : (
            <pre className="rounded-md border border-border/60 bg-muted/30 p-3 font-mono text-[11px] text-foreground overflow-x-auto max-h-64 whitespace-pre-wrap break-all">{jsonPretty}</pre>
          )}
        </CardContent>
      )}
    </Card>
  );
}
