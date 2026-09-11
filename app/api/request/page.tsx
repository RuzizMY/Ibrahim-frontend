"use client";

import { useState, useEffect, useCallback, useMemo, useRef } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { Textarea } from "@/components/ui/textarea";
import { ScrollArea } from "@/components/ui/scroll-area";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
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
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { useLayoutStore } from "@/lib/store";
import { useSendApiRequest, useApiCollections, usePutCollectionItems } from "@/hooks/api/useApiBuilder";
import { isApiError } from "@/lib/api";
import { toast } from "@/components/api/toast";
import {
  METHOD_BG,
  METHOD_COLOR,
  newApiRequest,
  type HttpMethod,
  type KeyValue,
  type MockResponse,
  type RequestBody,
  type RequestAuth,
} from "@/lib/api-collections";
import {
  BODY_MODES,
  HTTP_METHODS,
  isFormMode,
  jsonError,
  materializeBody,
  withContentType,
  matchIndices,
  readSendMode,
  resolveAuthVars,
  resolveSendMode,
  statusColor,
  statusDot,
  toMockResponse,
  humanSize,
  writeSendMode,
  type ResolvedSendMode,
  type SendMode,
} from "@/lib/api-send";
import {
  AuthEditor,
  BrowserBlockedNotice,
  FormBodyTable,
  HighlightVars,
  KVTable,
  ResponseBody,
  SearchBar,
  SendModeMenu,
} from "@/components/api/request-parts";
import type { CollectionItem as ApiItemDto } from "@/lib/api/endpoints/api-builder";
import { requestToApiItem, toItemAuth, upsertItem } from "@/lib/api-collections-map";
import {
  sendFromBrowser,
  BrowserSendError,
  isLocalHost,
  hostOf,
} from "@/lib/api-browser-send";
import {
  useVarStore,
  buildVarMap,
  resolveVars,
  referencedVars,
  applyExtractions,
  type ExtractRule,
  type VarScope,
} from "@/lib/api-variables";
import {
  ChevronDown,
  ChevronRight,
  ChevronsDownUp,
  ChevronsUpDown,
  Globe,
  Layers,
  Loader2,
  Plus,
  Save,
  Send,
  Trash2,
  AlignLeft,
  AlertCircle,
  CheckCircle2,
  Boxes,
  Variable as VariableIcon,
  Server,
  MonitorSmartphone,
  Info,
  Wand2,
} from "lucide-react";
import { cn } from "@/lib/utils";

// ─── Helpers ───────────────────────────────────────────────────────────────

/** Find the collection id that holds a given request item id. */
function findCollectionId(items: ApiItemDto[], reqId: string): boolean {
  for (const it of items) {
    if (it.id === reqId) return true;
    if (it.type === "folder" && findCollectionId(it.children, reqId)) return true;
  }
  return false;
}

// ─── Empty state ───────────────────────────────────────────────────────────

function EmptyState() {
  return (
    <div className="flex h-full items-center justify-center">
      <div className="text-center space-y-3">
        <div className="relative inline-block">
          <div className="h-16 w-16 rounded-2xl bg-muted/30 border border-border flex items-center justify-center mx-auto">
            <Globe className="h-7 w-7 text-muted-foreground/30" />
          </div>
        </div>
        <div>
          <p className="text-sm font-medium text-muted-foreground">No request selected</p>
          <p className="text-xs text-muted-foreground/50 mt-1">Pick a request from the API collection in the sidebar</p>
        </div>
      </div>
    </div>
  );
}

// ─── Page ─────────────────────────────────────────────────────────────────

