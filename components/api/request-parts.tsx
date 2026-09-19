"use client";

// The pieces a request editor is made of, shared by the request tool
// (`/api/request`, a saved collection item) and the API catalog's "Try it"
// (`/api-catalog/[ref]`, an operation read out of a specification).
//
// The two screens frame different questions — one edits a request you own, the
// other exercises one somebody documented — but a header row is a header row and
// a 401 looks the same either way. Anything that would otherwise be typed twice
// and drift lives here; the send helpers themselves are in `lib/api-send.ts`.

import { useEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { ScrollArea } from "@/components/ui/scroll-area";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
  AUTH_TYPES,
  authForType,
  formRows,
  matchIndices,
  serializeFormRows,
  type ResolvedSendMode,
  type SendMode,
} from "@/lib/api-send";
import { isLocalHost } from "@/lib/api-browser-send";
import { toast } from "@/components/api/toast";
import { isApiError } from "@/lib/api";
import {
  useAllowEgressHost,
  useCanGovernEgress,
  useEgressAllowlist,
} from "@/hooks/api/useEgress";
import type { AuthType, KeyValue, RequestAuth, RequestBody } from "@/lib/api-collections";
import { cn } from "@/lib/utils";
import {
  AlignLeft,
  ArrowDown,
  ShieldCheck,
  ArrowUp,
  Check,
  ChevronDown,
  Copy,
  List,
  Lock,
  MonitorSmartphone,
  Plus,
  Loader2,
  Search,
  Server,
  Trash2,
  Wand2,
  X,
} from "lucide-react";

// ─── Find bar ──────────────────────────────────────────────────────────────

/** Compact find bar: query input, match count, prev/next, close. */
export function SearchBar({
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
    <div className="surface-highlight absolute right-3 top-2 z-20 flex items-center gap-1 rounded-md border border-border-strong bg-card/95 px-1.5 py-1 backdrop-blur">
      <Search className="size-3 shrink-0 text-fg-subtle" />
      <input
        ref={inputRef}
        value={query}
        onChange={(e) => onQuery(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Enter") { e.preventDefault(); e.shiftKey ? onPrev() : onNext(); }
          if (e.key === "Escape") { e.preventDefault(); onClose(); }
        }}
        placeholder="Find"
        className="w-32 bg-transparent text-xs outline-none placeholder:text-fg-subtle"
        spellCheck={false}
      />
      <span className="w-12 shrink-0 text-right text-[11px] tabular-nums text-fg-subtle">
        {count ? `${active + 1}/${count}` : "0/0"}
      </span>
      <button onClick={onPrev} disabled={!count} className="shrink-0 text-fg-subtle hover:text-foreground disabled:opacity-30">
        <ArrowUp className="size-3" />
      </button>
      <button onClick={onNext} disabled={!count} className="shrink-0 text-fg-subtle hover:text-foreground disabled:opacity-30">
        <ArrowDown className="size-3" />
      </button>
      <button onClick={onClose} className="shrink-0 text-fg-subtle hover:text-foreground">
        <X className="size-3" />
      </button>
    </div>
  );
}


// ─── When the browser refuses to show a response ───────────────────────────

/**
 * The way out of a CORS refusal.
 *
 * A browser send is subject to the target's `Access-Control-Allow-Origin`, and a
 * service that sends none cannot be read from this page at all — the request
 * succeeded, the browser threw the answer away. The server proxy has no origin,
 * so it can read that same response; what stops it is the SSRF guard, which
 * refuses private and loopback hosts until the workspace allow-lists one
 * (§22.4). So the offer is exactly that: allow the host, then resend from the
 * server.
 *
 * Two honesty rules. It never claims the server WILL reach the host — a deployed
 * API server's `localhost` is a different machine than the reader's, and only
 * trying settles it. And a member who cannot change the allow-list is told who
 * can, instead of being handed a button that answers 403.
 */
