"use client";

// The node page's Source toggles over the log explorer (`/logs` itself filters through the
// explorer's facet panel instead — see `readLogsFilters`). Picking a node or a source
// pins a `nodeId` / `sourceId` filter as the explorer's scope, the same shape the node
// drawer and the app Logs tab already pass, so the query bar text survives a switch.
//
// The buttons come from the collector rows: a source id is only unique per host, so
// the Source row narrows to the picked node's sources, and with "All nodes" one button
// covers every host that tails a source with that id.

import { useMemo } from "react";
import { FileText, Server } from "lucide-react";

import { cn } from "@/lib/utils";
import { useInfraNodes } from "@/hooks/api/useInfra";
import { useTelemetryCollectors } from "@/hooks/api/useTelemetry";
import type { LogSourceKind, TelemetryFilter } from "@/lib/api/endpoints/telemetry";
import { newFilter, type FilterCond } from "@/lib/query-filter";

export interface LogScopeSelection {
  nodeId: string | null;
  sourceId: string | null;
}

/** The pinned filters + label for a selection — what `LogsExplorer` takes as `scope`. */
export function logScopeFor(
  selection: LogScopeSelection,
  nodeName: (id: string) => string,
): { scope?: TelemetryFilter[]; scopeLabel?: string } {
  const scope: TelemetryFilter[] = [];
  const label: string[] = [];
  if (selection.nodeId) {
    scope.push({ field: "nodeId", op: "eq", value: selection.nodeId });
    label.push(nodeName(selection.nodeId));
  }
  if (selection.sourceId) {
    scope.push({ field: "sourceId", op: "eq", value: selection.sourceId });
    label.push(selection.sourceId);
  }
  return scope.length ? { scope, scopeLabel: label.join(" · ") } : {};
}

/** `/logs` with a selection preselected — the node page links here, and `/logs` keeps its URL in step. */
export function logsHref(selection: LogScopeSelection): string {
  const params = new URLSearchParams();
  if (selection.nodeId) params.set("node", selection.nodeId);
  if (selection.sourceId) params.set("source", selection.sourceId);
  const qs = params.toString();
  return qs ? `/logs?${qs}` : "/logs";
}

/**
 * `/logs` URL params ↔ the explorer's facet filters. `node` and `source` keep the names
 * `logsHref` has always written, so a link from the node page still lands filtered;
 * `service` is `service.name`. Comma-separated values are one multi-select facet.
 */
const URL_FACETS = [
  { param: "service", field: "service.name" },
  { param: "node", field: "nodeId" },
  { param: "source", field: "sourceId" },
  // docs/APPS.md — an application's context lands here already scoped
  { param: "app", field: "appId" },
  { param: "env", field: "environment" },
  { param: "version", field: "service.version" },
  { param: "level", field: "severity" },
] as const;

/**
 * Which `/logs` tab a URL opens on. `?mode=advanced` names it; a deep link carrying
 * explorer facets (`?service=` · `?node=` · `?app=` …) was written for the explorer,
 * so it opens there too. Anything else is Basic.
 */
export function readLogsMode(): "basic" | "review" | "advanced" {
  if (typeof window === "undefined") return "basic";
  const params = new URLSearchParams(window.location.search);
  if (params.get("mode") === "advanced") return "advanced";
  if (params.get("mode") === "review") return "review";
  return URL_FACETS.some(({ param }) => params.has(param)) ? "advanced" : "basic";
}

export function readLogsFilters(): FilterCond[] {
  if (typeof window === "undefined") return [];
  const params = new URLSearchParams(window.location.search);
  return URL_FACETS.flatMap(({ param, field }) => {
    const value = params.get(param);
    return value ? [{ ...newFilter(field, "in"), value }] : [];
  });
}

/** The `/logs` URL for the facet selections in effect; other filters stay out of the URL. */
export function logsHrefForFilters(filters: FilterCond[]): string {
  // only the Advanced tab keeps its facets in the URL, so the link reopens on it
  const params = new URLSearchParams({ mode: "advanced" });
  for (const { param, field } of URL_FACETS) {
    const f = filters.find((x) => x.column === field && x.op === "in" && x.value.trim());
    if (f) params.set(param, f.value);
  }
  const qs = params.toString();
  return qs ? `/logs?${qs}` : "/logs";
}

export function useNodeNames(): (id: string) => string {
  const nodes = useInfraNodes({ limit: 100 });
  return useMemo(() => {
    const names = new Map((nodes.data?.items ?? []).map((n) => [n.id, n.name]));
    return (id: string) => names.get(id) ?? id.slice(0, 8);
  }, [nodes.data]);
}

