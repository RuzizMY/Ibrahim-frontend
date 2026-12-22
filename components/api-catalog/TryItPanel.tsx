"use client";

// "Try it" (PLAN_4 §1): the documented operation, sent for real.
//
// It is deliberately the SAME console as `/api/request` — the URL bar, the
// Params / Headers / Body / Auth tabs, the send-mode picker, the response pane —
// built from the shared pieces in `components/api/request-parts.tsx`. A reader
// who tries an operation here and then saves it to a collection must not have to
// learn a second editor; the only differences are the ones the catalog earns:
// the fields arrive already filled in from the specification, path parameters get
// their own tab because a spec writes them as `{id}` rather than as query
// parameters, and nothing is stored until somebody asks for it.
//
// Both send paths are the shipped ones: the server proxy (behind the SSRF guard,
// now over `POST /api-requests/send`, which needs no saved request) and the
// browser (for an API running on the reader's own machine).

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { StatusDot, StatusPill } from "@/components/ops";
import { MethodChip, httpStatusTone } from "@/components/api/method";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { ScrollArea } from "@/components/ui/scroll-area";
import { Textarea } from "@/components/ui/textarea";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { toast } from "@/components/api/toast";
import {
  AuthEditor,
  BrowserBlockedNotice,
  FormBodyTable,
  KVTable,
  ResponseBody,
  SendModeMenu,
} from "@/components/api/request-parts";
import { AddToCollectionDialog } from "@/components/api-catalog/AddToCollectionDialog";
import { useSendAdhocRequest } from "@/hooks/api/useApiBuilder";
import { isApiError } from "@/lib/api";
import { BrowserSendError, hostOf, sendFromBrowser } from "@/lib/api-browser-send";
import { toItemAuth } from "@/lib/api-collections-map";
import { buildVarMap, resolveVars, useVarStore } from "@/lib/api-variables";
import {
  BODY_MODES,
  humanSize,
  isFormMode,
  jsonError,
  materializeBody,
  withContentType,
  readSendMode,
  resolveAuthVars,
  resolveSendMode,
  toMockResponse,
  writeSendMode,
  type ResolvedSendMode,
  type SendMode,
} from "@/lib/api-send";
import {
  curlSnippet,
  fetchSnippet,
  paramsIn,
  type RequestDraft,
} from "@/lib/api-catalog";
import {
  endpointName,
  endpointToItem,
  fillPath,
  isEditableMethod,
  joinUrl,
  seedAuth,
  seedBody,
  seedHeaders,
  seedPathValues,
  seedQuery,
} from "@/lib/api-catalog-request";
import type { CatalogEndpoint, CatalogSchema } from "@/lib/api/endpoints/api-catalog";
import type { KeyValue, MockResponse, RequestAuth, RequestBody } from "@/lib/api-collections";
import { cn } from "@/lib/utils";
import {
  AlertCircle,
  AlignLeft,
  Check,
  CheckCircle2,
  Copy,
  Info,
  Loader2,
  MonitorSmartphone,
  Plus,
  Send,
  Server,
} from "lucide-react";

const CUSTOM = "__custom__";

interface Props {
  endpoint: CatalogEndpoint;
  schemas: CatalogSchema[];
  /** Servers declared by the operation, else by the revision. */
  servers: string[];
  /** The revision's `components.securitySchemes`, used to seed the auth block. */
  securitySchemes: Record<string, unknown>;
  apiName: string;
}