export function BrowserBlockedNotice({
  host,
  onSendFromServer,
}: {
  host: string;
  /** Resend, from the server this time. */
  onSendFromServer: () => void;
}) {
  const canGovern = useCanGovernEgress();
  const isPrivate = isLocalHost(host);
  // The list is only needed to know whether the host is already opted in; a
  // viewer may read it, so this does not depend on being an admin.
  const { data } = useEgressAllowlist(isPrivate);
  const allow = useAllowEgressHost();

  const bareHost = host.replace(/^\[|\]$/g, "");
  const allowed = (data?.items ?? []).some((e) => e.host.toLowerCase() === bareHost.toLowerCase());

  const allowThenSend = async () => {
    try {
      await allow.mutateAsync(bareHost);
      toast.success(`${bareHost} is now allowed for server-side sends.`);
      onSendFromServer();
    } catch (err) {
      toast.error(isApiError(err) ? err.message : `Could not allow ${bareHost}.`);
    }
  };

  return (
    <div className="flex shrink-0 items-start gap-2 border-b border-border bg-warn/12 px-4 py-2 text-[11px] text-warn">
      <ShieldCheck className="mt-0.5 size-3.5 shrink-0" />
      <div className="min-w-0 space-y-1">
        <p>
          The request went through — only the browser would not let this page read the answer. Either add{" "}
          <code className="font-mono">Access-Control-Allow-Origin</code> to{" "}
          <span>{bareHost}</span>, or have the server fetch it instead: the proxy has no origin,
          so CORS does not apply to it.
        </p>
        {!isPrivate ? (
          <button
            onClick={onSendFromServer}
            className="rounded border border-warn/40 px-2 py-0.5 font-medium transition-colors hover:bg-warn/15"
          >
            Send it from the server
          </button>
        ) : allowed ? (
          <div className="space-y-1">
            <p className="text-warn/80">
              <span>{bareHost}</span> is already allowed for server-side sends. It will still only
              work if the server runs where that host resolves — its own <code className="font-mono">localhost</code> is
              not yours.
            </p>
            <button
              onClick={onSendFromServer}
              className="rounded border border-warn/40 px-2 py-0.5 font-medium transition-colors hover:bg-warn/15"
            >
              Send it from the server
            </button>
          </div>
        ) : canGovern ? (
          <div className="space-y-1">
            <p className="text-warn/80">
              The server refuses private and loopback addresses by default. Allowing{" "}
              <span>{bareHost}</span> lets anyone in this workspace have the server fetch it, so
              it is an admin decision — and it only helps when the server runs on the machine that host belongs to.
            </p>
            <button
              onClick={allowThenSend}
              disabled={allow.isPending}
              className="inline-flex items-center gap-1.5 rounded border border-warn/40 px-2 py-0.5 font-medium transition-colors hover:bg-warn/15 disabled:opacity-50"
            >
              {allow.isPending && <Loader2 className="size-3 animate-spin" />}
              Allow {bareHost} and send from the server
            </button>
          </div>
        ) : (
          <p className="text-warn/80">
            <span>{bareHost}</span> is a private address, which the server refuses unless a
            workspace admin allows it — Settings → Server Egress.
          </p>
        )}
      </div>
    </div>
  );
}

// ─── Key-Value editor ──────────────────────────────────────────────────────

