"use client";

import { useState, useEffect, useCallback, useMemo, useRef } from "react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { EmptyState as OpsEmptyState, StatusDot, StatusPill } from "@/components/ops";
import { DiscoverFrame } from "@/components/query/DiscoverFrame";
import { httpStatusTone, methodTextClass } from "@/components/api/method";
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
  newApiRequest,
  type ApiCollection,
  type ApiRequest,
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
import type { ApiCollection as ApiCollectionDto, CollectionItem as ApiItemDto } from "@/lib/api/endpoints/api-builder";
import { useApiRequestTabs } from "@/lib/api-request-tabs";
import { apiCollectionsToUi, requestToApiItem, toItemAuth, upsertItem } from "@/lib/api-collections-map";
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
  ChevronsDownUp,
  ChevronsUpDown,
  Globe,
  Loader2,
  Plus,
  Save,
  Search,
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
  X,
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

// ─── Request picker ────────────────────────────────────────────────────────

interface PickerRow {
  request: ApiRequest;
  /** the folder it sits in, when it sits in one */
  folder: string | null;
}

function pickerRows(collection: ApiCollection): PickerRow[] {
  return collection.items.flatMap((item): PickerRow[] =>
    item.type === "folder"
      ? item.requests.map((request) => ({ request, folder: item.name }))
      : [{ request: item, folder: null }],
  );
}

/**
 * What the page shows with no request open — arriving from the main menu
 * rather than from a request in the sidebar tree. Every saved request is
 * listed here so the page is a way in, not a dead end that points elsewhere.
 */
function RequestPicker({
  collections,
  loading,
  onOpen,
  onScratch,
}: {
  collections: ApiCollection[];
  loading: boolean;
  onOpen: (req: ApiRequest) => void;
  onScratch: () => void;
}) {
  const [search, setSearch] = useState("");
  const needle = search.trim().toLowerCase();

  const groups = useMemo(
    () =>
      collections
        .map((collection) => ({
          collection,
          rows: pickerRows(collection).filter(
            ({ request, folder }) =>
              !needle ||
              [request.name, request.url, request.method, folder ?? "", collection.name].some((v) =>
                v.toLowerCase().includes(needle),
              ),
          ),
        }))
        .filter((g) => g.rows.length > 0),
    [collections, needle],
  );
  const total = useMemo(() => collections.reduce((n, c) => n + pickerRows(c).length, 0), [collections]);

  return (
    <div className="flex min-h-0 flex-1 flex-col overflow-hidden">
        <div className="flex shrink-0 flex-wrap items-center gap-2 border-b border-border px-3 py-2 sm:px-4">
          <div className="relative min-w-0 flex-1 sm:max-w-sm">
            <Search className="pointer-events-none absolute left-2.5 top-1/2 size-3.5 -translate-y-1/2 text-fg-subtle" />
            <Input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search requests by name, URL or method…"
              className="h-8 pl-8 text-xs"
              autoFocus
            />
          </div>
          <span className="text-[11px] tabular-nums text-fg-subtle">
            {total} {total === 1 ? "request" : "requests"}
          </span>
          <Button size="sm" className="ml-auto h-8 gap-1.5 text-xs" onClick={onScratch}>
            <Plus className="size-3.5" />
            New request
          </Button>
        </div>

        {loading ? (
          <div className="flex flex-1 items-center justify-center text-[13px] text-fg-subtle">
            <Loader2 className="mr-2 size-3.5 animate-spin" />
            Loading collections…
          </div>
        ) : total === 0 ? (
          <div className="flex flex-1 items-center justify-center">
            <OpsEmptyState
              icon={<Globe />}
              title="No saved requests yet"
              description="Start with a new request here, or create a collection from the API section of the sidebar to keep requests in."
            />
          </div>
        ) : groups.length === 0 ? (
          <div className="flex flex-1 items-center justify-center text-[13px] text-fg-subtle">
            No request matches “{search.trim()}”
          </div>
        ) : (
          <ScrollArea className="min-h-0 flex-1">
            <div className="space-y-5 p-3 sm:p-4">
              {groups.map(({ collection, rows }) => (
                <section key={collection.id}>
                  <h2 className="mb-1.5 flex items-center gap-2 text-[11px] text-fg-subtle">
                    <Boxes className="size-3.5" />
                    <span className="font-medium text-foreground">{collection.name}</span>
                    <span className="tabular-nums">{rows.length}</span>
                  </h2>
                  <div className="overflow-hidden rounded-lg border border-border">
                    {rows.map(({ request, folder }) => (
                      <button
                        key={request.id}
                        type="button"
                        onClick={() => onOpen(request)}
                        className="flex w-full items-center gap-3 border-b border-border px-3 py-2 text-left text-xs transition-colors last:border-b-0 hover:bg-elev-3"
                      >
                        <span className={cn("w-12 shrink-0 font-mono text-[11px] font-semibold", methodTextClass(request.method))}>
                          {request.method}
                        </span>
                        <span className="min-w-0 shrink-0 truncate font-medium sm:w-56">{request.name}</span>
                        <span className="hidden min-w-0 flex-1 truncate font-mono text-[11px] text-fg-subtle sm:block">
                          {request.source === "sql" ? "SQL endpoint" : request.url}
                        </span>
                        {folder && <span className="ml-auto shrink-0 text-[11px] text-fg-subtle">{folder}</span>}
                      </button>
                    ))}
                  </div>
                </section>
              ))}
            </div>
          </ScrollArea>
        )}
    </div>
  );
}