export function TryItPanel({ endpoint, schemas, servers, securitySchemes, apiName }: Props) {
  const sendAdhoc = useSendAdhocRequest();

  // The variable map is read live so a {{token}} saved by another request — the
  // request tool writes those — resolves here too.
  useVarStore((s) => s.globals);
  useVarStore((s) => s.environments);
  useVarStore((s) => s.activeEnvId);
  const varMap = buildVarMap();

  const [serverChoice, setServerChoice] = useState(servers[0] ?? CUSTOM);
  const [customServer, setCustomServer] = useState("");
  const [pathValues, setPathValues] = useState<Record<string, string>>({});
  const [query, setQuery] = useState<KeyValue[]>([]);
  const [headers, setHeaders] = useState<KeyValue[]>([]);
  const [body, setBody] = useState<RequestBody>({ mode: "none", content: "" });
  const [auth, setAuth] = useState<RequestAuth>({ type: "none" });

  const [tab, setTab] = useState("params");
  const [sendMode, setSendMode] = useState<SendMode>("auto");
  const [isSending, setIsSending] = useState(false);
  const [response, setResponse] = useState<MockResponse | null>(null);
  const [sentVia, setSentVia] = useState<ResolvedSendMode | null>(null);
  const [partialHeaders, setPartialHeaders] = useState(false);
  /** a browser send the target answered but CORS hid — offers the server instead */
  const [corsBlockedHost, setCorsBlockedHost] = useState<string | null>(null);
  const [resTab, setResTab] = useState("body");
  const [resBodyMode, setResBodyMode] = useState<"pretty" | "raw">("pretty");
  const [saveOpen, setSaveOpen] = useState(false);

  const security = useMemo(() => seedAuth(endpoint, securitySchemes), [endpoint, securitySchemes]);

  // Seed from the specification when the SUBJECT changes, and only then: a
  // background refetch hands this component new `schemas`/`servers` arrays, and
  // re-seeding on those would throw away the id and the token somebody just typed.
  const seededFor = useRef<string | null>(null);
  useEffect(() => {
    if (seededFor.current === endpoint.id) return;
    seededFor.current = endpoint.id;
    setPathValues(seedPathValues(endpoint));
    setQuery(seedQuery(endpoint));
    setHeaders(seedHeaders(endpoint));
    setBody(seedBody(endpoint, schemas));
    setAuth(security.auth);
    setResponse(null);
    setSentVia(null);
    setPartialHeaders(false);
    setCorsBlockedHost(null);
    setTab(paramsIn(endpoint, "path").length > 0 ? "path" : "params");
  }, [endpoint, schemas, security]);

  // Same rule for the server: follow the revision when its list actually changes,
  // not every time the query object is replaced by an identical one.
  const serverKey = servers.join("|");
  const serversSeededFor = useRef(serverKey);
  useEffect(() => {
    if (serversSeededFor.current === serverKey) return;
    serversSeededFor.current = serverKey;
    setServerChoice(servers[0] ?? CUSTOM);
  }, [serverKey, servers]);

  // Where a send is sent from is a workstation preference shared with the request
  // tool, not a property of the operation — same key, so choosing once is enough.
  useEffect(() => {
    setSendMode(readSendMode());
  }, []);

  const changeSendMode = useCallback((mode: SendMode) => {
    setSendMode(mode);
    writeSendMode(mode);
  }, []);

  const server = serverChoice === CUSTOM ? customServer : serverChoice;
  const filledPath = fillPath(endpoint.path, pathValues);
  const url = server ? joinUrl(server, filledPath) : filledPath;
  const resolvedUrl = resolveVars(url, varMap);
  const effectiveMode = resolveSendMode(sendMode, resolvedUrl);
  const bodyJsonError = body.mode === "json" ? jsonError(body.content) : null;
  const bodyJsonValid = body.mode === "json" && body.content.trim().length > 0 && !bodyJsonError;

  const pathParams = paramsIn(endpoint, "path");
  const missingPath = pathParams.filter((p) => !pathValues[p.name]?.trim()).map((p) => p.name);
  const activeQuery = query.filter((q) => q.enabled && q.key).length;
  const activeHeaders = headers.filter((h) => h.enabled && h.key).length;

  /** The request as it stands, for the curl/fetch snippets and for saving. */
  const draft: RequestDraft = useMemo(() => {
    const search = query
      .filter((q) => q.enabled && q.key)
      .map((q) => `${encodeURIComponent(q.key)}=${encodeURIComponent(q.value)}`)
      .join("&");
    const map: Record<string, string> = {};
    for (const h of headers) if (h.enabled && h.key) map[h.key] = h.value;
    applyAuthToSnippet(auth, map);
    const materialized = materializeBody(body, (text) => text);
    if (materialized.contentType && !Object.keys(map).some((k) => k.toLowerCase() === "content-type")) {
      map["Content-Type"] = materialized.contentType;
    }
    return {
      method: endpoint.method,
      url: `${url}${search ? `?${search}` : ""}`,
      headers: map,
      body: materialized.content ?? null,
    };
  }, [auth, body, endpoint.method, headers, query, url]);

  /** `forceMode` is the "send it from the server instead" retry — see BrowserBlockedNotice. */
  const handleSend = useCallback(async (forceMode?: ResolvedSendMode) => {
    setIsSending(true);
    setResponse(null);
    setPartialHeaders(false);
    setCorsBlockedHost(null);

    const map = buildVarMap();
    const finalUrl = resolveVars(server ? joinUrl(server, fillPath(endpoint.path, pathValues)) : "", map);
    const mode = forceMode ?? resolveSendMode(sendMode, finalUrl);
    setSentVia(mode);

    const resolvedQuery = query
      .filter((q) => q.enabled && q.key)
      .map((q) => ({ name: q.key, value: resolveVars(q.value, map), enabled: true }));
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
    const resolvedAuth = resolveAuthVars(auth, map);

    try {
      const res =
        mode === "browser"
          ? ((await sendFromBrowser({
              method: endpoint.method,
              url: finalUrl,
              query: resolvedQuery,
              headers: resolvedHeaders,
              body: resolvedBody,
              bodyMode: body.mode,
              auth: resolvedAuth,
            })) as unknown as Record<string, unknown>)
          : ((await sendAdhoc.mutateAsync({
              method: endpoint.method,
              url: finalUrl,
              headers: resolvedHeaders,
              query: resolvedQuery,
              body: resolvedBody,
              auth: toItemAuth(resolvedAuth),
            })) as unknown as Record<string, unknown>);
      setPartialHeaders(mode === "browser" && res.headersComplete !== true);
      setResponse(toMockResponse(res));
      setResTab("body");
    } catch (err) {
      const msg = isApiError(err) ? err.message : err instanceof Error ? err.message : "Request failed";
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
  }, [auth, body, endpoint.method, endpoint.path, headers, pathValues, query, sendAdhoc, sendMode, server]);

  // What "Add to collection" saves is what is on screen right now, not the
  // untouched specification — a reader who filled in an id and a token means to
  // keep them.
  const savedItems = useMemo(
    () =>
      server
        ? [
            endpointToItem(endpoint, {
              baseUrl: server,
              overrides: { path: filledPath, query, headers, body, auth },
              schemas,
              securitySchemes,
            }),
          ]
        : [],
    [auth, body, endpoint, filledPath, headers, query, schemas, securitySchemes, server],
  );

  const mutateKV = (
    setter: React.Dispatch<React.SetStateAction<KeyValue[]>>,
    i: number,
    field: keyof KeyValue,
    value: string | boolean,
  ) => setter((prev) => prev.map((row, idx) => (idx === i ? { ...row, [field]: value } : row)));
  const deleteKV = (setter: React.Dispatch<React.SetStateAction<KeyValue[]>>, i: number) =>
    setter((prev) => prev.filter((_, idx) => idx !== i));
  const addKV = (setter: React.Dispatch<React.SetStateAction<KeyValue[]>>) =>
    setter((prev) => [...prev, { key: "", value: "", enabled: true }]);

  const specKeys = useMemo(
    () => ({
      query: new Set(paramsIn(endpoint, "query").map((p) => p.name)),
      header: new Set(paramsIn(endpoint, "header").map((p) => p.name)),
    }),
    [endpoint],
  );

  return (
    <div className="space-y-4">
      {/* ---- target ---- */}
      <div className="space-y-2">
        <div className="flex flex-wrap items-center gap-2">
          <MethodChip method={endpoint.method} className="h-9 w-20 rounded-md" />

          {servers.length > 0 && (
            <Select value={serverChoice} onValueChange={(v) => setServerChoice(v ?? servers[0] ?? CUSTOM)}>
              <SelectTrigger className="h-9 w-64 max-w-full text-xs">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {servers.map((s) => (
                  <SelectItem key={s} value={s} className="text-xs">
                    {s}
                  </SelectItem>
                ))}
                <SelectItem value={CUSTOM} className="text-xs">
                  Another server…
                </SelectItem>
              </SelectContent>
            </Select>
          )}

          {(serverChoice === CUSTOM || servers.length === 0) && (
            <Input
              value={customServer}
              onChange={(e) => setCustomServer(e.target.value)}
              placeholder="https://api.example.com or {{base_url}}"
              className="h-9 w-72 max-w-full text-xs"
              spellCheck={false}
            />
          )}

          <SendModeMenu mode={sendMode} effective={effectiveMode} onChange={changeSendMode} />

          <Button size="sm" className="h-9 min-w-[80px] gap-1.5" onClick={() => handleSend()} disabled={isSending || !server}>
            {isSending ? <Loader2 className="size-3.5 animate-spin" /> : <Send className="size-3.5" />}
            Send
          </Button>

          <Button
            variant="outline"
            size="sm"
            className="h-9 gap-1.5"
            onClick={() => setSaveOpen(true)}
            disabled={!server || !isEditableMethod(endpoint.method)}
            title={
              isEditableMethod(endpoint.method)
                ? "Save this as a request in a collection"
                : `${endpoint.method} can be sent here, but the request tool only stores GET, POST, PUT, PATCH and DELETE`
            }
          >
            <Plus className="size-3.5" />
            Add to collection
          </Button>
        </div>

        {/* The full URL, as it will actually leave — a template segment nobody filled
            in stays visible as {name} rather than being silently sent. */}
        <p className="break-all rounded-md border border-border bg-elev-2 px-3 py-2 text-xs text-foreground">
          {resolvedUrl || "Pick a server to send against."}
        </p>

        {!server && (
          <p className="text-xs text-fg-subtle">
            This revision declares no server, so there is nothing to send against — type one above.
          </p>
        )}
        {missingPath.length > 0 && (
          <div className="flex items-center gap-2 rounded-md bg-warn/12 px-3 py-2 text-[11px] text-warn">
            <AlertCircle className="size-3.5 shrink-0" />
            <span>
              {missingPath.length === 1 ? "Path parameter" : "Path parameters"}{" "}
              <span>{missingPath.join(", ")}</span> still need a value.
            </span>
          </div>
        )}
      </div>

      {/* ---- request ---- */}
      <div className="overflow-hidden rounded-lg border border-border bg-card">
        <Tabs value={tab} className="gap-0" onValueChange={(v) => setTab(v ?? "params")}>
          <div className="border-b border-border px-3 py-2">
            <TabsList className="group-data-horizontal/tabs:h-8">
              {pathParams.length > 0 && (
                <TabsTrigger value="path" className="flex-none px-2.5 text-xs">
                  Path
                  <span className="text-[11px] tabular-nums text-fg-subtle">{pathParams.length}</span>
                </TabsTrigger>
              )}
              <TabsTrigger value="params" className="flex-none px-2.5 text-xs">
                Params
                {activeQuery > 0 && <span className="text-[11px] tabular-nums text-fg-subtle">{activeQuery}</span>}
              </TabsTrigger>
              <TabsTrigger value="headers" className="flex-none px-2.5 text-xs">
                Headers
                {activeHeaders > 0 && <span className="text-[11px] tabular-nums text-fg-subtle">{activeHeaders}</span>}
              </TabsTrigger>
              <TabsTrigger value="body" className="flex-none px-2.5 text-xs">
                Body
              </TabsTrigger>
              <TabsTrigger value="auth" className="flex-none px-2.5 text-xs">
                Auth
                {auth.type !== "none" && <span className="ml-1.5 inline-block size-1.5 rounded-full bg-primary" />}
              </TabsTrigger>
              <TabsTrigger value="code" className="flex-none px-2.5 text-xs">
                Code
              </TabsTrigger>
            </TabsList>
          </div>

          {pathParams.length > 0 && (
            <TabsContent value="path" className="m-0 h-[26rem] shrink-0 grow-0 basis-auto">
              <ScrollArea className="h-full">
                <div className="grid gap-3 p-3 sm:grid-cols-2">
                  {pathParams.map((p) => (
                    <div key={p.name} className="space-y-1.5">
                      <Label className="text-xs text-foreground">
                        {p.name}
                        {p.required && <span className="ml-1 text-error">*</span>}
                      </Label>
                      <Input
                        value={pathValues[p.name] ?? ""}
                        onChange={(e) => setPathValues((prev) => ({ ...prev, [p.name]: e.target.value }))}
                        placeholder={p.description ?? "value"}
                        className="h-8 text-xs"
                        spellCheck={false}
                      />
                    </div>
                  ))}
                </div>
              </ScrollArea>
            </TabsContent>
          )}

          <TabsContent value="params" className="m-0 h-[26rem] shrink-0 grow-0 basis-auto">
            <KVTable
              rows={query}
              onChange={(i, f, v) => mutateKV(setQuery, i, f, v)}
              onDelete={(i) => deleteKV(setQuery, i)}
              onAdd={() => addKV(setQuery)}
              placeholder="This operation documents no query parameters"
              lockedKeys={specKeys.query}
            />
          </TabsContent>

          <TabsContent value="headers" className="m-0 h-[26rem] shrink-0 grow-0 basis-auto">
            <KVTable
              rows={headers}
              onChange={(i, f, v) => mutateKV(setHeaders, i, f, v)}
              onDelete={(i) => deleteKV(setHeaders, i)}
              onAdd={() => addKV(setHeaders)}
              placeholder="No headers"
              lockedKeys={specKeys.header}
            />
          </TabsContent>

          <TabsContent value="body" className="m-0 flex h-[26rem] shrink-0 grow-0 basis-auto flex-col">
            <div className="flex shrink-0 items-center gap-1.5 border-b border-border bg-elev-2 px-3 py-2">
              <span className="mr-1 text-[11px] text-fg-subtle">Body type</span>
              {BODY_MODES.map(({ mode, label }) => (
                <button
                  key={mode}
                  onClick={() => setBody((b) => ({ ...b, mode }))}
                  className={cn(
                    "rounded-md px-2 py-1 text-xs transition-colors duration-200",
                    body.mode === mode ? "bg-elev-3 text-foreground" : "text-fg-subtle hover:text-foreground",
                  )}
                >
                  {label}
                </button>
              ))}
              {endpoint.requestBody[0] && (
                <span className="ml-auto text-[11px] text-fg-subtle">
                  {endpoint.requestBody[0].contentType}
                </span>
              )}
            </div>
            {body.mode === "none" ? (
              <div className="flex flex-1 flex-col items-center justify-center gap-2 text-xs text-fg-subtle">
                <AlignLeft className="size-6" />
                <span>
                  {endpoint.requestBody.length > 0
                    ? "Pick a body type to send the documented payload"
                    : "This operation takes no body"}
                </span>
              </div>
            ) : isFormMode(body.mode) ? (
              <FormBodyTable body={body} onChange={setBody} />
            ) : (
              <>
                <Textarea
                  value={body.content}
                  onChange={(e) => setBody((b) => ({ ...b, content: e.target.value }))}
                  placeholder={body.mode === "json" ? '{\n  "key": "{{value}}"\n}' : ""}
                  className={cn(
                    "field-sizing-fixed h-full min-h-0 flex-1 resize-none overflow-auto rounded-none border-0 bg-transparent p-4 font-mono text-xs leading-5 text-muted-foreground focus-visible:ring-0 focus-visible:ring-offset-0",
                    bodyJsonError && "text-error",
                  )}
                  spellCheck={false}
                />
                {body.mode === "json" && (bodyJsonError || bodyJsonValid) && (
                  <div
                    className={cn(
                      "flex shrink-0 items-center gap-2 border-t border-border px-3 py-1.5 text-[11px]",
                      bodyJsonError ? "bg-error/12 text-error" : "bg-ok/12 text-ok",
                    )}
                  >
                    {bodyJsonError ? (
                      <>
                        <AlertCircle className="size-3.5 shrink-0" />
                        <span className="truncate">{bodyJsonError.message}</span>
                      </>
                    ) : (
                      <>
                        <CheckCircle2 className="size-3.5 shrink-0" />
                        <span>Valid JSON</span>
                      </>
                    )}
                  </div>
                )}
              </>
            )}
          </TabsContent>

          <TabsContent value="auth" className="m-0 flex h-[26rem] shrink-0 grow-0 basis-auto flex-col">
            <AuthEditor
              auth={auth}
              onChange={setAuth}
              note={
                security.note
                  ? `The specification requires ${security.note}. The credential is yours — nothing here is stored.`
                  : "This operation documents no security requirement."
              }
            />
          </TabsContent>

          <TabsContent value="code" className="m-0 h-[26rem] shrink-0 grow-0 basis-auto">
            <ScrollArea className="h-full">
              <div className="space-y-3 p-3">
                <Snippet label="curl" text={curlSnippet(draft)} />
                <Snippet label="fetch" text={fetchSnippet(draft)} />
              </div>
            </ScrollArea>
          </TabsContent>
        </Tabs>
      </div>

      {/* ---- response ---- */}
      <div className="overflow-hidden rounded-lg border border-border bg-card">
        <div className="flex h-10 items-center gap-3 overflow-x-auto border-b border-border bg-elev-2 px-3">
          {isSending ? (
            <span className="flex items-center gap-2 text-xs text-fg-subtle">
              <Loader2 className="size-3.5 animate-spin" />
              Waiting for a response…
            </span>
          ) : response ? (
            <>
              <StatusDot status={httpStatusTone(response.status)} />
              <StatusPill status={httpStatusTone(response.status)} className="tabular-nums">
                {response.status > 0 ? `${response.status} ${response.statusText}` : response.statusText}
              </StatusPill>
              <span className="flex items-center gap-3 text-[11px] tabular-nums text-fg-subtle">
                {sentVia && (
                  <span
                    className="flex items-center gap-1"
                    title={sentVia === "browser" ? "Sent from this browser" : "Sent through the server proxy"}
                  >
                    {sentVia === "browser" ? (
                      <MonitorSmartphone className="size-3 text-warn" />
                    ) : (
                      <Server className="size-3" />
                    )}
                    {sentVia}
                  </span>
                )}
                <span className="text-fg-subtle/60">·</span>
                <span>
                  <span className="font-medium text-foreground">{response.time}</span> ms
                </span>
                <span className="text-fg-subtle/60">·</span>
                <span className="font-medium text-foreground">{response.size}</span>
              </span>
            </>
          ) : (
            <span className="text-xs text-fg-subtle">
              Send the request to see the real response beside what the specification promises.
            </span>
          )}
          <div className="flex-1" />
          {response && (
            <div className="flex items-center gap-1 text-xs text-fg-subtle">
              <button
                onClick={() => setResBodyMode("pretty")}
                className={cn("rounded-md px-2 py-1 transition-colors duration-200", resBodyMode === "pretty" ? "bg-elev-3 text-foreground" : "hover:text-foreground")}
              >
                Pretty
              </button>
              <button
                onClick={() => setResBodyMode("raw")}
                className={cn("rounded-md px-2 py-1 transition-colors duration-200", resBodyMode === "raw" ? "bg-elev-3 text-foreground" : "hover:text-foreground")}
              >
                Raw
              </button>
            </div>
          )}
        </div>

        {corsBlockedHost && (
          <BrowserBlockedNotice host={corsBlockedHost} onSendFromServer={() => handleSend("server")} />
        )}

        {response ? (
          <Tabs value={resTab} onValueChange={(v) => setResTab(v ?? "body")} className="gap-0">
            <div className="border-b border-border px-3 py-2">
              <TabsList className="group-data-horizontal/tabs:h-8">
                <TabsTrigger value="body" className="flex-none px-2.5 text-xs">
                  Body
                </TabsTrigger>
                <TabsTrigger value="headers" className="flex-none px-2.5 text-xs">
                  Headers
                  <span className="text-[11px] tabular-nums text-fg-subtle">{response.headers.length}</span>
                </TabsTrigger>
              </TabsList>
            </div>
            <TabsContent value="body" className="m-0 h-72 bg-elev-2">
              <ResponseBody body={response.body} mode={resBodyMode} />
            </TabsContent>
            <TabsContent value="headers" className="m-0 flex h-72 flex-col">
              {/* A cross-origin response hands the page the safelisted headers and
                  whatever Access-Control-Expose-Headers names — not the real set. */}
              {partialHeaders && (
                <div className="flex shrink-0 items-center gap-2 border-b border-border bg-info/12 px-3 py-1.5 text-[11px] text-info">
                  <Info className="size-3.5 shrink-0" />
                  <span>
                    Cross-origin response — only safelisted headers are exposed. Send from the server to see all of
                    them.
                  </span>
                </div>
              )}
              <ScrollArea className="flex-1">
                <div className="divide-y divide-border">
                  {response.headers.map((h, i) => (
                    <div key={i} className="flex items-center gap-4 px-3 py-2 text-xs transition-colors hover:bg-elev-3">
                      <span className="w-32 shrink-0 truncate text-foreground sm:w-56">{h.key}</span>
                      <span className="text-muted-foreground">{h.value}</span>
                    </div>
                  ))}
                </div>
              </ScrollArea>
            </TabsContent>
          </Tabs>
        ) : (
          <div className="flex h-40 flex-col items-center justify-center gap-2 bg-elev-2 text-xs text-fg-subtle">
            <Send className="size-6" />
            <span>The response will appear here</span>
          </div>
        )}
      </div>

      <AddToCollectionDialog
        open={saveOpen}
        onOpenChange={setSaveOpen}
        items={savedItems}
        subject={endpointName(endpoint)}
        server={server}
        suggestedName={apiName}
      />
    </div>
  );
}

/** Copyable snippet block. */
function Snippet({ label, text }: { label: string; text: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <div className="space-y-1.5">
      <div className="flex items-center justify-between">
        <span className="text-xs font-medium text-foreground">{label}</span>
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
          {copied ? <Check className="size-3 text-ok" /> : <Copy className="size-3" />}
          {copied ? "Copied" : "Copy"}
        </Button>
      </div>
      <pre className="overflow-x-auto rounded-md border border-border bg-elev-2 p-3 font-mono text-xs leading-5 text-muted-foreground">
        {text}
      </pre>
    </div>
  );
}

/**
 * Auth as the snippet would carry it. A copied command that omits the credential
 * does not run, and the credential is the reader's own — it is already on screen.
 */
function applyAuthToSnippet(auth: RequestAuth, headers: Record<string, string>): void {
  switch (auth.type) {
    case "bearer":
      if (auth.token) headers["Authorization"] = `Bearer ${auth.token}`;
      return;
    case "basic":
      if (auth.username || auth.password) headers["Authorization"] = `Basic <base64 ${auth.username}:password>`;
      return;
    case "apiKey":
      if (auth.key && auth.in !== "query") headers[auth.key] = auth.value ?? "";
      return;
    case "oauth2":
      if (auth.accessToken) headers["Authorization"] = `Bearer ${auth.accessToken}`;
      return;
    default:
  }
}