/** FilterChips look: active = elev-3 fill + fg, inactive = no fill, fg-subtle. */
const chipClass = (active: boolean) =>
  cn(
    "shrink-0 whitespace-nowrap rounded-md px-2 py-1 text-xs transition-colors duration-200",
    active ? "bg-elev-3 text-foreground" : "text-fg-subtle hover:text-foreground",
  );

function ToggleRow({
  icon: Icon,
  label,
  allLabel,
  items,
  value,
  onChange,
}: {
  icon: typeof Server;
  label: string;
  allLabel: string;
  items: Array<{ id: string; label: string; hint?: string }>;
  value: string | null;
  onChange: (id: string | null) => void;
}) {
  return (
    <div className="flex items-center gap-2">
      <span className="flex w-16 shrink-0 items-center gap-1.5 text-xs text-fg-subtle">
        <Icon className="size-3.5" />
        {label}
      </span>
      {/* scrolls sideways (trackpad, shift+wheel) with the scrollbar hidden */}
      <div className="flex min-w-0 flex-1 items-center gap-1.5 overflow-x-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
        <button
          type="button"
          aria-pressed={value === null}
          className={chipClass(value === null)}
          onClick={() => onChange(null)}
        >
          {allLabel}
        </button>
        {items.map((item) => (
          <button
            key={item.id}
            type="button"
            aria-pressed={value === item.id}
            className={cn(chipClass(value === item.id), "tabular-nums")}
            title={item.hint}
            // a second click on the active button goes back to "All"
            onClick={() => onChange(value === item.id ? null : item.id)}
          >
            {item.label}
          </button>
        ))}
      </div>
    </div>
  );
}

const KIND_LABEL: Record<LogSourceKind, string> = {
  file: "file",
  journald: "journald",
  docker: "docker",
  kubernetes: "kubernetes",
  windows_event: "windows event",
};

export function LogScopeBar({
  value,
  onChange,
  nodeName,
  lockNode = false,
}: {
  value: LogScopeSelection;
  onChange: (next: LogScopeSelection) => void;
  nodeName: (id: string) => string;
  /** the node page: `value.nodeId` is fixed, so only its sources are offered */
  lockNode?: boolean;
}) {
  const collectors = useTelemetryCollectors();
  const rows = useMemo(
    () => (collectors.data?.items ?? []).filter((c) => c.version > 0),
    [collectors.data],
  );

  const nodes = useMemo(
    () =>
      rows
        .map((c) => ({ id: c.nodeId, label: nodeName(c.nodeId), hint: `${c.platform} · ${c.sources.length} sources` }))
        .sort((a, b) => a.label.localeCompare(b.label)),
    [rows, nodeName],
  );

  const sources = useMemo(() => {
    const byId = new Map<string, { kinds: Set<string>; nodes: Set<string>; path?: string }>();
    for (const c of rows) {
      if (value.nodeId && c.nodeId !== value.nodeId) continue;
      for (const s of c.sources) {
        const entry = byId.get(s.id) ?? { kinds: new Set<string>(), nodes: new Set<string>(), path: s.path ?? s.unit };
        entry.kinds.add(KIND_LABEL[s.kind]);
        entry.nodes.add(c.nodeId);
        byId.set(s.id, entry);
      }
    }
    return [...byId.entries()]
      .map(([id, e]) => ({
        id,
        label: !value.nodeId && e.nodes.size > 1 ? `${id} (${e.nodes.size})` : id,
        hint: [[...e.kinds].join(", "), e.path, !value.nodeId ? `on ${e.nodes.size} node(s)` : null]
          .filter(Boolean)
          .join(" · "),
      }))
      .sort((a, b) => a.id.localeCompare(b.id));
  }, [rows, value.nodeId]);

  if (lockNode ? !sources.length : !nodes.length) return null;

  return (
    <div className="space-y-1.5 border-b border-border px-3 py-2">
      {!lockNode && (
        <ToggleRow
          icon={Server}
          label="Node"
          allLabel="All nodes"
          items={nodes}
          value={value.nodeId}
          onChange={(nodeId) => {
            // keep the source only if the newly picked node also tails it
            const keep =
              value.sourceId &&
              (nodeId === null ||
                rows.some((c) => c.nodeId === nodeId && c.sources.some((s) => s.id === value.sourceId)));
            onChange({ nodeId, sourceId: keep ? value.sourceId : null });
          }}
        />
      )}
      {sources.length > 0 && (
        <ToggleRow
          icon={FileText}
          label="Source"
          allLabel="All sources"
          items={sources}
          value={value.sourceId}
          onChange={(sourceId) => onChange({ ...value, sourceId })}
        />
      )}
    </div>
  );
}
