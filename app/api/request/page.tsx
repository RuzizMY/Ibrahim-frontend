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
  type AuthType,
} from "@/lib/api-collections";
import type { CollectionItem as ApiItemDto } from "@/lib/api/endpoints/api-builder";
import { requestToApiItem, toItemAuth, upsertItem } from "@/lib/api-collections-map";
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
  Copy,
  Check,
  Search,
  X,
  ArrowUp,
  ArrowDown,
  Lock,
  AlignLeft,
  AlertCircle,
  CheckCircle2,
  List,
  Boxes,
  Variable as VariableIcon,
} from "lucide-react";
import { cn } from "@/lib/utils";

// ─── Helpers ───────────────────────────────────────────────────────────────

const HTTP_METHODS: HttpMethod[] = ["GET", "POST", "PUT", "PATCH", "DELETE"];
const AUTH_TYPES: { type: AuthType; label: string }[] = [
  { type: "none", label: "None" },
  { type: "bearer", label: "Bearer" },
  { type: "basic", label: "Basic" },
  { type: "apiKey", label: "API Key" },
  { type: "oauth2", label: "OAuth 2.0" },
];

function statusColor(status: number) {
  if (status < 100) return "text-rose-400 bg-rose-500/10 border-rose-500/25";
  if (status >= 500) return "text-rose-400 bg-rose-500/10 border-rose-500/25";
  if (status >= 400) return "text-amber-400 bg-amber-500/10 border-amber-500/25";
  if (status >= 300) return "text-sky-400 bg-sky-500/10 border-sky-500/25";
  return "text-emerald-400 bg-emerald-500/10 border-emerald-500/25";
}

function statusDot(status: number) {
  if (status < 100) return "bg-rose-400";
  if (status >= 500) return "bg-rose-400";
  if (status >= 400) return "bg-amber-400";
  if (status >= 300) return "bg-sky-400";
  return "bg-emerald-400";
}

const STATUS_TEXT: Record<number, string> = {
  200: "OK", 201: "Created", 204: "No Content", 400: "Bad Request",
  401: "Unauthorized", 403: "Forbidden", 404: "Not Found", 500: "Internal Server Error",
};

/** All start-indices of `query` (case-insensitive) inside `text`. */
function matchIndices(text: string, query: string): number[] {
  if (!query) return [];
  const out: number[] = [];
  const hay = text.toLowerCase();
  const needle = query.toLowerCase();
  let i = 0;
  while (true) {
    const idx = hay.indexOf(needle, i);
    if (idx === -1) break;
    out.push(idx);
    i = idx + needle.length;
  }
  return out;
}

/** Compact find bar: query input, match count, prev/next, close. */
function SearchBar({
  query,
  onQuery,
  count,
  active,
  onPrev,
  onNext,
  onClose,
  inputRef,
}: {
  query: string;
  onQuery: (v: string) => void;
  count: number;
  active: number;
  onPrev: () => void;
  onNext: () => void;
  onClose: () => void;
  inputRef?: React.RefObject<HTMLInputElement | null>;
}) {
  return (
    <div className="absolute top-2 right-3 z-20 flex items-center gap-1 rounded-md border border-border bg-card/95 backdrop-blur px-1.5 py-1 shadow-lg">
      <Search className="h-3 w-3 text-muted-foreground shrink-0" />
      <input
        ref={inputRef}
        value={query}
        onChange={(e) => onQuery(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Enter") { e.preventDefault(); e.shiftKey ? onPrev() : onNext(); }
          if (e.key === "Escape") { e.preventDefault(); onClose(); }
        }}
        placeholder="Find"
        className="w-32 bg-transparent text-xs outline-none placeholder:text-muted-foreground/40"
        spellCheck={false}
      />
      <span className="text-[10px] font-mono text-muted-foreground tabular-nums w-12 text-right shrink-0">
        {count ? `${active + 1}/${count}` : "0/0"}
      </span>
      <button onClick={onPrev} disabled={!count} className="text-muted-foreground hover:text-foreground disabled:opacity-30 shrink-0">
        <ArrowUp className="h-3 w-3" />
      </button>
      <button onClick={onNext} disabled={!count} className="text-muted-foreground hover:text-foreground disabled:opacity-30 shrink-0">
        <ArrowDown className="h-3 w-3" />
      </button>
      <button onClick={onClose} className="text-muted-foreground hover:text-foreground shrink-0">
        <X className="h-3 w-3" />
      </button>
    </div>
  );
}

