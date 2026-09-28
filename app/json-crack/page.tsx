"use client";

import "reactflow/dist/style.css";
import { useState, useMemo, useCallback, memo, useRef, useEffect } from "react";
import ReactFlow, {
  ReactFlowProvider,
  useNodesState,
  useEdgesState,
  useReactFlow,
  Background,
  BackgroundVariant,
  Handle,
  Position,
  type NodeTypes,
  type Node,
  type Edge,
  type ReactFlowInstance,
} from "reactflow";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { EmptyState, StatusPill } from "@/components/ops";
import { DiscoverFrame } from "@/components/query/DiscoverFrame";
import {
  Braces,
  Search,
  X,
  AlertCircle,
  WrapText,
  Copy,
  Check,
  Hash,
  ToggleLeft,
  Type,
  Brackets,
  Minus,
  ChevronDown,
  ChevronRight,
  Maximize2,
  Minimize2,
  ScanSearch,
} from "lucide-react";
import { cn } from "@/lib/utils";

// ─── Types ──────────────────────────────────────────────────────────────────

type JsonValue =
  | string
  | number
  | boolean
  | null
  | JsonValue[]
  | { [k: string]: JsonValue };

type ValueType = "string" | "number" | "boolean" | "null" | "object" | "array";

// ─── Helpers ────────────────────────────────────────────────────────────────

function getType(v: JsonValue): ValueType {
  if (v === null) return "null";
  if (Array.isArray(v)) return "array";
  return typeof v as ValueType;
}

function getEntries(v: JsonValue): [string, JsonValue][] {
  if (Array.isArray(v)) return (v as JsonValue[]).map((item, i) => [String(i), item]);
  if (v !== null && typeof v === "object")
    return Object.entries(v as Record<string, JsonValue>);
  return [];
}

function countMatches(v: JsonValue, q: string): number {
  if (!q) return 0;
  const ql = q.toLowerCase();
  let n = 0;
  function walk(val: JsonValue, key?: string) {
    if (key && key.toLowerCase().includes(ql)) n++;
    if (val === null || typeof val === "boolean") {
      if (String(val).includes(ql)) n++;
    } else if (typeof val === "string" && val.toLowerCase().includes(ql)) {
      n++;
    } else if (typeof val === "number" && String(val).includes(ql)) {
      n++;
    } else if (Array.isArray(val)) {
      val.forEach((item, i) => walk(item, String(i)));
    } else if (typeof val === "object" && val !== null) {
      Object.entries(val as Record<string, JsonValue>).forEach(([k, item]) =>
        walk(item, k)
      );
    }
  }
  walk(v);
  return n;
}

// ─── Styling maps ────────────────────────────────────────────────────────────

// Syntax colouring on the Monaco palette (STYLING_WEB.md §5.8): strings ok-green,
// keywords (true/false) teal, numbers fg, everything else muted — never the
// status tones, which would read as state.
const TYPE_COLOR: Record<ValueType, string> = {
  string: "text-ok",
  number: "text-foreground",
  boolean: "text-primary",
  null: "text-fg-subtle italic",
  object: "text-muted-foreground",
  array: "text-muted-foreground",
};

const TYPE_BADGE = "bg-elev-3 text-fg-subtle";

const TYPE_ICON: Record<ValueType, React.ElementType> = {
  string: Type,
  number: Hash,
  boolean: ToggleLeft,
  null: Minus,
  object: Braces,
  array: Brackets,
};

// ─── Layout algorithm ────────────────────────────────────────────────────────

const NW = 228;   // node width
const NH = 60;    // node height estimate (matches rendered height)
const HG = 72;    // horizontal gap between depth columns
const VG = 16;    // vertical gap between siblings

interface LayoutNode {
  id: string;
  children: LayoutNode[];
}

// Vertical (left→right) layout: each depth is a column, siblings stack downward.
function subtreeHeight(n: LayoutNode, memo: Map<string, number>): number {
  if (memo.has(n.id)) return memo.get(n.id)!;
  if (!n.children.length) { memo.set(n.id, NH); return NH; }
  const total =
    n.children.reduce((s, c) => s + subtreeHeight(c, memo) + VG, 0) -
    VG;
  const h = Math.max(NH, total);
  memo.set(n.id, h);
  return h;
}