function KVRow({
  row,
  index,
  onChange,
  onDelete,
  locked,
}: {
  row: KeyValue;
  index: number;
  onChange: (i: number, field: keyof KeyValue, value: string | boolean) => void;
  onDelete: (i: number) => void;
  locked?: boolean;
}) {
  return (
    <div className={cn("group flex h-9 items-center gap-2 border-b border-border px-3 text-xs", !row.enabled && "opacity-40")}>
      <input
        type="checkbox"
        checked={row.enabled}
        onChange={(e) => onChange(index, "enabled", e.target.checked)}
        className="size-3.5 rounded accent-primary shrink-0 cursor-pointer"
      />
      <input
        value={row.key}
        onChange={(e) => onChange(index, "key", e.target.value)}
        placeholder="Key"
        readOnly={locked}
        title={locked ? "Declared by the specification" : undefined}
        className={cn(
          "min-w-0 flex-1 bg-transparent text-xs text-foreground outline-none placeholder:text-fg-subtle",
          locked && "cursor-default text-muted-foreground",
        )}
        spellCheck={false}
      />
      <span className="shrink-0 text-fg-subtle/60">:</span>
      <input
        value={row.value}
        onChange={(e) => onChange(index, "value", e.target.value)}
        placeholder={row.description || "Value"}
        className="flex-1 bg-transparent text-xs outline-none placeholder:text-fg-subtle min-w-0 text-muted-foreground"
        spellCheck={false}
      />
      {locked ? (
        <span className="w-3 shrink-0" />
      ) : (
        <button
          onClick={() => onDelete(index)}
          className="shrink-0 text-fg-subtle opacity-0 transition-opacity hover:text-error hover:!opacity-100 group-hover:opacity-60"
        >
          <Trash2 className="size-3" />
        </button>
      )}
    </div>
  );
}

export function KVTable({
  rows,
  onChange,
  onDelete,
  onAdd,
  placeholder,
  /** Rows whose key came from a specification — the name is not the user's to edit. */
  lockedKeys,
}: {
  rows: KeyValue[];
  onChange: (i: number, field: keyof KeyValue, value: string | boolean) => void;
  onDelete: (i: number) => void;
  onAdd: () => void;
  placeholder?: string;
  lockedKeys?: Set<string>;
}) {
  return (
    <div className="flex flex-col h-full">
      <div className="flex items-center border-b border-border bg-elev-2 px-3 py-2 text-[11px] text-fg-subtle">
        <span className="mr-2 w-4 shrink-0" />
        <span className="flex-1">key</span>
        <span className="mr-2 w-2" />
        <span className="flex-1">value</span>
        <span className="w-5" />
      </div>
      <ScrollArea className="flex-1">
        {rows.length === 0 ? (
          <div className="flex flex-col items-center justify-center gap-2 py-10 text-xs text-fg-subtle">
            <List className="size-6" />
            <span>{placeholder ?? "No items"}</span>
          </div>
        ) : (
          rows.map((row, i) => (
            <KVRow
              key={i}
              row={row}
              index={i}
              onChange={onChange}
              onDelete={onDelete}
              locked={lockedKeys?.has(row.key)}
            />
          ))
        )}
      </ScrollArea>
      <div className="shrink-0 border-t border-border p-2">
        <Button variant="ghost" size="sm" className="h-7 gap-1.5 text-xs" onClick={onAdd}>
          <Plus className="size-3" />
          Add
        </Button>
      </div>
    </div>
  );
}

// ─── Form body (rows, not free text) ──────────────────────────────────────

/**
 * A form body is key/value pairs, so it is edited as key/value pairs — the same
 * table Params and Headers use. The rows are the source of truth; `content`
 * keeps the urlencoded serialization beside them so the body is still readable
 * as text (and so an item saved before this still round-trips).
 */
export function FormBodyTable({
  body,
  onChange,
}: {
  body: RequestBody;
  onChange: (body: RequestBody) => void;
}) {
  const rows = formRows(body);
  const commit = (next: KeyValue[]) => onChange({ ...body, form: next, content: serializeFormRows(next) });
  const serialized = serializeFormRows(rows);

  return (
    <div className="flex flex-col h-full min-h-0">
      <KVTable
        rows={rows}
        onChange={(i, field, value) => commit(rows.map((r, idx) => (idx === i ? { ...r, [field]: value } : r)))}
        onDelete={(i) => commit(rows.filter((_, idx) => idx !== i))}
        onAdd={() => commit([...rows, { key: "", value: "", enabled: true }])}
        placeholder={body.mode === "form-data" ? "No form fields" : "No urlencoded fields"}
      />
      <div className="shrink-0 border-t border-border px-3 py-1.5 text-[11px] text-fg-subtle">
        {body.mode === "form-data" ? (
          <span>
            Sent as <code className="font-mono">multipart/form-data</code> — text values only, no file parts.
          </span>
        ) : serialized ? (
          <span className="block truncate font-mono text-muted-foreground">{serialized}</span>
        ) : (
          <span>
            Sent as <code className="font-mono">application/x-www-form-urlencoded</code>.
          </span>
        )}
      </div>
    </div>
  );
}