/** Validate a JSON string. Returns null when valid/empty, else message + line/col of the error. */
function jsonError(src: string): { message: string; line: number; col: number } | null {
  const s = src.trim();
  if (!s) return null;
  try {
    JSON.parse(s);
    return null;
  } catch (e) {
    const msg = e instanceof Error ? e.message : "Invalid JSON";
    // Node/V8: "... at position 42 (line 3 column 5)" — prefer explicit line/column when present.
    const lc = msg.match(/line (\d+) column (\d+)/i);
    if (lc) return { message: msg, line: Number(lc[1]), col: Number(lc[2]) };
    const pos = msg.match(/position (\d+)/i);
    if (pos) {
      const idx = Number(pos[1]);
      const before = src.slice(0, idx);
      const line = before.split("\n").length;
      const col = idx - before.lastIndexOf("\n");
      return { message: msg, line, col };
    }
    return { message: msg, line: 0, col: 0 };
  }
}

function humanSize(s: string): string {
  const bytes = new Blob([s]).size;
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
}

/** Normalize a proxy send result — HTTP {status,headers,body,elapsedMs} or a SQL result — into the viewer shape. */
function toMockResponse(res: Record<string, unknown>): MockResponse {
  const rawHeaders = res.headers;
  const headers: { key: string; value: string }[] = Array.isArray(rawHeaders)
    ? (rawHeaders as { key?: string; name?: string; value?: string }[]).map((h) => ({ key: h.key ?? h.name ?? "", value: String(h.value ?? "") }))
    : rawHeaders && typeof rawHeaders === "object"
      ? Object.entries(rawHeaders as Record<string, unknown>).map(([k, v]) => ({ key: k, value: String(v) }))
      : [];
  const hasHttp = typeof res.status === "number";
  const status = hasHttp ? (res.status as number) : 200;
  const rawBody = res.body ?? (hasHttp ? "" : res);
  const body = typeof rawBody === "string" ? rawBody : JSON.stringify(rawBody, null, 2);
  const time = typeof res.elapsedMs === "number" ? (res.elapsedMs as number) : typeof res.durationMs === "number" ? (res.durationMs as number) : 0;
  return {
    status,
    statusText: STATUS_TEXT[status] ?? "",
    time,
    size: humanSize(body),
    body,
    headers,
  };
}

/** Find the collection id that holds a given request item id. */
function findCollectionId(items: ApiItemDto[], reqId: string): boolean {
  for (const it of items) {
    if (it.id === reqId) return true;
    if (it.type === "folder" && findCollectionId(it.children, reqId)) return true;
  }
  return false;
}

// ─── Key-Value editor row ─────────────────────────────────────────────────

function KVRow({
  row,
  index,
  onChange,
  onDelete,
}: {
  row: KeyValue;
  index: number;
  onChange: (i: number, field: keyof KeyValue, value: string | boolean) => void;
  onDelete: (i: number) => void;
}) {
  return (
    <div className={cn("flex items-center gap-2 px-3 py-2 border-b border-border/30 group text-xs", !row.enabled && "opacity-40")}>
      <input
        type="checkbox"
        checked={row.enabled}
        onChange={(e) => onChange(index, "enabled", e.target.checked)}
        className="h-3.5 w-3.5 rounded accent-primary shrink-0 cursor-pointer"
      />
      <input
        value={row.key}
        onChange={(e) => onChange(index, "key", e.target.value)}
        placeholder="Key"
        className="flex-1 bg-transparent text-xs font-mono outline-none placeholder:text-muted-foreground/40 min-w-0"
        spellCheck={false}
      />
      <span className="text-border shrink-0">:</span>
      <input
        value={row.value}
        onChange={(e) => onChange(index, "value", e.target.value)}
        placeholder="Value"
        className="flex-1 bg-transparent text-xs font-mono outline-none placeholder:text-muted-foreground/40 min-w-0 text-muted-foreground"
        spellCheck={false}
      />
      <button
        onClick={() => onDelete(index)}
        className="opacity-0 group-hover:opacity-60 hover:!opacity-100 text-muted-foreground hover:text-destructive shrink-0 transition-opacity"
      >
        <Trash2 className="h-3 w-3" />
      </button>
    </div>
  );
}