function layoutTree(
  n: LayoutNode,
  x: number,
  cy: number,
  heights: Map<string, number>,
  out: Map<string, { x: number; y: number }>
) {
  out.set(n.id, { x, y: cy - NH / 2 });
  if (!n.children.length) return;
  const total =
    n.children.reduce((s, c) => s + heights.get(c.id)! + VG, 0) - VG;
  let y = cy - total / 2;
  n.children.forEach((c) => {
    const ch = heights.get(c.id)!;
    layoutTree(c, x + NW + HG, y + ch / 2, heights, out);
    y += ch + VG;
  });
}

// ─── Graph builder ───────────────────────────────────────────────────────────

interface NodeData {
  nodeKey: string | null;
  value: JsonValue;
  type: ValueType;
  isExpandable: boolean;
  childCount: number;
  isCollapsed: boolean;
  isRoot: boolean;
  searchQuery: string;
  onToggle: () => void;
}

function buildGraph(
  root: JsonValue,
  collapsed: Set<string>,
  searchQuery: string,
  onToggle: (id: string) => void
): { nodes: Node<NodeData>[]; edges: Edge[] } {
  // 1. Flatten JSON into a list of nodes (respecting collapsed)
  type Flat = {
    id: string;
    parentId: string | null;
    nodeKey: string | null;
    value: JsonValue;
    type: ValueType;
    isExpandable: boolean;
    childCount: number;
  };
  const flat: Flat[] = [];

  function flatten(
    v: JsonValue,
    key: string | null,
    parentId: string | null,
    id: string
  ) {
    const type = getType(v);
    const isExpandable = type === "object" || type === "array";
    const entries = isExpandable ? getEntries(v) : [];
    flat.push({ id, parentId, nodeKey: key, value: v, type, isExpandable, childCount: entries.length });
    if (isExpandable && !collapsed.has(id)) {
      entries.forEach(([k, child]) => flatten(child, k, id, `${id}.${k}`));
    }
  }
  flatten(root, null, null, "root");

  // 2. Build layout tree structure
  const childMap = new Map<string, string[]>();
  flat.forEach((n) => {
    if (!childMap.has(n.id)) childMap.set(n.id, []);
    if (n.parentId) {
      if (!childMap.has(n.parentId)) childMap.set(n.parentId, []);
      childMap.get(n.parentId)!.push(n.id);
    }
  });

  function buildLayoutNode(id: string): LayoutNode {
    return { id, children: (childMap.get(id) ?? []).map(buildLayoutNode) };
  }
  const layoutRoot = buildLayoutNode("root");
  const heights = new Map<string, number>();
  subtreeHeight(layoutRoot, heights);
  const positions = new Map<string, { x: number; y: number }>();
  layoutTree(layoutRoot, 0, 0, heights, positions);

  // 3. Build React Flow nodes & edges
  const nodes: Node<NodeData>[] = flat.map((n) => ({
    id: n.id,
    type: "jsonNode",
    position: positions.get(n.id) ?? { x: 0, y: 0 },
    data: {
      nodeKey: n.nodeKey,
      value: n.value,
      type: n.type,
      isExpandable: n.isExpandable,
      childCount: n.childCount,
      isCollapsed: collapsed.has(n.id),
      isRoot: n.id === "root",
      searchQuery,
      onToggle: () => onToggle(n.id),
    },
  }));

  const edges: Edge[] = flat
    .filter((n) => n.parentId !== null)
    .map((n) => ({
      id: `e:${n.parentId}→${n.id}`,
      source: n.parentId!,
      target: n.id,
      type: "smoothstep",
      style: { stroke: "var(--fg-subtle)", strokeOpacity: 0.45, strokeWidth: 1.5 },
    }));

  return { nodes, edges };
}

// ─── Custom node component ───────────────────────────────────────────────────