// ─── Response body viewer ──────────────────────────────────────────────────

/** Raw text with case-insensitive matches wrapped in <mark>; active match gets a ref for scroll-into-view. */
function HighlightedBody({ text, query, active }: { text: string; query: string; active: number }) {
  const idxs = matchIndices(text, query);
  const activeRef = useRef<HTMLElement | null>(null);

  useEffect(() => {
    activeRef.current?.scrollIntoView({ block: "center", behavior: "smooth" });
  }, [active, query]);

  if (!idxs.length) return <span className="text-foreground">{text}</span>;

  const nodes: React.ReactNode[] = [];
  let cursor = 0;
  idxs.forEach((start, n) => {
    const end = start + query.length;
    if (start > cursor) nodes.push(<span key={`t${cursor}`} className="text-foreground">{text.slice(cursor, start)}</span>);
    const isActive = n === active;
    nodes.push(
      <mark
        key={`m${start}`}
        ref={isActive ? (el) => { activeRef.current = el; } : undefined}
        className={cn("rounded-sm", isActive ? "bg-warn text-background" : "bg-warn/30 text-foreground")}
      >
        {text.slice(start, end)}
      </mark>
    );
    cursor = end;
  });
  if (cursor < text.length) nodes.push(<span key={`t${cursor}`} className="text-foreground">{text.slice(cursor)}</span>);
  return <>{nodes}</>;
}

export function ResponseBody({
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
      <div className="flex h-full flex-col items-center justify-center gap-2 text-xs text-fg-subtle">
        <AlignLeft className="size-6" />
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
        className="absolute right-3 top-3 z-10 text-fg-subtle transition-colors hover:text-foreground"
      >
        {copied ? <Check className="size-3.5 text-ok" /> : <Copy className="size-3.5" />}
      </button>
      <ScrollArea className="h-full">
        <pre className="whitespace-pre-wrap break-all p-4 font-mono text-xs leading-5">
          {searching
            ? <HighlightedBody text={body} query={search!.query} active={search!.active} />
            : mode === "pretty" && isJson
              ? formatJson(parsed, 0)
              : <span className="text-muted-foreground">{body}</span>
          }
        </pre>
      </ScrollArea>
    </div>
  );
}

export function formatJson(value: unknown, depth: number): React.ReactNode {
  const indent = "  ".repeat(depth);
  const childIndent = "  ".repeat(depth + 1);

  if (value === null) return <span className="text-primary">null</span>;
  if (typeof value === "boolean") return <span className="text-primary">{String(value)}</span>;
  if (typeof value === "number") return <span className="text-foreground">{value}</span>;
  if (typeof value === "string") return <span className="text-ok">&quot;{value}&quot;</span>;
  if (Array.isArray(value)) {
    if (value.length === 0) return <span className="text-fg-subtle">{"[]"}</span>;
    return (
      <>
        <span className="text-fg-subtle">{"["}</span>
        {"\n"}
        {value.map((v, i) => (
          <span key={i}>
            {childIndent}{formatJson(v, depth + 1)}{i < value.length - 1 ? <span className="text-fg-subtle">,</span> : ""}{"\n"}
          </span>
        ))}
        {indent}<span className="text-fg-subtle">{"]"}</span>
      </>
    );
  }
  if (typeof value === "object" && value !== null) {
    const entries = Object.entries(value as Record<string, unknown>);
    if (entries.length === 0) return <span className="text-fg-subtle">{"{}"}</span>;
    return (
      <>
        <span className="text-fg-subtle">{"{"}</span>
        {"\n"}
        {entries.map(([k, v], i) => (
          <span key={k}>
            {childIndent}<span className="text-foreground">&quot;{k}&quot;</span>
            <span className="text-fg-subtle">: </span>
            {formatJson(v, depth + 1)}
            {i < entries.length - 1 ? <span className="text-fg-subtle">,</span> : ""}
            {"\n"}
          </span>
        ))}
        {indent}<span className="text-fg-subtle">{"}"}</span>
      </>
    );
  }
  return <span>{String(value)}</span>;
}