function KVTable({
  rows,
  onChange,
  onDelete,
  onAdd,
  placeholder,
}: {
  rows: KeyValue[];
  onChange: (i: number, field: keyof KeyValue, value: string | boolean) => void;
  onDelete: (i: number) => void;
  onAdd: () => void;
  placeholder?: string;
}) {
  return (
    <div className="flex flex-col h-full">
      <div className="flex items-center px-3 py-1.5 border-b border-border/50 bg-muted/20 text-[10px] font-semibold text-muted-foreground uppercase tracking-wider">
        <span className="w-4 shrink-0 mr-2" />
        <span className="flex-1">Key</span>
        <span className="w-2 mr-2" />
        <span className="flex-1">Value</span>
        <span className="w-5" />
      </div>
      <ScrollArea className="flex-1">
        {rows.length === 0 ? (
          <div className="flex flex-col items-center justify-center py-10 text-muted-foreground/40 text-xs gap-2">
            <List className="h-6 w-6" />
            <span>{placeholder ?? "No items"}</span>
          </div>
        ) : (
          rows.map((row, i) => (
            <KVRow key={i} row={row} index={i} onChange={onChange} onDelete={onDelete} />
          ))
        )}
      </ScrollArea>
      <div className="p-2 border-t border-border/30 shrink-0">
        <Button variant="ghost" size="sm" className="h-7 text-xs gap-1.5" onClick={onAdd}>
          <Plus className="h-3 w-3" />
          Add
        </Button>
      </div>
    </div>
  );
}

// ─── Response JSON viewer (inline, lightweight) ───────────────────────────

/** Raw text with case-insensitive matches wrapped in <mark>; active match gets a ref for scroll-into-view. */
function HighlightedBody({ text, query, active }: { text: string; query: string; active: number }) {
  const idxs = matchIndices(text, query);
  const activeRef = useRef<HTMLElement | null>(null);

  useEffect(() => {
    activeRef.current?.scrollIntoView({ block: "center", behavior: "smooth" });
  }, [active, query]);

  if (!idxs.length) return <span className="text-foreground/80">{text}</span>;

  const nodes: React.ReactNode[] = [];
  let cursor = 0;
  idxs.forEach((start, n) => {
    const end = start + query.length;
    if (start > cursor) nodes.push(<span key={`t${cursor}`} className="text-foreground/80">{text.slice(cursor, start)}</span>);
    const isActive = n === active;
    nodes.push(
      <mark
        key={`m${start}`}
        ref={isActive ? (el) => { activeRef.current = el; } : undefined}
        className={cn("rounded-sm", isActive ? "bg-amber-400 text-black" : "bg-amber-400/30 text-foreground")}
      >
        {text.slice(start, end)}
      </mark>
    );
    cursor = end;
  });
  if (cursor < text.length) nodes.push(<span key={`t${cursor}`} className="text-foreground/80">{text.slice(cursor)}</span>);
  return <>{nodes}</>;
}

function ResponseBody({
  body,
  mode,
  search,
}: {
  body: string;
  mode: "pretty" | "raw";
  search?: { query: string; active: number };
}) {
  const [copied, setCopied] = useState(false);

  const handleCopy = () => {
    navigator.clipboard.writeText(body);
    setCopied(true);
    setTimeout(() => setCopied(false), 1800);
  };

  if (!body) {
    return (
      <div className="flex flex-col items-center justify-center h-full text-muted-foreground/40 text-xs gap-2">
        <AlignLeft className="h-6 w-6" />
        <span>No response body</span>
      </div>
    );
  }

  let parsed: unknown = null;
  let isJson = false;
  try {
    parsed = JSON.parse(body);
    isJson = true;
  } catch {
    // not json — show raw
  }

  const searching = !!search?.query;

  return (
    <div className="relative h-full">
      <button
        onClick={handleCopy}
        className="absolute top-3 right-3 z-10 text-muted-foreground hover:text-foreground transition-colors"
      >
        {copied ? <Check className="h-3.5 w-3.5 text-emerald-400" /> : <Copy className="h-3.5 w-3.5" />}
      </button>
      <ScrollArea className="h-full">
        <pre className="p-4 font-mono text-xs leading-relaxed whitespace-pre-wrap break-all">
          {searching
            ? <HighlightedBody text={body} query={search!.query} active={search!.active} />
            : mode === "pretty" && isJson
              ? formatJson(parsed, 0)
              : <span className="text-foreground/80">{body}</span>
          }
        </pre>
      </ScrollArea>
    </div>
  );
}