// ─── Tab strip ─────────────────────────────────────────────────────────────

/** Open requests, one tab each — the same strip shape as the Discover pages. */
function RequestTabBar({
  tabs,
  activeId,
  picking,
  onSelect,
  onClose,
  onNew,
}: {
  tabs: ApiRequest[];
  activeId: string | null;
  picking: boolean;
  onSelect: (id: string) => void;
  onClose: (id: string) => void;
  onNew: () => void;
}) {
  const stripRef = useRef<HTMLDivElement>(null);

  // Keep the active tab in view when the strip overflows. Scrolls the strip only.
  useEffect(() => {
    const strip = stripRef.current;
    const el = strip?.querySelector<HTMLElement>('[aria-selected="true"]');
    if (!strip || !el) return;
    const s = strip.getBoundingClientRect();
    const e = el.getBoundingClientRect();
    if (e.left < s.left) strip.scrollLeft -= s.left - e.left;
    else if (e.right > s.right) strip.scrollLeft += e.right - s.right;
  }, [activeId, tabs.length]);

  return (
    <div className="flex h-9 shrink-0 items-center gap-1 border-b border-border bg-card px-2">
      <div
        ref={stripRef}
        className="flex min-w-0 items-center gap-1 overflow-x-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
      >
        {tabs.map((t) => {
          const active = !picking && t.id === activeId;
          return (
            <div
              key={t.id}
              role="tab"
              aria-selected={active}
              title={`${t.method} ${t.url || t.name}`}
              onClick={() => onSelect(t.id)}
              // Middle-click closes, matching editor/browser tab behaviour.
              onAuxClick={(e) => {
                if (e.button === 1) {
                  e.preventDefault();
                  onClose(t.id);
                }
              }}
              className={cn(
                "group flex h-7 cursor-pointer select-none items-center gap-1.5 whitespace-nowrap rounded-md pl-2 pr-1 text-xs transition-colors duration-200 max-md:shrink-0",
                active ? "bg-elev-3 text-foreground" : "text-fg-subtle hover:text-foreground",
              )}
            >
              <span className={cn("shrink-0 font-mono text-[10px] font-semibold", methodTextClass(t.method))}>
                {t.method}
              </span>
              <span className="max-w-[200px] truncate">{t.name}</span>
              <button
                aria-label={`Close ${t.name}`}
                onClick={(e) => {
                  e.stopPropagation();
                  onClose(t.id);
                }}
                className={cn(
                  "shrink-0 rounded p-0.5 text-fg-subtle hover:bg-elev-2 hover:text-error",
                  // no hover on touch — keep the close button visible below md
                  active ? "opacity-70" : "opacity-0 group-hover:opacity-100 max-md:opacity-70",
                )}
              >
                <X className="size-3" />
              </button>
            </div>
          );
        })}
      </div>
      <button
        type="button"
        title="Open request"
        aria-label="Open request"
        onClick={onNew}
        className={cn(
          "flex size-7 shrink-0 items-center justify-center rounded-md transition-colors",
          picking ? "bg-elev-3 text-foreground" : "text-fg-subtle hover:text-foreground",
        )}
      >
        <Plus className="size-3.5" />
      </button>
    </div>
  );
}