export default function ApiRequestPage() {
  const { selectedApiRequest, setApiRequest } = useLayoutStore();
  const sendM = useSendApiRequest();
  const putItemsM = usePutCollectionItems();

  // Collections — to locate the owning collection (for collection-scoped vars + save).
  const { data: collectionsPage } = useApiCollections();
  const rawCollections = useMemo(() => collectionsPage?.items ?? [], [collectionsPage]);
  const collectionId = useMemo(() => {
    if (!selectedApiRequest) return undefined;
    return rawCollections.find((c) => findCollectionId(c.items, selectedApiRequest.id))?.id;
  }, [rawCollections, selectedApiRequest]);

  // Environments (client-side variable store).
  const environments = useVarStore((s) => s.environments);
  const activeEnvId = useVarStore((s) => s.activeEnvId);
  const setActiveEnv = useVarStore((s) => s.setActiveEnv);

  const [method, setMethod] = useState<HttpMethod>("GET");
  const [url, setUrl] = useState("");
  const [params, setParams] = useState<KeyValue[]>([]);
  const [headers, setHeaders] = useState<KeyValue[]>([]);
  const [body, setBody] = useState<RequestBody>({ mode: "none", content: "" });
  const [auth, setAuth] = useState<RequestAuth>({ type: "none" });
  const [extractRules, setExtractRules] = useState<ExtractRule[]>([]);

  const [reqTab, setReqTab] = useState("params");
  const [resTab, setResTab] = useState("body");
  const [resBodyMode, setResBodyMode] = useState<"pretty" | "raw">("pretty");
  const [resCollapsed, setResCollapsed] = useState(false);

  // Resizable split — request pane height as a % of the container.
  const splitRef = useRef<HTMLDivElement>(null);
  const [splitPct, setSplitPct] = useState(48);
  const dragging = useRef(false);

  const startDrag = useCallback((e: React.MouseEvent) => {
    e.preventDefault();
    dragging.current = true;
    const onMove = (ev: MouseEvent) => {
      if (!dragging.current || !splitRef.current) return;
      const rect = splitRef.current.getBoundingClientRect();
      const pct = ((ev.clientY - rect.top) / rect.height) * 100;
      setSplitPct(Math.min(85, Math.max(15, pct)));
    };
    const onUp = () => {
      dragging.current = false;
      document.body.style.userSelect = "";
      window.removeEventListener("mousemove", onMove);
      window.removeEventListener("mouseup", onUp);
    };
    document.body.style.userSelect = "none";
    window.addEventListener("mousemove", onMove);
    window.addEventListener("mouseup", onUp);
  }, []);

  // Find bars (Cmd/Ctrl+F). One per pane; the last-focused pane receives the shortcut.
  const lastPane = useRef<"body" | "response">("body");
  const bodyTextareaRef = useRef<HTMLTextAreaElement>(null);
  const bodySearchInputRef = useRef<HTMLInputElement>(null);
  const respSearchInputRef = useRef<HTMLInputElement>(null);
  const [bodySearch, setBodySearch] = useState({ open: false, query: "", active: 0 });
  const [respSearch, setRespSearch] = useState({ open: false, query: "", active: 0 });

  const [isSending, setIsSending] = useState(false);
  const [response, setResponse] = useState<MockResponse | null>(null);
  const [sendMode, setSendMode] = useState<SendMode>("auto");
  /** which mode the response on screen actually came from */
  const [sentVia, setSentVia] = useState<ResolvedSendMode | null>(null);
  /** cross-origin responses expose only the safelisted headers — the tab says so */
  const [partialHeaders, setPartialHeaders] = useState(false);
  /** a browser send the target answered but CORS hid — offers the server instead */
  const [corsBlockedHost, setCorsBlockedHost] = useState<string | null>(null);
  const [extracted, setExtracted] = useState<{ varName: string; scope: VarScope; value: string }[]>([]);

  const bodyMatches = useMemo(
    () => (bodySearch.open ? matchIndices(body.content, bodySearch.query) : []),
    [bodySearch.open, bodySearch.query, body.content]
  );
  const respMatches = useMemo(
    () => (respSearch.open ? matchIndices(response?.body ?? "", respSearch.query) : []),
    [respSearch.open, respSearch.query, response]
  );

  // Move selection to a body match inside the textarea (focus reveals native selection).
  const gotoBodyMatch = useCallback((active: number) => {
    const el = bodyTextareaRef.current;
    const start = bodyMatches[active];
    setBodySearch((s) => ({ ...s, active }));
    if (el && start != null) {
      el.focus();
      el.setSelectionRange(start, start + bodySearch.query.length);
    }
  }, [bodyMatches, bodySearch.query]);

  const stepBody = (dir: 1 | -1) => {
    if (!bodyMatches.length) return;
    gotoBodyMatch((bodySearch.active + dir + bodyMatches.length) % bodyMatches.length);
  };
  const stepResp = (dir: 1 | -1) => {
    if (!respMatches.length) return;
    setRespSearch((s) => ({ ...s, active: (s.active + dir + respMatches.length) % respMatches.length }));
  };

  // The mode is a workstation preference, not a property of the request: someone
  // testing against their laptop wants it to stay chosen across every request they
  // open, which is also why it is not saved into the collection.
  useEffect(() => {
    setSendMode(readSendMode());
  }, []);

  const changeSendMode = useCallback((mode: SendMode) => {
    setSendMode(mode);
    writeSendMode(mode);
  }, []);

  // Cmd/Ctrl+F opens the find bar for the pane the cursor last touched.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "f")) return;
      if (lastPane.current === "response") {
        if (!response) return;
        e.preventDefault();
        setResTab("body");
        setRespSearch((s) => ({ ...s, open: true }));
        requestAnimationFrame(() => respSearchInputRef.current?.select());
      } else {
        if (body.mode === "none") return;
        e.preventDefault();
        setBodySearch((s) => ({ ...s, open: true }));
        requestAnimationFrame(() => bodySearchInputRef.current?.select());
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [response, body.mode]);

  // Live variable map (recomputes when env/collection changes via subscription below).
  useVarStore((s) => s.globals);
  const varMap = buildVarMap(collectionId);

  // Pre-populate form when request changes
  useEffect(() => {
    if (!selectedApiRequest) return;
    setMethod(selectedApiRequest.method);
    setUrl(selectedApiRequest.url);
    setParams([...selectedApiRequest.params]);
    setHeaders([...selectedApiRequest.headers]);
    setBody({ ...selectedApiRequest.body });
    setAuth({ ...selectedApiRequest.auth });
    setExtractRules(selectedApiRequest.postResponse ? [...selectedApiRequest.postResponse] : []);
    setResponse(null);
    setExtracted([]);
    setReqTab("params");
  }, [selectedApiRequest]);

  /** Assemble the current editor state into an ApiRequest. */
  const buildRequest = useCallback(() => {
    if (!selectedApiRequest) return null;
    return newApiRequest({
      ...selectedApiRequest,
      id: selectedApiRequest.id,
      name: selectedApiRequest.name,
      method,
      url,
      params,
      headers,
      body,
      auth,
      postResponse: extractRules.filter((r) => r.varName && r.path),
    });
  }, [selectedApiRequest, method, url, params, headers, body, auth, extractRules]);

  /**
   * `forceMode` is the retry path: a browser send the target answered but CORS
   * hid can be re-run through the server without changing the workstation
   * preference, which is what the notice in the response pane offers.
   */
  const handleSend = useCallback(async (forceMode?: ResolvedSendMode) => {
    if (!selectedApiRequest) return;
    setIsSending(true);
    setResponse(null);
    setExtracted([]);
    setPartialHeaders(false);
    setCorsBlockedHost(null);

    const map = buildVarMap(collectionId);
    // Resolved here rather than from render state: the mode has to follow the URL
    // this send is really using, {{vars}} included.
    const finalUrl = resolveVars(url, map);
    const mode = forceMode ?? resolveSendMode(sendMode, finalUrl);
    setSentVia(mode);
    // Enabled params → overrides, with variables substituted.
    const paramOverrides: Record<string, string> = {};
    const resolvedQuery = params
      .filter((p) => p.enabled && p.key)
      .map((p) => {
        const value = resolveVars(p.value, map);
        paramOverrides[p.key] = value;
        return { name: p.key, value, enabled: true };
      });
    // A form body is assembled from its rows, and the Content-Type it implies —
    // a multipart boundary included — is added unless the request sets one.
    const materialized = materializeBody(body, (text) => resolveVars(text, map));
    const resolvedHeaders = withContentType(
      headers
        .filter((h) => h.enabled && h.key)
        .map((h) => ({ name: h.key, value: resolveVars(h.value, map), enabled: true })),
      materialized.contentType,
    );
    const resolvedBody = materialized.content;
    const resolvedAuth = toItemAuth(resolveAuthVars(auth, map));

    try {
      // Both paths return the same shape, so everything downstream — the viewer,
      // the timing, the post-response extraction — is written once.
      const res =
        mode === "browser"
          ? ((await sendFromBrowser({
              method,
              url: finalUrl,
              query: resolvedQuery,
              headers: resolvedHeaders,
              body: resolvedBody,
              bodyMode: body.mode,
              auth: resolveAuthVars(auth, map),
            })) as unknown as Record<string, unknown>)
          : ((await sendM.mutateAsync({
              id: selectedApiRequest.id,
              params: paramOverrides,
              variables: map,
              environmentId: activeEnvId ?? undefined,
              overrides: {
                method,
                url: finalUrl,
                headers: resolvedHeaders,
                query: resolvedQuery,
                body: resolvedBody,
                auth: resolvedAuth,
              },
            })) as Record<string, unknown>);
      setPartialHeaders(mode === "browser" && res.headersComplete !== true);
      const mock = toMockResponse(res);
      setResponse(mock);
      setResTab("body");
      // Post-response extraction → write into variable scopes.
      const applied = applyExtractions(extractRules, mock.body, collectionId);
      setExtracted(applied);
      if (applied.length) toast.success(`Saved ${applied.map((a) => `{{${a.varName}}}`).join(", ")}`);
    } catch (err) {
      const msg = isApiError(err) ? err.message : err instanceof Error ? err.message : "Request failed";
      // A browser failure is opaque by design (see describeSendFailure) — the hint
      // is the part that tells the user what to actually do, so it goes in the pane
      // rather than only in a toast that disappears.
      const hint = err instanceof BrowserSendError ? err.hint : null;
      if (err instanceof BrowserSendError && err.kind === "cors") setCorsBlockedHost(hostOf(finalUrl));
      setResponse({
        status: 0,
        statusText: mode === "browser" ? "Blocked by the browser" : "Network Error",
        time: 0,
        size: humanSize(msg),
        body: hint ? `${msg}\n\n${hint}` : msg,
        headers: [],
      });
      setResTab("body");
      toast.error(msg);
    } finally {
      setIsSending(false);
    }
  }, [selectedApiRequest, params, headers, body, auth, method, url, extractRules, collectionId, activeEnvId, sendM, sendMode]);

  const handleSave = useCallback(async () => {
    const req = buildRequest();
    if (!req || !collectionId) {
      toast.error("This request is not part of a saved collection");
      return;
    }
    const col = rawCollections.find((c) => c.id === collectionId);
    if (!col) return;
    try {
      const items = upsertItem(col.items, requestToApiItem(req));
      await putItemsM.mutateAsync({ id: collectionId, items });
      setApiRequest(req);
      toast.success("Request saved");
    } catch (err) {
      toast.error(isApiError(err) ? err.message : "Failed to save");
    }
  }, [buildRequest, collectionId, rawCollections, putItemsM, setApiRequest]);

  // KV helpers
  const mutateKV = (
    setter: React.Dispatch<React.SetStateAction<KeyValue[]>>,
    i: number,
    field: keyof KeyValue,
    value: string | boolean
  ) =>
    setter((prev) =>
      prev.map((row, idx) => (idx === i ? { ...row, [field]: value } : row))
    );
  const deleteKV = (setter: React.Dispatch<React.SetStateAction<KeyValue[]>>, i: number) =>
    setter((prev) => prev.filter((_, idx) => idx !== i));
  const addKV = (setter: React.Dispatch<React.SetStateAction<KeyValue[]>>) =>
    setter((prev) => [...prev, { key: "", value: "", enabled: true }]);

  if (!selectedApiRequest) return <EmptyState />;

  const activeParamCount = params.filter((p) => p.enabled && p.key).length;
  const activeHeaderCount = headers.filter((h) => h.enabled && h.key).length;
  const urlHasVars = referencedVars(url).length > 0;
  const resolvedUrl = resolveVars(url, varMap);
  const targetHost = hostOf(resolvedUrl);
  // the server proxy physically cannot reach these — offer the browser before the
  // SSRF guard answers with a 403 nobody asked for
  const targetIsLocal = !!targetHost && isLocalHost(targetHost);
  const effectiveMode = resolveSendMode(sendMode, resolvedUrl);
  const bodyJsonError = body.mode === "json" ? jsonError(body.content) : null;
  const bodyJsonValid = body.mode === "json" && body.content.trim().length > 0 && !bodyJsonError;

  return (
    <div className="flex flex-col h-full overflow-hidden">

      {/* ── Breadcrumb ── */}
      <div className="flex items-center gap-1.5 px-4 h-9 border-b border-border bg-card shrink-0 text-xs text-muted-foreground">
        <Globe className="h-3.5 w-3.5 shrink-0" />
        <span className="flex items-center gap-1">
          <Layers className="h-3 w-3 text-primary/60" />
          API
        </span>
        <ChevronRight className="h-3 w-3 shrink-0 text-muted-foreground/40" />
        <span className="text-foreground font-medium">{selectedApiRequest.name}</span>

        <div className="flex-1" />

        {/* Environment selector */}
        <VariableIcon className="h-3 w-3 shrink-0 text-primary/60" />
        <Select value={activeEnvId ?? "none"} onValueChange={(v) => setActiveEnv(v === "none" ? null : v)}>
          <SelectTrigger className="h-6 text-xs w-40 border-border/60">
            <SelectValue placeholder="No environment" />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="none" className="text-xs">No environment</SelectItem>
            {environments.map((e) => (
              <SelectItem key={e.id} value={e.id} className="text-xs">{e.name}</SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>

      {/* ── Request + Response split ── */}
      <div ref={splitRef} className="flex-1 min-h-0 flex flex-col overflow-hidden">

        {/* ── REQUEST PANE ── */}
        <div
          className={cn("flex flex-col", resCollapsed && "flex-1 min-h-0")}
          style={resCollapsed ? undefined : { height: `${splitPct}%` }}
        >
          {/* URL bar */}
          <div className="flex items-center gap-2 px-4 py-3 border-b border-border bg-card shrink-0">
            {/* Method selector */}
            <DropdownMenu>
              <DropdownMenuTrigger
                className={cn(
                  "inline-flex items-center justify-between h-9 w-24 px-3 rounded-md border text-xs font-mono font-bold shrink-0 cursor-pointer select-none transition-colors hover:opacity-80 outline-none focus-visible:ring-1 focus-visible:ring-ring",
                  METHOD_BG[method]
                )}
              >
                {method}
                <ChevronDown className="h-3 w-3 shrink-0 ml-1" />
              </DropdownMenuTrigger>
              <DropdownMenuContent align="start" className="w-28">
                {HTTP_METHODS.map((m) => (
                  <DropdownMenuItem
                    key={m}
                    onClick={() => setMethod(m)}
                    className={cn("font-mono font-bold text-xs cursor-pointer", METHOD_COLOR[m])}
                  >
                    {m}
                  </DropdownMenuItem>
                ))}
              </DropdownMenuContent>
            </DropdownMenu>

            {/* URL input */}
            <Input
              value={url}
              onChange={(e) => setUrl(e.target.value)}
              className="flex-1 h-9 font-mono text-xs bg-muted/30"
              placeholder="Enter URL — use {{base_url}} for variables"
              spellCheck={false}
            />

            {/* Where the call is made from. Not a request property — see SendMode. */}
            <SendModeMenu mode={sendMode} effective={effectiveMode} onChange={changeSendMode} />

            <Button variant="outline" size="sm" className="h-9 shrink-0 text-xs gap-1.5" onClick={handleSave} disabled={putItemsM.isPending}>
              {putItemsM.isPending ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Save className="h-3.5 w-3.5" />}
              Save
            </Button>

            <Button
              size="sm"
              className="h-9 shrink-0 text-xs gap-1.5 min-w-[80px]"
              onClick={() => handleSend()}
              disabled={isSending}
            >
              {isSending ? (
                <>
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  Sending
                </>
              ) : (
                <>
                  <Send className="h-3.5 w-3.5" />
                  Send
                </>
              )}
            </Button>
          </div>

          {/* Resolved URL preview */}
          {urlHasVars && (
            <div className="flex items-center gap-2 px-4 py-1.5 border-b border-border/50 bg-muted/10 text-[11px] font-mono shrink-0 overflow-x-auto">
              <span className="shrink-0"><HighlightVars text={url} map={varMap} /></span>
              <span className="text-muted-foreground/40 shrink-0">→</span>
              <span className="text-foreground/70 truncate">{resolveVars(url, varMap)}</span>
            </div>
          )}

          {/* Auto took a route the user did not pick. Saying which, and why, is the
              difference between a helpful default and a mysterious one. */}
          {sendMode === "auto" && targetIsLocal && (
            <div className="flex items-center gap-2 px-4 py-1.5 border-b border-border/50 bg-muted/10 text-[11px] text-muted-foreground shrink-0">
              <Wand2 className="h-3.5 w-3.5 shrink-0 text-amber-400/70" />
              <span className="min-w-0 truncate">
                <span className="font-mono text-foreground/70">{targetHost}</span> is on your machine, so this goes
                from your browser — the server cannot reach it. The target must return{" "}
                <code className="font-mono">Access-Control-Allow-Origin</code>.
              </span>
            </div>
          )}

          {/* The server is about to refuse this, and the reason is not the user's
              fault — say so before the send rather than after the 403. */}
          {targetIsLocal && sendMode === "server" && (
            <div className="flex items-center gap-2 px-4 py-1.5 border-b border-amber-500/25 bg-amber-500/10 text-[11px] text-amber-300 shrink-0">
              <AlertCircle className="h-3.5 w-3.5 shrink-0" />
              <span className="min-w-0 truncate">
                <span className="font-mono">{targetHost}</span> is on your machine — the server cannot reach it, and
                its SSRF guard refuses private addresses.
              </span>
              <button
                onClick={() => changeSendMode("auto")}
                className="ml-auto shrink-0 rounded border border-amber-500/40 px-2 py-0.5 font-medium hover:bg-amber-500/15"
              >
                Let it choose
              </button>
            </div>
          )}

          {sendMode === "browser" && (
            <div className="flex items-center gap-2 px-4 py-1.5 border-b border-border/50 bg-muted/10 text-[11px] text-muted-foreground shrink-0">
              <MonitorSmartphone className="h-3.5 w-3.5 shrink-0 text-amber-400/70" />
              <span className="min-w-0 truncate">
                Sent from this browser, so the target must return{" "}
                <code className="font-mono">Access-Control-Allow-Origin</code>. Cookies are not sent.
              </span>
            </div>
          )}

          {/* Request tabs */}
          <Tabs value={reqTab} onValueChange={setReqTab} className="flex-1 flex flex-col min-h-0 overflow-hidden">
            <div className="px-4 border-b border-border bg-muted/10 shrink-0">
              <TabsList className="h-9 bg-transparent p-0 gap-0">
                <TabsTrigger value="params" className="h-9 rounded-none border-b-2 border-transparent data-[state=active]:border-primary data-[state=active]:bg-transparent text-xs px-3">
                  Params
                  {activeParamCount > 0 && (
                    <Badge variant="secondary" className="ml-1.5 h-4 px-1 text-[9px]">{activeParamCount}</Badge>
                  )}
                </TabsTrigger>
                <TabsTrigger value="headers" className="h-9 rounded-none border-b-2 border-transparent data-[state=active]:border-primary data-[state=active]:bg-transparent text-xs px-3">
                  Headers
                  {activeHeaderCount > 0 && (
                    <Badge variant="secondary" className="ml-1.5 h-4 px-1 text-[9px]">{activeHeaderCount}</Badge>
                  )}
                </TabsTrigger>
                <TabsTrigger value="body" className="h-9 rounded-none border-b-2 border-transparent data-[state=active]:border-primary data-[state=active]:bg-transparent text-xs px-3">
                  Body
                </TabsTrigger>
                <TabsTrigger value="auth" className="h-9 rounded-none border-b-2 border-transparent data-[state=active]:border-primary data-[state=active]:bg-transparent text-xs px-3">
                  Auth
                  {auth.type !== "none" && <span className="ml-1.5 h-1.5 w-1.5 rounded-full bg-primary inline-block" />}
                </TabsTrigger>
                <TabsTrigger value="tests" className="h-9 rounded-none border-b-2 border-transparent data-[state=active]:border-primary data-[state=active]:bg-transparent text-xs px-3">
                  Tests
                  {extractRules.length > 0 && (
                    <Badge variant="secondary" className="ml-1.5 h-4 px-1 text-[9px]">{extractRules.length}</Badge>
                  )}
                </TabsTrigger>
              </TabsList>
            </div>

            <TabsContent value="params" className="flex-1 m-0 min-h-0 data-[state=active]:flex flex-col overflow-hidden">
              <KVTable
                rows={params}
                onChange={(i, f, v) => mutateKV(setParams, i, f, v)}
                onDelete={(i) => deleteKV(setParams, i)}
                onAdd={() => addKV(setParams)}
                placeholder="No query parameters"
              />
            </TabsContent>

            <TabsContent value="headers" className="flex-1 m-0 min-h-0 data-[state=active]:flex flex-col overflow-hidden">
              <KVTable
                rows={headers}
                onChange={(i, f, v) => mutateKV(setHeaders, i, f, v)}
                onDelete={(i) => deleteKV(setHeaders, i)}
                onAdd={() => addKV(setHeaders)}
                placeholder="No headers"
              />
            </TabsContent>

            <TabsContent value="body" className="relative flex-1 m-0 min-h-0 data-[state=active]:flex flex-col overflow-hidden">
              <div className="flex items-center gap-3 px-3 py-2 border-b border-border/50 bg-muted/10 shrink-0">
                <span className="text-xs text-muted-foreground">Body type:</span>
                {BODY_MODES.map(({ mode, label }) => (
                  <button
                    key={mode}
                    onClick={() => setBody((b) => ({ ...b, mode }))}
                    className={cn(
                      "text-xs px-2 py-0.5 rounded transition-colors",
                      body.mode === mode
                        ? "bg-primary/10 text-primary font-medium"
                        : "text-muted-foreground hover:text-foreground"
                    )}
                  >
                    {label}
                  </button>
                ))}
              </div>
              {body.mode === "none" ? (
                <div className="flex flex-col items-center justify-center flex-1 text-muted-foreground/40 text-xs gap-2">
                  <AlignLeft className="h-6 w-6" />
                  <span>This request has no body</span>
                </div>
              ) : isFormMode(body.mode) ? (
                <FormBodyTable body={body} onChange={setBody} />
              ) : (
                <>
                  {bodySearch.open && (
                    <SearchBar
                      query={bodySearch.query}
                      onQuery={(v) => setBodySearch((s) => ({ ...s, query: v, active: 0 }))}
                      count={bodyMatches.length}
                      active={bodySearch.active}
                      onPrev={() => stepBody(-1)}
                      onNext={() => stepBody(1)}
                      onClose={() => setBodySearch((s) => ({ ...s, open: false }))}
                      inputRef={bodySearchInputRef}
                    />
                  )}
                  <Textarea
                    ref={bodyTextareaRef}
                    onFocus={() => { lastPane.current = "body"; }}
                    value={body.content}
                    onChange={(e) => setBody((b) => ({ ...b, content: e.target.value }))}
                    placeholder={body.mode === "json" ? '{\n  "key": "{{value}}"\n}' : ""}
                    className={cn(
                      "flex-1 min-h-0 h-full overflow-auto field-sizing-fixed font-mono text-xs resize-none rounded-none border-0 bg-transparent focus-visible:ring-0 focus-visible:ring-offset-0 p-4",
                      bodyJsonError && "text-rose-300"
                    )}
                    spellCheck={false}
                  />
                  {body.mode === "json" && (bodyJsonError || bodyJsonValid) && (
                    <div
                      className={cn(
                        "flex items-center gap-2 px-4 py-1.5 border-t text-[11px] font-mono shrink-0",
                        bodyJsonError
                          ? "border-rose-500/25 bg-rose-500/10 text-rose-300"
                          : "border-emerald-500/20 bg-emerald-500/10 text-emerald-400"
                      )}
                    >
                      {bodyJsonError ? (
                        <>
                          <AlertCircle className="h-3.5 w-3.5 shrink-0" />
                          <span className="truncate">{bodyJsonError.message}</span>
                          {bodyJsonError.line > 0 && (
                            <span className="ml-auto shrink-0 text-rose-400/70">
                              Ln {bodyJsonError.line}, Col {bodyJsonError.col}
                            </span>
                          )}
                        </>
                      ) : (
                        <>
                          <CheckCircle2 className="h-3.5 w-3.5 shrink-0" />
                          <span>Valid JSON</span>
                        </>
                      )}
                    </div>
                  )}
                </>
              )}
            </TabsContent>

            <TabsContent value="auth" className="flex-1 m-0 min-h-0 data-[state=active]:flex flex-col overflow-hidden">
              <AuthEditor auth={auth} onChange={setAuth} />
            </TabsContent>

            <TabsContent value="tests" className="flex-1 m-0 min-h-0 data-[state=active]:flex flex-col overflow-hidden">
              <ExtractEditor rules={extractRules} onChange={setExtractRules} />
            </TabsContent>
          </Tabs>
        </div>

        {/* ── Drag handle ── */}
        {!resCollapsed && (
          <div
            onMouseDown={startDrag}
            className="group relative h-1.5 shrink-0 cursor-row-resize bg-border hover:bg-primary/40 transition-colors"
            title="Drag to resize"
          >
            <div className="absolute inset-x-0 -top-1 -bottom-1" />
          </div>
        )}

        {/* ── RESPONSE PANE ── */}
        <div
          onMouseDown={() => { lastPane.current = "response"; }}
          className={cn("flex flex-col overflow-hidden", resCollapsed ? "shrink-0" : "flex-1 min-h-0")}
        >
          {/* Response status bar */}
          <div className="flex items-center gap-3 px-4 h-10 border-b border-border bg-card shrink-0">
            <button
              onClick={() => setResCollapsed((c) => !c)}
              title={resCollapsed ? "Expand response" : "Collapse response"}
              className="text-muted-foreground hover:text-foreground transition-colors shrink-0"
            >
              {resCollapsed ? <ChevronsUpDown className="h-3.5 w-3.5" /> : <ChevronsDownUp className="h-3.5 w-3.5" />}
            </button>
            {isSending ? (
              <div className="flex items-center gap-2 text-xs text-muted-foreground">
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
                <span>Waiting for response…</span>
              </div>
            ) : response ? (
              <>
                <div className="flex items-center gap-2">
                  <div className={cn("h-2 w-2 rounded-full", statusDot(response.status))} />
                  <Badge
                    variant="outline"
                    className={cn("text-xs h-6 font-mono font-bold", statusColor(response.status))}
                  >
                    {response.status > 0 ? `${response.status} ${response.statusText}` : response.statusText}
                  </Badge>
                </div>
                <div className="flex items-center gap-3 text-xs text-muted-foreground">
                  {/* which path answered — the two have different reachability and
                      different header visibility, so the response is not the same
                      object depending on how it was fetched */}
                  {sentVia && (
                    <span
                      className="flex items-center gap-1"
                      title={sentVia === "browser" ? "Sent from this browser" : "Sent through the server proxy"}
                    >
                      {sentVia === "browser" ? (
                        <MonitorSmartphone className="h-3 w-3 text-amber-400/70" />
                      ) : (
                        <Server className="h-3 w-3" />
                      )}
                      {sentVia === "browser" ? "browser" : "server"}
                    </span>
                  )}
                  <span className="text-muted-foreground/30">|</span>
                  <span>
                    <span className="text-foreground font-medium">{response.time}</span> ms
                  </span>
                  <span className="text-muted-foreground/30">|</span>
                  <span>
                    <span className="text-foreground font-medium">{response.size}</span>
                  </span>
                </div>
                {extracted.length > 0 && (
                  <div className="flex items-center gap-1.5">
                    {extracted.map((e) => (
                      <Badge key={e.varName} variant="outline" className="h-5 text-[10px] font-mono border-primary/40 text-primary gap-1">
                        <VariableIcon className="h-2.5 w-2.5" />
                        {e.varName}
                      </Badge>
                    ))}
                  </div>
                )}
              </>
            ) : (
              <span className="text-xs text-muted-foreground/50">
                Click <kbd className="font-mono bg-muted px-1 py-0.5 rounded text-[10px]">Send</kbd> to get a response
              </span>
            )}
            <div className="flex-1" />
            {response && (
              <div className="flex items-center gap-1.5 text-xs text-muted-foreground">
                <button
                  onClick={() => setResBodyMode("pretty")}
                  className={cn("px-2 py-0.5 rounded", resBodyMode === "pretty" ? "bg-muted text-foreground" : "hover:text-foreground")}
                >
                  Pretty
                </button>
                <button
                  onClick={() => setResBodyMode("raw")}
                  className={cn("px-2 py-0.5 rounded", resBodyMode === "raw" ? "bg-muted text-foreground" : "hover:text-foreground")}
                >
                  Raw
                </button>
              </div>
            )}
          </div>

          {/* The target answered and the browser hid it — the server can read the
              same response, and this is the one place that says how. */}
          {!resCollapsed && corsBlockedHost && (
            <BrowserBlockedNotice host={corsBlockedHost} onSendFromServer={() => handleSend("server")} />
          )}

          {/* Response tabs */}
          {resCollapsed ? null : response ? (
            <Tabs value={resTab} onValueChange={setResTab} className="flex-1 flex flex-col min-h-0 overflow-hidden">
              <div className="px-4 border-b border-border bg-muted/10 shrink-0">
                <TabsList className="h-9 bg-transparent p-0 gap-0">
                  <TabsTrigger value="body" className="h-9 rounded-none border-b-2 border-transparent data-[state=active]:border-primary data-[state=active]:bg-transparent text-xs px-3">
                    Body
                  </TabsTrigger>
                  <TabsTrigger value="headers" className="h-9 rounded-none border-b-2 border-transparent data-[state=active]:border-primary data-[state=active]:bg-transparent text-xs px-3">
                    Headers
                    <Badge variant="secondary" className="ml-1.5 h-4 px-1 text-[9px]">{response.headers.length}</Badge>
                  </TabsTrigger>
                  <TabsTrigger value="cookies" className="h-9 rounded-none border-b-2 border-transparent data-[state=active]:border-primary data-[state=active]:bg-transparent text-xs px-3">
                    Cookies
                  </TabsTrigger>
                </TabsList>
              </div>

              <TabsContent value="body" className="relative flex-1 m-0 min-h-0 data-[state=active]:flex flex-col overflow-hidden bg-zinc-950">
                {respSearch.open && (
                  <SearchBar
                    query={respSearch.query}
                    onQuery={(v) => setRespSearch((s) => ({ ...s, query: v, active: 0 }))}
                    count={respMatches.length}
                    active={respSearch.active}
                    onPrev={() => stepResp(-1)}
                    onNext={() => stepResp(1)}
                    onClose={() => setRespSearch((s) => ({ ...s, open: false }))}
                    inputRef={respSearchInputRef}
                  />
                )}
                <ResponseBody
                  body={response.body}
                  mode={resBodyMode}
                  search={respSearch.open ? { query: respSearch.query, active: respSearch.active } : undefined}
                />
              </TabsContent>

              <TabsContent value="headers" className="flex-1 m-0 min-h-0 data-[state=active]:flex flex-col overflow-hidden">
                {/* A cross-origin response hands the page the safelisted headers and
                    whatever Access-Control-Expose-Headers names — not the real set.
                    Showing the subset silently would misreport the response. */}
                {partialHeaders && (
                  <div className="flex items-center gap-2 px-4 py-1.5 border-b border-border/50 bg-muted/10 text-[11px] text-muted-foreground shrink-0">
                    <Info className="h-3.5 w-3.5 shrink-0" />
                    <span>
                      Cross-origin response — the browser only exposes safelisted headers plus those named in{" "}
                      <code className="font-mono">Access-Control-Expose-Headers</code>. Send from the server to see all
                      of them.
                    </span>
                  </div>
                )}
                <ScrollArea className="flex-1">
                  <div className="divide-y divide-border/30">
                    {response.headers.map((h, i) => (
                      <div key={i} className="flex items-center gap-4 px-4 py-2.5 text-xs hover:bg-muted/30">
                        <span className="font-mono text-violet-300 w-56 shrink-0 truncate">{h.key}</span>
                        <span className="font-mono text-foreground/70">{h.value}</span>
                      </div>
                    ))}
                  </div>
                </ScrollArea>
              </TabsContent>

              <TabsContent value="cookies" className="flex-1 m-0 min-h-0 data-[state=active]:flex flex-col overflow-hidden">
                <div className="flex flex-col items-center justify-center flex-1 text-muted-foreground/40 text-xs gap-2">
                  <span>No cookies in this response</span>
                </div>
              </TabsContent>
            </Tabs>
          ) : (
            <div className="flex-1 flex flex-col items-center justify-center bg-zinc-950/40 text-muted-foreground/30 text-xs gap-2">
              {isSending ? (
                <Loader2 className="h-8 w-8 animate-spin opacity-30" />
              ) : (
                <>
                  <Send className="h-8 w-8 opacity-20" />
                  <span>Response will appear here</span>
                </>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

// ─── Post-response extraction editor ──────────────────────────────────────

const SCOPE_LABEL: Record<VarScope, string> = { environment: "Environment", collection: "Collection", global: "Global" };

function ExtractEditor({ rules, onChange }: { rules: ExtractRule[]; onChange: (r: ExtractRule[]) => void }) {
  const update = (i: number, patch: Partial<ExtractRule>) =>
    onChange(rules.map((r, idx) => (idx === i ? { ...r, ...patch } : r)));
  const remove = (i: number) => onChange(rules.filter((_, idx) => idx !== i));
  const add = () => onChange([...rules, { varName: "", scope: "environment", path: "" }]);

  return (
    <div className="flex flex-col h-full">
      <div className="px-4 py-2.5 border-b border-border/50 bg-muted/10 shrink-0">
        <p className="text-xs text-muted-foreground">
          After a response, save values into variables — e.g. path{" "}
          <code className="font-mono bg-muted px-1 rounded text-[11px]">data.access_token</code> into{" "}
          <code className="font-mono bg-muted px-1 rounded text-[11px]">{"{{access_token}}"}</code>. Later requests reuse it.
        </p>
      </div>
      <ScrollArea className="flex-1">
        {rules.length === 0 ? (
          <div className="flex flex-col items-center justify-center py-10 text-muted-foreground/40 text-xs gap-2">
            <Boxes className="h-6 w-6" />
            <span>No extraction rules</span>
          </div>
        ) : (
          <div className="p-3 space-y-2">
            {rules.map((r, i) => (
              <div key={i} className="flex items-center gap-2 group">
                <span className="text-muted-foreground text-xs font-mono shrink-0">{"{{"}</span>
                <Input
                  value={r.varName}
                  onChange={(e) => update(i, { varName: e.target.value })}
                  placeholder="access_token"
                  className="h-8 font-mono text-xs w-36"
                  spellCheck={false}
                />
                <span className="text-muted-foreground text-xs font-mono shrink-0">{"}}"}</span>
                <span className="text-muted-foreground text-xs shrink-0">←</span>
                <Input
                  value={r.path}
                  onChange={(e) => update(i, { path: e.target.value })}
                  placeholder="data.access_token"
                  className="h-8 font-mono text-xs flex-1"
                  spellCheck={false}
                />
                <Select value={r.scope} onValueChange={(v) => update(i, { scope: (v as VarScope) ?? "environment" })}>
                  <SelectTrigger className="h-8 text-xs w-32 shrink-0"><SelectValue /></SelectTrigger>
                  <SelectContent>
                    {(["environment", "collection", "global"] as VarScope[]).map((s) => (
                      <SelectItem key={s} value={s} className="text-xs">{SCOPE_LABEL[s]}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
                <button
                  onClick={() => remove(i)}
                  className="opacity-0 group-hover:opacity-60 hover:!opacity-100 text-muted-foreground hover:text-destructive shrink-0 transition-opacity"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </button>
              </div>
            ))}
          </div>
        )}
      </ScrollArea>
      <div className="p-2 border-t border-border/30 shrink-0">
        <Button variant="ghost" size="sm" className="h-7 text-xs gap-1.5" onClick={add}>
          <Plus className="h-3 w-3" />
          Add extraction rule
        </Button>
      </div>
    </div>
  );
}