function formatJson(value: unknown, depth: number): React.ReactNode {
  const indent = "  ".repeat(depth);
  const childIndent = "  ".repeat(depth + 1);

  if (value === null) return <span className="text-muted-foreground">null</span>;
  if (typeof value === "boolean") return <span className="text-amber-400">{String(value)}</span>;
  if (typeof value === "number") return <span className="text-sky-400">{value}</span>;
  if (typeof value === "string") return <span className="text-emerald-400">&quot;{value}&quot;</span>;
  if (Array.isArray(value)) {
    if (value.length === 0) return <span className="text-muted-foreground">{"[]"}</span>;
    return (
      <>
        <span className="text-muted-foreground">{"["}</span>
        {"\n"}
        {value.map((v, i) => (
          <span key={i}>
            {childIndent}{formatJson(v, depth + 1)}{i < value.length - 1 ? <span className="text-muted-foreground">,</span> : ""}{"\n"}
          </span>
        ))}
        {indent}<span className="text-muted-foreground">{"]"}</span>
      </>
    );
  }
  if (typeof value === "object" && value !== null) {
    const entries = Object.entries(value as Record<string, unknown>);
    if (entries.length === 0) return <span className="text-muted-foreground">{"{}"}</span>;
    return (
      <>
        <span className="text-muted-foreground">{"{"}</span>
        {"\n"}
        {entries.map(([k, v], i) => (
          <span key={k}>
            {childIndent}<span className="text-violet-300">&quot;{k}&quot;</span>
            <span className="text-muted-foreground">: </span>
            {formatJson(v, depth + 1)}
            {i < entries.length - 1 ? <span className="text-muted-foreground">,</span> : ""}
            {"\n"}
          </span>
        ))}
        {indent}<span className="text-muted-foreground">{"}"}</span>
      </>
    );
  }
  return <span>{String(value)}</span>;
}

// ─── {{var}} highlighter for the URL bar ──────────────────────────────────

function HighlightVars({ text, map }: { text: string; map: Record<string, string> }) {
  const parts = text.split(/(\{\{\s*[\w.-]+\s*\}\})/g);
  return (
    <>
      {parts.map((p, i) => {
        const m = p.match(/^\{\{\s*([\w.-]+)\s*\}\}$/);
        if (!m) return <span key={i}>{p}</span>;
        const known = Object.prototype.hasOwnProperty.call(map, m[1]);
        return (
          <span key={i} className={known ? "text-primary" : "text-rose-400"} title={known ? map[m[1]] : "unresolved variable"}>
            {p}
          </span>
        );
      })}
    </>
  );
}

// ─── Empty state ───────────────────────────────────────────────────────────