const JsonCrackNode = memo(function JsonCrackNode({
  data,
}: {
  data: NodeData;
}) {
  const {
    nodeKey,
    value,
    type,
    isExpandable,
    childCount,
    isCollapsed,
    isRoot,
    searchQuery,
    onToggle,
  } = data;

  const TypeIcon = TYPE_ICON[type];
  const q = searchQuery.toLowerCase();
  const keyHit = !!nodeKey && !!q && nodeKey.toLowerCase().includes(q);
  const isLeaf = !isExpandable;
  const rawVal =
    type === "string" ? `"${value as string}"` : String(value);
  const valHit = isLeaf && !!q && rawVal.toLowerCase().includes(q);
  const highlighted = keyHit || valHit;

  return (
    <div
      style={{ width: NW }}
      className={cn(
        "surface-highlight overflow-hidden rounded-lg border bg-card text-card-foreground",
        highlighted
          ? "border-primary/60"
          : isRoot
          ? "border-border-strong"
          : "border-border"
      )}
    >
      {/* Target handle */}
      {!isRoot && (
        <Handle
          type="target"
          position={Position.Left}
          style={{ opacity: 0, pointerEvents: "none", width: 1, height: 1 }}
        />
      )}

      {/* Header row: icon + key + type badge */}
      <div
        className={cn(
          "flex items-center gap-1.5 px-2.5 pt-2 pb-1.5",
          isExpandable && childCount > 0 && "border-b border-border"
        )}
      >
        <TypeIcon
          className={cn("size-3 shrink-0", TYPE_COLOR[type])}
        />

        <span
          className={cn(
            "flex-1 truncate text-[11px] font-medium",
            isRoot
              ? "text-fg-subtle"
              : keyHit
              ? "text-primary"
              : "text-foreground"
          )}
        >
          {isRoot ? "root" : (nodeKey ?? "—")}
        </span>

        <span
          className={cn(
            "inline-flex h-4 shrink-0 items-center rounded px-1 text-[11px] leading-none tabular-nums",
            TYPE_BADGE
          )}
        >
          {isExpandable
            ? type === "array"
              ? `[${childCount}]`
              : `{${childCount}}`
            : type}
        </span>
      </div>

      {/* Leaf value */}
      {isLeaf && (
        <div
          className={cn(
            "px-2.5 py-1.5 text-[11px] tabular-nums truncate",
            TYPE_COLOR[type],
            valHit && "bg-primary/10"
          )}
        >
          {rawVal}
        </div>
      )}

      {/* Expand / collapse control */}
      {isExpandable && childCount > 0 && (
        <button
          className="flex w-full items-center gap-1.5 px-2.5 py-1.5 text-[11px] text-fg-subtle transition-colors duration-200 hover:bg-elev-3 hover:text-foreground"
          onClick={onToggle}
        >
          {isCollapsed ? (
            <ChevronRight className="size-3 shrink-0" />
          ) : (
            <ChevronDown className="size-3 shrink-0" />
          )}
          {isCollapsed
            ? `expand ${childCount} ${type === "array" ? "items" : "keys"}`
            : "collapse"}
        </button>
      )}

      {/* Empty expandable */}
      {isExpandable && childCount === 0 && (
        <div className="px-2.5 py-1.5 text-[11px] italic text-fg-subtle">
          {type === "array" ? "empty array" : "empty object"}
        </div>
      )}

      {/* Source handle */}
      <Handle
        type="source"
        position={Position.Right}
        style={{ opacity: 0, pointerEvents: "none", width: 1, height: 1 }}
      />
    </div>
  );
});

const nodeTypes: NodeTypes = { jsonNode: JsonCrackNode };

// ─── Flow canvas (must be inside ReactFlowProvider) ──────────────────────────