// ─── Page ─────────────────────────────────────────────────────────────────

/**
 * Tab host. Picking a request in the sidebar opens a tab instead of replacing
 * the one on screen; open tabs stay mounted so their responses survive switching
 * away and back, and their drafts are kept in localStorage so a reload or a new
 * browser tab reopens them.
 */
export default function ApiRequestPage() {
  const { selectedApiRequest, setApiRequest } = useLayoutStore();
  const router = useRouter();
  const tabs = useApiRequestTabs((s) => s.tabs);
  const activeId = useApiRequestTabs((s) => s.active);
  const { openTab, closeTab, setActive } = useApiRequestTabs();
  const active = tabs.find((t) => t.id === activeId) ?? null;
  const [picking, setPicking] = useState(false);

  const { data: collectionsPage, isLoading: collectionsLoading } = useApiCollections();
  const rawCollections = useMemo(() => collectionsPage?.items ?? [], [collectionsPage]);

  // Environments (client-side variable store).
  const environments = useVarStore((s) => s.environments);
  const activeEnvId = useVarStore((s) => s.activeEnvId);
  const setActiveEnv = useVarStore((s) => s.setActiveEnv);

  // A request picked anywhere (sidebar, picker, save) opens — or focuses — its tab.
  useEffect(() => {
    if (!selectedApiRequest || selectedApiRequest.source === "sql") return;
    openTab(selectedApiRequest);
    setPicking(false);
  }, [selectedApiRequest, openTab]);

  // After a reload nothing is selected yet, but the tabs came back — point the
  // sidebar at the one on screen.
  const restored = useRef(false);
  useEffect(() => {
    if (restored.current) return;
    restored.current = true;
    if (!selectedApiRequest && active) setApiRequest(active);
  }, [selectedApiRequest, active, setApiRequest]);

  const selectTab = (id: string) => {
    setActive(id);
    setPicking(false);
    const t = tabs.find((x) => x.id === id);
    if (t) setApiRequest(t);
  };

  const closeRequestTab = (id: string) => {
    closeTab(id);
    const st = useApiRequestTabs.getState();
    setApiRequest(st.tabs.find((t) => t.id === st.active) ?? null);
  };

  const showPicker = picking || tabs.length === 0;

  return (
    <div className="flex h-full flex-col overflow-hidden">
      <DiscoverFrame
        crumbs={showPicker ? ["api", "Request"] : ["api", "request", active?.name ?? ""]}
        right={
          showPicker ? undefined : (
            <>
              {/* Environment selector */}
              <VariableIcon className="size-3 shrink-0 text-fg-subtle" />
              <Select value={activeEnvId ?? "none"} onValueChange={(v) => setActiveEnv(v === "none" ? null : v)}>
                <SelectTrigger className="h-6 w-32 text-xs sm:w-40">
                  <SelectValue placeholder="No environment" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="none" className="text-xs">No environment</SelectItem>
                  {environments.map((e) => (
                    <SelectItem key={e.id} value={e.id} className="text-xs">{e.name}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </>
          )
        }
      >
        {tabs.length > 0 && (
          <RequestTabBar
            tabs={tabs}
            activeId={activeId}
            picking={picking}
            onSelect={selectTab}
            onClose={closeRequestTab}
            onNew={() => setPicking(true)}
          />
        )}
        {showPicker && (
          <RequestPicker
            collections={apiCollectionsToUi(rawCollections)}
            loading={collectionsLoading}
            onOpen={(req) => {
              // a SQL-backed endpoint is edited on its own page, as from the sidebar
              if (req.source === "sql") {
                setApiRequest(req);
                router.push("/api/mock");
                return;
              }
              // already open → focus it, keeping its unsaved edits
              const open = tabs.find((t) => t.id === req.id);
              setApiRequest(open ?? req);
              setActive(req.id);
              setPicking(false);
            }}
            // Unsaved until it is added to a collection — enough to fire a call now.
            onScratch={() =>
              setApiRequest(newApiRequest({ id: `req-${crypto.randomUUID().slice(0, 8)}`, name: "Untitled request", url: "" }))
            }
          />
        )}
        {tabs.map((t) => (
          // Hidden, not unmounted — keeps the tab's response and find state.
          <div
            key={t.id}
            className={cn("min-h-0 flex-1 flex-col overflow-hidden", !showPicker && t.id === activeId ? "flex" : "hidden")}
          >
            <RequestEditor tab={t} active={!showPicker && t.id === activeId} rawCollections={rawCollections} />
          </div>
        ))}
      </DiscoverFrame>
    </div>
  );
}

// ─── Request editor (one per tab) ──────────────────────────────────────────

function RequestEditor({
  tab,
  active,
  rawCollections,
}: {
  tab: ApiRequest;
  active: boolean;
  rawCollections: ApiCollectionDto[];
}) {
  const { setApiRequest } = useLayoutStore();
  const updateTab = useApiRequestTabs((s) => s.updateTab);
  const sendM = useSendApiRequest();
  const putItemsM = usePutCollectionItems();

  // The owning collection — for collection-scoped vars + save.
  const collectionId = useMemo(
    () => rawCollections.find((c) => findCollectionId(c.items, tab.id))?.id,
    [rawCollections, tab.id],
  );

  const activeEnvId = useVarStore((s) => s.activeEnvId);

  // Seeded from the tab's draft once; the tab stays mounted, so this is the
  // editor's state for as long as the tab is open.
  const [method, setMethod] = useState<HttpMethod>(tab.method);
  const [url, setUrl] = useState(tab.url);
  const [params, setParams] = useState<KeyValue[]>(() => [...tab.params]);
  const [headers, setHeaders] = useState<KeyValue[]>(() => [...tab.headers]);
  const [body, setBody] = useState<RequestBody>(() => ({ ...tab.body }));
  const [auth, setAuth] = useState<RequestAuth>(() => ({ ...tab.auth }));
  const [extractRules, setExtractRules] = useState<ExtractRule[]>(() => [...(tab.postResponse ?? [])]);

  // Edits go back into the tab's draft — that is what a reload restores.
  useEffect(() => {
    updateTab(tab.id, { method, url, params, headers, body, auth, postResponse: extractRules });
  }, [tab.id, updateTab, method, url, params, headers, body, auth, extractRules]);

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

  // Cmd/Ctrl+F opens the find bar for the pane the cursor last touched — in
  // the tab on screen only; hidden tabs stay mounted and would answer too.
  useEffect(() => {
    if (!active) return;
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
  }, [active, response, body.mode]);

  // Live variable map (recomputes when env/collection changes via subscription below).
  useVarStore((s) => s.globals);
  const varMap = buildVarMap(collectionId);

  /** Assemble the current editor state into an ApiRequest. */
  const buildRequest = useCallback(() => {
    return newApiRequest({
      ...tab,
      id: tab.id,
      name: tab.name,
      method,
      url,
      params,
      headers,
      body,
      auth,
      postResponse: extractRules.filter((r) => r.varName && r.path),
    });
  }, [tab, method, url, params, headers, body, auth, extractRules]);

  /**
   * `forceMode` is the retry path: a browser send the target answered but CORS
   * hid can be re-run through the server without changing the workstation
   * preference, which is what the notice in the response pane offers.
   */
  const handleSend = useCallback(async (forceMode?: ResolvedSendMode) => {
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
              id: tab.id,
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
  }, [tab.id, params, headers, body, auth, method, url, extractRules, collectionId, activeEnvId, sendM, sendMode]);

  const handleSave = useCallback(async () => {
    const req = buildRequest();
    if (!collectionId) {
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
    <>
      {/* ── Request + Response split ── */}
      <div ref={splitRef} className="flex-1 min-h-0 flex flex-col overflow-hidden">

        {/* ── REQUEST PANE ── */}
        <div
          className={cn("flex flex-col", resCollapsed && "flex-1 min-h-0")}
          style={resCollapsed ? undefined : { height: `${splitPct}%` }}
        >
          {/* URL bar */}
          <div className="flex shrink-0 flex-wrap items-center gap-2 border-b border-border px-4 py-3 sm:flex-nowrap">
            {/* Method selector */}
            <DropdownMenu>
              <DropdownMenuTrigger
                className={cn(
                  "inline-flex h-9 w-24 shrink-0 cursor-pointer select-none items-center justify-between rounded-md border border-border bg-elev-3 px-3 text-xs font-medium outline-none transition-colors hover:border-border-strong focus-visible:ring-1 focus-visible:ring-ring",
                  methodTextClass(method)
                )}
              >
                {method}
                <ChevronDown className="ml-1 size-3 shrink-0 text-fg-subtle" />
              </DropdownMenuTrigger>
              <DropdownMenuContent align="start" className="w-28">
                {HTTP_METHODS.map((m) => (
                  <DropdownMenuItem
                    key={m}
                    onClick={() => setMethod(m)}
                    className={cn("cursor-pointer text-xs font-medium", methodTextClass(m))}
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
              className="h-9 min-w-0 flex-1 basis-48 text-xs sm:basis-0"
              placeholder="Enter URL — use {{base_url}} for variables"
              spellCheck={false}
            />

            {/* Where the call is made from. Not a request property — see SendMode. */}
            <SendModeMenu mode={sendMode} effective={effectiveMode} onChange={changeSendMode} />

            <Button variant="outline" size="sm" className="h-9 shrink-0 text-xs gap-1.5" onClick={handleSave} disabled={putItemsM.isPending}>
              {putItemsM.isPending ? <Loader2 className="size-3.5 animate-spin" /> : <Save className="size-3.5" />}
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
                  <Loader2 className="size-3.5 animate-spin" />
                  Sending
                </>
              ) : (
                <>
                  <Send className="size-3.5" />
                  Send
                </>
              )}
            </Button>
          </div>

          {/* Resolved URL preview */}
          {urlHasVars && (
            <div className="flex shrink-0 items-center gap-2 overflow-x-auto border-b border-border bg-elev-2 px-4 py-1.5 text-[11px]">
              <span className="shrink-0"><HighlightVars text={url} map={varMap} /></span>
              <span className="text-fg-subtle shrink-0">→</span>
              <span className="text-muted-foreground truncate">{resolveVars(url, varMap)}</span>
            </div>
          )}

          {/* Auto took a route the user did not pick. Saying which, and why, is the
              difference between a helpful default and a mysterious one. */}
          {sendMode === "auto" && targetIsLocal && (
            <div className="flex items-center gap-2 px-4 py-1.5 border-b border-border bg-elev-2 text-[11px] text-muted-foreground shrink-0">
              <Wand2 className="size-3.5 shrink-0 text-warn" />
              <span className="min-w-0 truncate">
                <span className="text-muted-foreground">{targetHost}</span> is on your machine, so this goes
                from your browser — the server cannot reach it. The target must return{" "}
                <code className="font-mono">Access-Control-Allow-Origin</code>.
              </span>
            </div>
          )}

          {/* The server is about to refuse this, and the reason is not the user's
              fault — say so before the send rather than after the 403. */}
          {targetIsLocal && sendMode === "server" && (
            <div className="flex shrink-0 items-center gap-2 border-b border-border bg-warn/12 px-4 py-1.5 text-[11px] text-warn">
              <AlertCircle className="size-3.5 shrink-0" />
              <span className="min-w-0 truncate">
                <span>{targetHost}</span> is on your machine — the server cannot reach it, and
                its SSRF guard refuses private addresses.
              </span>
              <button
                onClick={() => changeSendMode("auto")}
                className="ml-auto shrink-0 rounded border border-warn/40 px-2 py-0.5 font-medium transition-colors hover:bg-warn/15"
              >
                Let it choose
              </button>
            </div>
          )}

          {sendMode === "browser" && (
            <div className="flex items-center gap-2 px-4 py-1.5 border-b border-border bg-elev-2 text-[11px] text-muted-foreground shrink-0">
              <MonitorSmartphone className="size-3.5 shrink-0 text-warn" />
              <span className="min-w-0 truncate">
                Sent from this browser, so the target must return{" "}
                <code className="font-mono">Access-Control-Allow-Origin</code>. Cookies are not sent.
              </span>
            </div>
          )}

          {/* Request tabs */}
          <Tabs value={reqTab} onValueChange={setReqTab} className="flex min-h-0 flex-1 flex-col gap-0 overflow-hidden">
            <div className="shrink-0 border-b border-border px-4 py-2">
              <TabsList className="group-data-horizontal/tabs:h-8">
                <TabsTrigger value="params" className="flex-none px-2.5 text-xs">
                  Params
                  {activeParamCount > 0 && (
                    <span className="text-[11px] tabular-nums text-fg-subtle">{activeParamCount}</span>
                  )}
                </TabsTrigger>
                <TabsTrigger value="headers" className="flex-none px-2.5 text-xs">
                  Headers
                  {activeHeaderCount > 0 && (
                    <span className="text-[11px] tabular-nums text-fg-subtle">{activeHeaderCount}</span>
                  )}
                </TabsTrigger>
                <TabsTrigger value="body" className="flex-none px-2.5 text-xs">
                  Body
                </TabsTrigger>
                <TabsTrigger value="auth" className="flex-none px-2.5 text-xs">
                  Auth
                  {auth.type !== "none" && <span className="inline-block size-1.5 rounded-full bg-primary" />}
                </TabsTrigger>
                <TabsTrigger value="tests" className="flex-none px-2.5 text-xs">
                  Tests
                  {extractRules.length > 0 && (
                    <span className="text-[11px] tabular-nums text-fg-subtle">{extractRules.length}</span>
                  )}
                </TabsTrigger>
              </TabsList>
            </div>

            <TabsContent value="params" className="flex-1 m-0 min-h-0 flex-col overflow-hidden">
              <KVTable
                rows={params}
                onChange={(i, f, v) => mutateKV(setParams, i, f, v)}
                onDelete={(i) => deleteKV(setParams, i)}
                onAdd={() => addKV(setParams)}
                placeholder="No query parameters"
              />
            </TabsContent>

            <TabsContent value="headers" className="flex-1 m-0 min-h-0 flex-col overflow-hidden">
              <KVTable
                rows={headers}
                onChange={(i, f, v) => mutateKV(setHeaders, i, f, v)}
                onDelete={(i) => deleteKV(setHeaders, i)}
                onAdd={() => addKV(setHeaders)}
                placeholder="No headers"
              />
            </TabsContent>

            <TabsContent value="body" className="relative flex-1 m-0 min-h-0 flex-col overflow-hidden">
              <div className="flex shrink-0 items-center gap-1.5 border-b border-border bg-elev-2 px-3 py-2">
                <span className="mr-1 text-[11px] text-fg-subtle">Body type</span>
                {BODY_MODES.map(({ mode, label }) => (
                  <button
                    key={mode}
                    onClick={() => setBody((b) => ({ ...b, mode }))}
                    className={cn(
                      "rounded-md px-2 py-1 text-xs transition-colors duration-200",
                      body.mode === mode ? "bg-elev-3 text-foreground" : "text-fg-subtle hover:text-foreground"
                    )}
                  >
                    {label}
                  </button>
                ))}
              </div>
              {body.mode === "none" ? (
                <div className="flex flex-1 flex-col items-center justify-center gap-2 text-xs text-fg-subtle">
                  <AlignLeft className="size-6" />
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
                      "h-full min-h-0 flex-1 resize-none overflow-auto rounded-none border-0 bg-transparent p-4 font-mono text-xs leading-5 text-muted-foreground field-sizing-fixed focus-visible:ring-0 focus-visible:ring-offset-0",
                      bodyJsonError && "text-error"
                    )}
                    spellCheck={false}
                  />
                  {body.mode === "json" && (bodyJsonError || bodyJsonValid) && (
                    <div
                      className={cn(
                        "flex shrink-0 items-center gap-2 border-t border-border px-4 py-1.5 text-[11px]",
                        bodyJsonError ? "bg-error/12 text-error" : "bg-ok/12 text-ok"
                      )}
                    >
                      {bodyJsonError ? (
                        <>
                          <AlertCircle className="size-3.5 shrink-0" />
                          <span className="truncate">{bodyJsonError.message}</span>
                          {bodyJsonError.line > 0 && (
                            <span className="ml-auto shrink-0 tabular-nums text-error/80">
                              Ln {bodyJsonError.line}, Col {bodyJsonError.col}
                            </span>
                          )}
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

            <TabsContent value="auth" className="flex-1 m-0 min-h-0 flex-col overflow-hidden">
              <AuthEditor auth={auth} onChange={setAuth} />
            </TabsContent>

            <TabsContent value="tests" className="flex-1 m-0 min-h-0 flex-col overflow-hidden">
              <ExtractEditor rules={extractRules} onChange={setExtractRules} />
            </TabsContent>
          </Tabs>
        </div>

        {/* ── Drag handle ── */}
        {!resCollapsed && (
          <div
            onMouseDown={startDrag}
            className="group relative h-1.5 shrink-0 cursor-row-resize bg-border transition-colors hover:bg-border-strong"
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
          <div className="flex h-10 shrink-0 items-center gap-3 overflow-x-auto border-b border-border bg-elev-2 px-4">
            <button
              onClick={() => setResCollapsed((c) => !c)}
              title={resCollapsed ? "Expand response" : "Collapse response"}
              className="shrink-0 text-fg-subtle transition-colors hover:text-foreground"
            >
              {resCollapsed ? <ChevronsUpDown className="size-3.5" /> : <ChevronsDownUp className="size-3.5" />}
            </button>
            {isSending ? (
              <div className="flex items-center gap-2 text-xs text-muted-foreground">
                <Loader2 className="size-3.5 animate-spin" />
                <span>Waiting for response…</span>
              </div>
            ) : response ? (
              <>
                <div className="flex items-center gap-2">
                  <StatusDot status={httpStatusTone(response.status)} />
                  <StatusPill status={httpStatusTone(response.status)} className="tabular-nums">
                    {response.status > 0 ? `${response.status} ${response.statusText}` : response.statusText}
                  </StatusPill>
                </div>
                <div className="flex items-center gap-3 text-[11px] tabular-nums text-fg-subtle">
                  {/* which path answered — the two have different reachability and
                      different header visibility, so the response is not the same
                      object depending on how it was fetched */}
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
                      {sentVia === "browser" ? "browser" : "server"}
                    </span>
                  )}
                  <span className="text-fg-subtle/60">·</span>
                  <span>
                    <span className="font-medium text-foreground">{response.time}</span> ms
                  </span>
                  <span className="text-fg-subtle/60">·</span>
                  <span>
                    <span className="font-medium text-foreground">{response.size}</span>
                  </span>
                </div>
                {extracted.length > 0 && (
                  <div className="flex items-center gap-1.5">
                    {extracted.map((e) => (
                      <span key={e.varName} className="inline-flex h-5 items-center gap-1 rounded-full border border-border bg-elev-3 px-2 text-[11px] text-foreground">
                        <VariableIcon className="size-3 text-fg-subtle" />
                        {e.varName}
                      </span>
                    ))}
                  </div>
                )}
              </>
            ) : (
              <span className="text-xs text-fg-subtle">
                Click <kbd className="rounded border border-border bg-elev-3 px-1 py-px text-[11px]">Send</kbd> to get a response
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

          {/* The target answered and the browser hid it — the server can read the
              same response, and this is the one place that says how. */}
          {!resCollapsed && corsBlockedHost && (
            <BrowserBlockedNotice host={corsBlockedHost} onSendFromServer={() => handleSend("server")} />
          )}

          {/* Response tabs */}
          {resCollapsed ? null : response ? (
            <Tabs value={resTab} onValueChange={setResTab} className="flex min-h-0 flex-1 flex-col gap-0 overflow-hidden">
              <div className="shrink-0 border-b border-border px-4 py-2">
                <TabsList className="group-data-horizontal/tabs:h-8">
                  <TabsTrigger value="body" className="flex-none px-2.5 text-xs">
                    Body
                  </TabsTrigger>
                  <TabsTrigger value="headers" className="flex-none px-2.5 text-xs">
                    Headers
                    <span className="text-[11px] tabular-nums text-fg-subtle">{response.headers.length}</span>
                  </TabsTrigger>
                  <TabsTrigger value="cookies" className="flex-none px-2.5 text-xs">
                    Cookies
                  </TabsTrigger>
                </TabsList>
              </div>

              <TabsContent value="body" className="relative m-0 min-h-0 flex-1 flex-col overflow-hidden bg-elev-2">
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

              <TabsContent value="headers" className="flex-1 m-0 min-h-0 flex-col overflow-hidden">
                {/* A cross-origin response hands the page the safelisted headers and
                    whatever Access-Control-Expose-Headers names — not the real set.
                    Showing the subset silently would misreport the response. */}
                {partialHeaders && (
                  <div className="flex shrink-0 items-center gap-2 border-b border-border bg-info/12 px-4 py-1.5 text-[11px] text-info">
                    <Info className="size-3.5 shrink-0" />
                    <span>
                      Cross-origin response — the browser only exposes safelisted headers plus those named in{" "}
                      <code className="font-mono">Access-Control-Expose-Headers</code>. Send from the server to see all
                      of them.
                    </span>
                  </div>
                )}
                <ScrollArea className="flex-1">
                  <div className="divide-y divide-border">
                    {response.headers.map((h, i) => (
                      <div key={i} className="flex items-center gap-4 px-4 py-2 text-xs transition-colors hover:bg-elev-3">
                        <span className="w-32 shrink-0 truncate text-foreground sm:w-56">{h.key}</span>
                        <span className="text-muted-foreground">{h.value}</span>
                      </div>
                    ))}
                  </div>
                </ScrollArea>
              </TabsContent>

              <TabsContent value="cookies" className="flex-1 m-0 min-h-0 flex-col overflow-hidden">
                <div className="flex flex-1 flex-col items-center justify-center gap-2 text-xs text-fg-subtle">
                  <span>No cookies in this response</span>
                </div>
              </TabsContent>
            </Tabs>
          ) : (
            <div className="flex flex-1 flex-col items-center justify-center gap-2 bg-elev-2 text-xs text-fg-subtle">
              {isSending ? (
                <Loader2 className="size-6 animate-spin" />
              ) : (
                <>
                  <Send className="size-6" />
                  <span>Response will appear here</span>
                </>
              )}
            </div>
          )}
        </div>
      </div>
    </>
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
      <div className="shrink-0 border-b border-border bg-elev-2 px-4 py-2.5">
        <p className="text-xs text-muted-foreground">
          After a response, save values into variables — e.g. path{" "}
          <code className="rounded bg-elev-3 px-1 font-mono text-[11px] text-foreground">data.access_token</code> into{" "}
          <code className="rounded bg-elev-3 px-1 font-mono text-[11px] text-foreground">{"{{access_token}}"}</code>. Later requests reuse it.
        </p>
      </div>
      <ScrollArea className="flex-1">
        {rules.length === 0 ? (
          <div className="flex flex-col items-center justify-center gap-2 py-10 text-xs text-fg-subtle">
            <Boxes className="size-6" />
            <span>No extraction rules</span>
          </div>
        ) : (
          <div className="p-3 space-y-2">
            {rules.map((r, i) => (
              <div key={i} className="flex items-center gap-2 group">
                <span className="shrink-0 text-xs text-fg-subtle">{"{{"}</span>
                <Input
                  value={r.varName}
                  onChange={(e) => update(i, { varName: e.target.value })}
                  placeholder="access_token"
                  className="h-8 text-xs w-24 sm:w-36"
                  spellCheck={false}
                />
                <span className="shrink-0 text-xs text-fg-subtle">{"}}"}</span>
                <span className="shrink-0 text-xs text-fg-subtle">←</span>
                <Input
                  value={r.path}
                  onChange={(e) => update(i, { path: e.target.value })}
                  placeholder="data.access_token"
                  className="h-8 text-xs flex-1"
                  spellCheck={false}
                />
                <Select value={r.scope} onValueChange={(v) => update(i, { scope: (v as VarScope) ?? "environment" })}>
                  <SelectTrigger className="h-8 text-xs w-28 shrink-0 sm:w-32"><SelectValue /></SelectTrigger>
                  <SelectContent>
                    {(["environment", "collection", "global"] as VarScope[]).map((s) => (
                      <SelectItem key={s} value={s} className="text-xs">{SCOPE_LABEL[s]}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
                <button
                  onClick={() => remove(i)}
                  className="shrink-0 text-fg-subtle opacity-0 transition-opacity hover:text-error hover:!opacity-100 group-hover:opacity-60"
                >
                  <Trash2 className="size-3.5" />
                </button>
              </div>
            ))}
          </div>
        )}
      </ScrollArea>
      <div className="shrink-0 border-t border-border p-2">
        <Button variant="ghost" size="sm" className="h-7 gap-1.5 text-xs" onClick={add}>
          <Plus className="size-3" />
          Add extraction rule
        </Button>
      </div>
    </div>
  );
}