// ─── {{var}} highlighter for the URL bar ───────────────────────────────────

export function HighlightVars({ text, map }: { text: string; map: Record<string, string> }) {
  const parts = text.split(/(\{\{\s*[\w.-]+\s*\}\})/g);
  return (
    <>
      {parts.map((p, i) => {
        const m = p.match(/^\{\{\s*([\w.-]+)\s*\}\}$/);
        if (!m) return <span key={i}>{p}</span>;
        const known = Object.prototype.hasOwnProperty.call(map, m[1]);
        return (
          <span key={i} className={known ? "text-primary" : "text-error"} title={known ? map[m[1]] : "unresolved variable"}>
            {p}
          </span>
        );
      })}
    </>
  );
}

// ─── Where the request is sent from ────────────────────────────────────────

/**
 * The mode picker. `auto` is a rule rather than a destination, so the trigger
 * shows which side it landed on AND that it was chosen — a surprising route is
 * never silent.
 */
export function SendModeMenu({
  mode,
  effective,
  onChange,
  className,
}: {
  mode: SendMode;
  effective: ResolvedSendMode;
  onChange: (mode: SendMode) => void;
  className?: string;
}) {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        className={cn(
          "inline-flex h-9 shrink-0 cursor-pointer select-none items-center gap-1.5 rounded-md border px-2.5 text-xs outline-none transition-colors focus-visible:ring-1 focus-visible:ring-ring",
          effective === "browser"
            ? "border-transparent bg-warn/12 text-warn"
            : "border-border bg-elev-3 text-muted-foreground hover:border-border-strong hover:text-foreground",
          className,
        )}
        title={
          mode === "auto"
            ? `Automatic — this URL will be sent from the ${effective}`
            : "Where the request is sent from"
        }
      >
        {effective === "browser" ? <MonitorSmartphone className="size-3.5" /> : <Server className="size-3.5" />}
        {effective === "browser" ? "Browser" : "Server"}
        {mode === "auto" && <span className="text-[11px] opacity-60">auto</span>}
        <ChevronDown className="size-3 shrink-0" />
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-80">
        <DropdownMenuItem onClick={() => onChange("auto")} className="flex-col items-start gap-0.5 py-2 cursor-pointer">
          <span className="flex items-center gap-1.5 text-xs font-medium">
            <Wand2 className="size-3.5" />
            Automatic
            {mode === "auto" && <Check className="size-3 text-ok" />}
          </span>
          <span className="text-[11px] text-fg-subtle">
            localhost and private addresses go from this browser, because nothing else can reach them.
            Everything else goes through the server.
          </span>
        </DropdownMenuItem>
        <DropdownMenuItem onClick={() => onChange("server")} className="flex-col items-start gap-0.5 py-2 cursor-pointer">
          <span className="flex items-center gap-1.5 text-xs font-medium">
            <Server className="size-3.5" />
            Always the server
            {mode === "server" && <Check className="size-3 text-ok" />}
          </span>
          <span className="text-[11px] text-fg-subtle">
            No CORS — the proxy has no origin. Cannot reach your own machine or a private network.
          </span>
        </DropdownMenuItem>
        <DropdownMenuItem onClick={() => onChange("browser")} className="flex-col items-start gap-0.5 py-2 cursor-pointer">
          <span className="flex items-center gap-1.5 text-xs font-medium">
            <MonitorSmartphone className="size-3.5" />
            Always this browser
            {mode === "browser" && <Check className="size-3 text-ok" />}
          </span>
          <span className="text-[11px] text-fg-subtle">
            Reaches localhost and your LAN. The target must allow this page with CORS headers.
          </span>
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

// ─── Auth editor ───────────────────────────────────────────────────────────

function AuthRow({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="flex items-center gap-3">
      <span className="w-24 shrink-0 text-[11px] text-fg-subtle">{label}</span>
      {children}
    </div>
  );
}

export function AuthEditor({
  auth,
  onChange,
  /** What the specification says this operation expects, when something does. */
  note,
}: {
  auth: RequestAuth;
  onChange: (a: RequestAuth) => void;
  note?: React.ReactNode;
}) {
  return (
    <ScrollArea className="flex-1">
      <div className="p-4 space-y-4">
        {note && <div className="text-[11px] text-fg-subtle">{note}</div>}
        <div className="flex items-center gap-3">
          <span className="w-24 shrink-0 text-[11px] text-fg-subtle">Auth type</span>
          <div className="flex flex-wrap gap-1.5">
            {AUTH_TYPES.map((t) => (
              <button
                key={t.type}
                onClick={() => onChange(authForType(t.type))}
                className={cn(
                  "rounded-md px-2 py-1 text-xs transition-colors duration-200",
                  auth.type === t.type ? "bg-elev-3 text-foreground" : "text-fg-subtle hover:text-foreground"
                )}
              >
                {t.label}
              </button>
            ))}
          </div>
        </div>

        {auth.type === "none" && (
          <p className="text-xs text-fg-subtle">This request does not use authentication.</p>
        )}

        {auth.type === "bearer" && (
          <AuthRow label="Token">
            <div className="flex items-center gap-2 flex-1">
              <Lock className="size-3 shrink-0 text-fg-subtle" />
              <Input
                value={auth.token ?? ""}
                onChange={(e) => onChange({ type: "bearer", token: e.target.value })}
                placeholder="Bearer token or {{token}}"
                className="h-8 text-xs"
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
                className="h-8 text-xs"
                spellCheck={false}
              />
            </AuthRow>
            <AuthRow label="Password">
              <Input
                type="password"
                value={auth.password ?? ""}
                onChange={(e) => onChange({ ...auth, password: e.target.value })}
                placeholder="password or {{pass}}"
                className="h-8 text-xs"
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
                className="h-8 text-xs"
                spellCheck={false}
              />
            </AuthRow>
            <AuthRow label="Value">
              <Input
                value={auth.value ?? ""}
                onChange={(e) => onChange({ ...auth, value: e.target.value })}
                placeholder="{{api_key}}"
                className="h-8 text-xs"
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
                className="h-8 text-xs"
                spellCheck={false}
              />
            </AuthRow>
            <AuthRow label="Token URL">
              <Input
                value={auth.tokenUrl ?? ""}
                onChange={(e) => onChange({ ...auth, tokenUrl: e.target.value })}
                placeholder="https://idp/oauth/token"
                className="h-8 text-xs"
                spellCheck={false}
              />
            </AuthRow>
            <div className="grid grid-cols-2 gap-3">
              <AuthRow label="Client ID">
                <Input value={auth.clientId ?? ""} onChange={(e) => onChange({ ...auth, clientId: e.target.value })} className="h-8 text-xs" spellCheck={false} />
              </AuthRow>
              <AuthRow label="Secret">
                <Input type="password" value={auth.clientSecret ?? ""} onChange={(e) => onChange({ ...auth, clientSecret: e.target.value })} className="h-8 text-xs" spellCheck={false} />
              </AuthRow>
            </div>
            <AuthRow label="Scope">
              <Input value={auth.scope ?? ""} onChange={(e) => onChange({ ...auth, scope: e.target.value })} placeholder="read write" className="h-8 text-xs" spellCheck={false} />
            </AuthRow>
          </>
        )}
      </div>
    </ScrollArea>
  );
}

export type { AuthType };