function EmptyState() {
  return (
    <div className="flex h-full items-center justify-center bg-background">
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

  const handleSend = useCallback(async () => {
    if (!selectedApiRequest) return;
    setIsSending(true);
    setResponse(null);
    setExtracted([]);

    const map = buildVarMap(collectionId);
    // Enabled params → overrides, with variables substituted.
    const paramOverrides: Record<string, string> = {};
    const resolvedQuery = params
      .filter((p) => p.enabled && p.key)
      .map((p) => {
        const value = resolveVars(p.value, map);
        paramOverrides[p.key] = value;
        return { name: p.key, value, enabled: true };
      });
    const resolvedHeaders = headers
      .filter((h) => h.enabled && h.key)
      .map((h) => ({ name: h.key, value: resolveVars(h.value, map), enabled: true }));
    const resolvedBody = body.mode === "none" ? undefined : resolveVars(body.content, map);
    const resolvedAuth = toItemAuth(resolveAuthVars(auth, map));

    try {
      const res = (await sendM.mutateAsync({
        id: selectedApiRequest.id,
        params: paramOverrides,
        variables: map,
        environmentId: activeEnvId ?? undefined,
        overrides: {
          url: resolveVars(url, map),
          headers: resolvedHeaders,
          query: resolvedQuery,
          body: resolvedBody,
          auth: resolvedAuth,
        },
      })) as Record<string, unknown>;
      const mock = toMockResponse(res);
      setResponse(mock);
      setResTab("body");
      // Post-response extraction → write into variable scopes.
      const applied = applyExtractions(extractRules, mock.body, collectionId);
      setExtracted(applied);
      if (applied.length) toast.success(`Saved ${applied.map((a) => `{{${a.varName}}}`).join(", ")}`);
    } catch (err) {
      const msg = isApiError(err) ? err.message : err instanceof Error ? err.message : "Request failed";
      setResponse({
        status: 0,
        statusText: "Network Error",
        time: 0,
        size: humanSize(msg),
        body: msg,
        headers: [],
      });
      setResTab("body");
      toast.error(msg);
    } finally {
      setIsSending(false);
    }
  }, [selectedApiRequest, params, headers, body, auth, url, extractRules, collectionId, activeEnvId, sendM]);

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
  const bodyJsonError = body.mode === "json" ? jsonError(body.content) : null;
  const bodyJsonValid = body.mode === "json" && body.content.trim().length > 0 && !bodyJsonError;

  return (
    <div className="flex flex-col h-full overflow-hidden bg-background">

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

            <Button variant="outline" size="sm" className="h-9 shrink-0 text-xs gap-1.5" onClick={handleSave} disabled={putItemsM.isPending}>
              {putItemsM.isPending ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Save className="h-3.5 w-3.5" />}
              Save
            </Button>

            <Button
              size="sm"
              className="h-9 shrink-0 text-xs gap-1.5 min-w-[80px]"
              onClick={handleSend}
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
                {(["none", "json", "form-data", "raw"] as const).map((mode) => (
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
                    {mode}
                  </button>
                ))}
              </div>
              {body.mode === "none" ? (
                <div className="flex flex-col items-center justify-center flex-1 text-muted-foreground/40 text-xs gap-2">
                  <AlignLeft className="h-6 w-6" />
                  <span>This request has no body</span>
                </div>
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

// ─── Auth editor ────────────────────────────────────────────────────────────

function AuthRow({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="flex items-center gap-3">
      <span className="text-xs text-muted-foreground w-24 shrink-0">{label}</span>
      {children}
    </div>
  );
}

function AuthEditor({ auth, onChange }: { auth: RequestAuth; onChange: (a: RequestAuth) => void }) {
  return (
    <ScrollArea className="flex-1">
      <div className="p-4 space-y-4">
        <div className="flex items-center gap-3">
          <span className="text-xs text-muted-foreground w-24 shrink-0">Auth type</span>
          <div className="flex gap-2 flex-wrap">
            {AUTH_TYPES.map((t) => (
              <button
                key={t.type}
                onClick={() => onChange(authForType(t.type))}
                className={cn(
                  "text-xs px-3 py-1.5 rounded border transition-colors",
                  auth.type === t.type
                    ? "bg-primary/10 border-primary/30 text-primary font-medium"
                    : "border-border text-muted-foreground hover:text-foreground"
                )}
              >
                {t.label}
              </button>
            ))}
          </div>
        </div>

        {auth.type === "none" && (
          <p className="text-xs text-muted-foreground/60">This request does not use authentication.</p>
        )}

        {auth.type === "bearer" && (
          <AuthRow label="Token">
            <div className="flex items-center gap-2 flex-1">
              <Lock className="h-3 w-3 text-muted-foreground shrink-0" />
              <Input
                value={auth.token ?? ""}
                onChange={(e) => onChange({ type: "bearer", token: e.target.value })}
                placeholder="Bearer token or {{token}}"
                className="font-mono text-xs h-8"
                spellCheck={false}
              />
            </div>
          </AuthRow>
        )}

        {auth.type === "basic" && (
          <>
            <AuthRow label="Username">
              <Input
                value={auth.username ?? ""}
                onChange={(e) => onChange({ ...auth, username: e.target.value })}
                placeholder="username or {{user}}"
                className="font-mono text-xs h-8"
                spellCheck={false}
              />
            </AuthRow>
            <AuthRow label="Password">
              <Input
                type="password"
                value={auth.password ?? ""}
                onChange={(e) => onChange({ ...auth, password: e.target.value })}
                placeholder="password or {{pass}}"
                className="font-mono text-xs h-8"
                spellCheck={false}
              />
            </AuthRow>
          </>
        )}

        {auth.type === "apiKey" && (
          <>
            <AuthRow label="Key">
              <Input
                value={auth.key ?? ""}
                onChange={(e) => onChange({ ...auth, key: e.target.value })}
                placeholder="X-API-Key"
                className="font-mono text-xs h-8"
                spellCheck={false}
              />
            </AuthRow>
            <AuthRow label="Value">
              <Input
                value={auth.value ?? ""}
                onChange={(e) => onChange({ ...auth, value: e.target.value })}
                placeholder="{{api_key}}"
                className="font-mono text-xs h-8"
                spellCheck={false}
              />
            </AuthRow>
            <AuthRow label="Add to">
              <Select value={auth.in ?? "header"} onValueChange={(v) => onChange({ ...auth, in: (v as "header" | "query") ?? "header" })}>
                <SelectTrigger className="h-8 text-xs w-40"><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="header" className="text-xs">Header</SelectItem>
                  <SelectItem value="query" className="text-xs">Query param</SelectItem>
                </SelectContent>
              </Select>
            </AuthRow>
          </>
        )}

        {auth.type === "oauth2" && (
          <>
            <AuthRow label="Access token">
              <Input
                value={auth.accessToken ?? ""}
                onChange={(e) => onChange({ ...auth, accessToken: e.target.value })}
                placeholder="{{access_token}}"
                className="font-mono text-xs h-8"
                spellCheck={false}
              />
            </AuthRow>
            <AuthRow label="Token URL">
              <Input
                value={auth.tokenUrl ?? ""}
                onChange={(e) => onChange({ ...auth, tokenUrl: e.target.value })}
                placeholder="https://idp/oauth/token"
                className="font-mono text-xs h-8"
                spellCheck={false}
              />
            </AuthRow>
            <div className="grid grid-cols-2 gap-3">
              <AuthRow label="Client ID">
                <Input value={auth.clientId ?? ""} onChange={(e) => onChange({ ...auth, clientId: e.target.value })} className="font-mono text-xs h-8" spellCheck={false} />
              </AuthRow>
              <AuthRow label="Secret">
                <Input type="password" value={auth.clientSecret ?? ""} onChange={(e) => onChange({ ...auth, clientSecret: e.target.value })} className="font-mono text-xs h-8" spellCheck={false} />
              </AuthRow>
            </div>
            <AuthRow label="Scope">
              <Input value={auth.scope ?? ""} onChange={(e) => onChange({ ...auth, scope: e.target.value })} placeholder="read write" className="font-mono text-xs h-8" spellCheck={false} />
            </AuthRow>
          </>
        )}
      </div>
    </ScrollArea>
  );
}

function authForType(type: AuthType): RequestAuth {
  switch (type) {
    case "bearer": return { type: "bearer", token: "" };
    case "basic": return { type: "basic", username: "", password: "" };
    case "apiKey": return { type: "apiKey", key: "", value: "", in: "header" };
    case "oauth2": return { type: "oauth2" };
    default: return { type: "none" };
  }
}

/** Substitute {{vars}} inside every string field of an auth block. */
function resolveAuthVars(auth: RequestAuth, map: Record<string, string>): RequestAuth {
  const r = (s?: string) => (s === undefined ? undefined : resolveVars(s, map));
  switch (auth.type) {
    case "bearer": return { type: "bearer", token: r(auth.token) };
    case "basic": return { type: "basic", username: r(auth.username), password: r(auth.password) };
    case "apiKey": return { type: "apiKey", key: r(auth.key), value: r(auth.value), in: auth.in };
    case "oauth2": return { type: "oauth2", accessToken: r(auth.accessToken), tokenUrl: r(auth.tokenUrl), clientId: r(auth.clientId), clientSecret: r(auth.clientSecret), scope: r(auth.scope) };
    default: return { type: "none" };
  }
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