function FlowCanvas({
  parsed,
  collapsed,
  searchQuery,
  onToggle,
  onInit,
}: {
  parsed: JsonValue;
  collapsed: Set<string>;
  searchQuery: string;
  onToggle: (id: string) => void;
  onInit: (instance: ReactFlowInstance) => void;
}) {
  const { fitView } = useReactFlow();
  const [nodes, setNodes, onNodesChange] = useNodesState<NodeData>([]);
  const [edges, setEdges] = useEdgesState([]);
  const fitRef = useRef(fitView);
  fitRef.current = fitView;

  useEffect(() => {
    const g = buildGraph(parsed, collapsed, searchQuery, onToggle);
    setNodes(g.nodes);
    setEdges(g.edges);
    const t = setTimeout(
      () => fitRef.current({ padding: 0.18, duration: 350 }),
      60
    );
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [parsed, collapsed, searchQuery, onToggle]);

  return (
    <ReactFlow
      nodes={nodes}
      edges={edges}
      onNodesChange={onNodesChange}
      nodeTypes={nodeTypes}
      onInit={onInit}
      fitView
      fitViewOptions={{ padding: 0.18 }}
      proOptions={{ hideAttribution: true }}
      minZoom={0.08}
      maxZoom={2}
      defaultEdgeOptions={{
        type: "smoothstep",
        style: { stroke: "var(--fg-subtle)", strokeOpacity: 0.45, strokeWidth: 1.5 },
      }}
    >
      <Background
        variant={BackgroundVariant.Dots}
        gap={20}
        size={1}
        color="var(--border)"
      />
    </ReactFlow>
  );
}

// ─── Sample JSON ─────────────────────────────────────────────────────────────

const SAMPLE = `{
  "service": "api-gateway",
  "version": "2.4.1",
  "status": "healthy",
  "uptime_seconds": 864000,
  "config": {
    "host": "0.0.0.0",
    "port": 8080,
    "tls": true,
    "cors": {
      "enabled": true,
      "origins": ["https://app.example.com", "https://admin.example.com"]
    }
  },
  "metrics": {
    "requests_total": 1482930,
    "errors_total": 312,
    "p99_latency_ms": 142,
    "active_connections": 87
  },
  "routes": [
    { "path": "/api/v1/users", "method": "GET", "auth": true },
    { "path": "/api/v1/auth/login", "method": "POST", "auth": false }
  ],
  "debug": false,
  "deployed_by": "ci-runner-07"
}`;

// ─── Main page ───────────────────────────────────────────────────────────────

export default function JsonCrackPage() {
  const [rawJson, setRawJson] = useState(SAMPLE);
  const [searchQuery, setSearchQuery] = useState("");
  const [showInput, setShowInput] = useState(true);
  const [collapsed, setCollapsed] = useState<Set<string>>(new Set());
  const [copied, setCopied] = useState(false);
  const rfInstance = useRef<ReactFlowInstance | null>(null);

  const parsed = useMemo<{ data: JsonValue | null; error: string | null }>(() => {
    if (!rawJson.trim()) return { data: null, error: null };
    try {
      return { data: JSON.parse(rawJson) as JsonValue, error: null };
    } catch (e) {
      return { data: null, error: (e as Error).message };
    }
  }, [rawJson]);

  const matchCount = useMemo(
    () => (parsed.data !== null ? countMatches(parsed.data, searchQuery) : 0),
    [parsed.data, searchQuery]
  );

  const handleToggle = useCallback((id: string) => {
    setCollapsed((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }, []);

  const handleFormat = useCallback(() => {
    if (parsed.data !== null) setRawJson(JSON.stringify(parsed.data, null, 2));
  }, [parsed.data]);

  const handleCopy = useCallback(() => {
    if (parsed.data !== null) {
      navigator.clipboard.writeText(JSON.stringify(parsed.data, null, 2));
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    }
  }, [parsed.data]);

  const handleFitView = useCallback(() => {
    rfInstance.current?.fitView({ padding: 0.18, duration: 400 });
  }, []);

  // Reset collapsed nodes when JSON changes
  useEffect(() => {
    setCollapsed(new Set());
  }, [rawJson]);

  const status =
    parsed.data !== null ? "valid" : parsed.error && rawJson.trim() ? "error" : null;

  return (
    <div className="flex h-full flex-col">
      <DiscoverFrame
        crumbs={["utilities", "json crack"]}
        right={
          status && (
            <StatusPill status={status === "valid" ? "ok" : "error"} className="w-[74px] justify-center">
              {status === "valid" ? "valid" : "invalid"}
            </StatusPill>
          )
        }
      >
        <h1 className="sr-only">JSON Crack</h1>
        <div className="flex min-h-0 flex-1 flex-col overflow-hidden md:flex-row">
          {/* ── Input panel ──────────────────────────────────────────────────── */}
          {showInput && (
            <div className="flex h-[40vh] w-full shrink-0 flex-col border-b border-border bg-card md:h-auto md:w-72 md:border-b-0 md:border-r xl:w-80">
              <div className="flex shrink-0 items-center justify-between border-b border-border px-3 py-2">
                <span className="flex items-center gap-2 text-[11px] text-fg-subtle">
                  <Braces className="size-3.5" />
                  input.json
                </span>
                <div className="flex items-center gap-1">
                  <Button
                    variant="ghost"
                    size="xs"
                    className="text-fg-subtle hover:text-foreground"
                    onClick={handleFormat}
                    disabled={!!parsed.error || !rawJson.trim()}
                  >
                    <WrapText className="size-3" />
                    Format
                  </Button>
                  <Button
                    variant="ghost"
                    size="icon-xs"
                    className="text-fg-subtle hover:text-foreground"
                    onClick={() => {
                      setRawJson("");
                      setSearchQuery("");
                    }}
                    disabled={!rawJson}
                    title="Clear"
                  >
                    <X className="size-3" />
                  </Button>
                </div>
              </div>

              <textarea
                className="flex-1 resize-none overflow-auto bg-transparent px-3 pb-2 pt-3 font-mono text-xs leading-5 text-muted-foreground outline-none placeholder:text-fg-subtle/60"
                placeholder={"Paste JSON here...\n\n{\n  \"key\": \"value\"\n}"}
                value={rawJson}
                onChange={(e) => setRawJson(e.target.value)}
                spellCheck={false}
              />

              {parsed.error && rawJson.trim() && (
                <div className="flex shrink-0 items-start gap-2 bg-error/12 px-3 py-2">
                  <AlertCircle className="mt-0.5 size-3 shrink-0 text-error" />
                  <span className="text-[11px] leading-snug text-error">{parsed.error}</span>
                </div>
              )}

              {parsed.data !== null && (
                <div className="flex shrink-0 items-center gap-3 border-t border-border px-3 py-2 tabular-nums text-[11px] text-fg-subtle">
                  <span>{rawJson.length.toLocaleString()} chars</span>
                  <span>{rawJson.split("\n").length} lines</span>
                </div>
              )}
            </div>
          )}

          {/* ── Flow panel ───────────────────────────────────────────────────── */}
          <div className="flex min-w-0 flex-1 flex-col overflow-hidden">
            {/* Toolbar */}
            <div className="flex shrink-0 items-center gap-2 border-b border-border px-3 py-2">
              {/* Search */}
              <div className="relative w-40 sm:w-52">
                <Search className="pointer-events-none absolute left-2.5 top-1/2 size-3 -translate-y-1/2 text-fg-subtle" />
                <Input
                  placeholder="Search keys & values…"
                  className="h-7 pl-7 pr-14 text-[11px]"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                />
                {searchQuery && (
                  <>
                    <span className="absolute right-6 top-1/2 -translate-y-1/2 text-[11px] tabular-nums text-fg-subtle">
                      {matchCount}
                    </span>
                    <button
                      className="absolute right-1.5 top-1/2 -translate-y-1/2 text-fg-subtle transition-colors hover:text-foreground"
                      onClick={() => setSearchQuery("")}
                    >
                      <X className="size-3" />
                    </button>
                  </>
                )}
              </div>

              <div className="flex-1" />

              {/* Fit view */}
              <Button
                variant="ghost"
                size="icon"
                className="size-7 text-fg-subtle hover:text-foreground"
                onClick={handleFitView}
                disabled={parsed.data === null}
                title="Fit to view"
              >
                <ScanSearch className="size-3.5" />
              </Button>

              {/* Copy */}
              <Button
                variant="ghost"
                size="icon"
                className="size-7 text-fg-subtle hover:text-foreground"
                onClick={handleCopy}
                disabled={parsed.data === null}
                title="Copy formatted JSON"
              >
                {copied ? <Check className="size-3.5 text-ok" /> : <Copy className="size-3.5" />}
              </Button>

              {/* Toggle input */}
              <Button
                variant="outline"
                size="sm"
                className="h-7 gap-1.5 px-2.5 text-[11px]"
                aria-pressed={showInput}
                onClick={() => setShowInput((p) => !p)}
              >
                {showInput ? <Minimize2 className="size-3" /> : <Maximize2 className="size-3" />}
                {showInput ? "Hide" : "Input"}
              </Button>
            </div>

            {/* Canvas area */}
            <div className="relative flex-1 bg-background">
              {/* Empty state */}
              {!rawJson.trim() && (
                <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
                  <EmptyState
                    icon={<Braces />}
                    title="Paste JSON to visualize"
                    description="The graph draws one node per key, and updates as you type."
                  />
                </div>
              )}

              {/* Error state */}
              {rawJson.trim() && parsed.error && (
                <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
                  <EmptyState
                    icon={<AlertCircle className="text-error" />}
                    title="Invalid JSON"
                    description={<span className="text-xs">{parsed.error}</span>}
                  />
                </div>
              )}

              {/* React Flow graph */}
              {parsed.data !== null && (
                <ReactFlowProvider>
                  <FlowCanvas
                    parsed={parsed.data}
                    collapsed={collapsed}
                    searchQuery={searchQuery}
                    onToggle={handleToggle}
                    onInit={(instance) => {
                      rfInstance.current = instance;
                    }}
                  />
                </ReactFlowProvider>
              )}
            </div>
          </div>
        </div>
      </DiscoverFrame>
    </div>
  );
}
