"use client";

// PLAN_12 D1 + D2 — one panel on the grid.
//
// The data path is unchanged from what shipped: `POST /dashboards/:id/panels/
// :panelId/data` resolves the panel's viz or its inline config server-side. The
// studio only adds chrome — a drag handle, selection, and the actions §9 asks
// for. A panel the server has not stored yet does not fetch, so adding one never
// flashes a 404 while the autosave is still in flight.
//
// D2 adds three things to that: the registry decides what draws the result, a
// static panel never fetches at all, and a table whose panel carries a query
// model pages SERVER-side — the request names an offset and a sort key, and the
// planner compiles them, so a table over a large source fetches a page rather
// than a truncated result it then slices in the browser.

import { useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { useQuery } from "@tanstack/react-query";
import {
  ChevronRight,
  Copy,
  FilterX,
  GripVertical,
  Loader2,
  Lock,
  LockOpen,
  MoreVertical,
  Pin,
  PinOff,
  RefreshCw,
  Trash2,
} from "lucide-react";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { PanelRenderer } from "@/components/viz/PanelRenderer";
import { getVizType } from "@/components/viz/registry";
import type { TableControls } from "@/components/viz/panel-types";
import { useDashboardInteraction } from "./DashboardInteraction";
import { useVisualization } from "@/hooks/api";
import { api } from "@/lib/api";
import { activeWorkspaceId } from "@/lib/auth-store";
import { MAX_PINNED_PANELS, usePinnedPanels } from "@/lib/pinned-panels";
import { toast } from "@/components/api/toast";
import { toVizDataset } from "@/lib/viz-adapt";
import { cn } from "@/lib/utils";
import type { Panel, PanelData, PanelDataBody } from "@/lib/api/endpoints/dashboards";
import type { VizQueryModel } from "@/lib/api/endpoints/visualizations";
import type { CompareMode, GraphMapping, VizPanelConfig, VizType } from "@/lib/viz-types";

const COMPARE_MODES: CompareMode[] = ["overlay", "side-by-side", "normalized"];
const DEFAULT_PAGE_SIZE = 20;

interface PanelChartConfig {
  type: VizType;
  xKey: string;
  seriesKeys: string[];
  compare: CompareMode;
  graph?: GraphMapping;
  config: VizPanelConfig;
  /** present ⇒ the server can page and sort this panel */
  query: VizQueryModel | null;
}

function asCompare(v: unknown): CompareMode {
  return typeof v === "string" && (COMPARE_MODES as string[]).includes(v)
    ? (v as CompareMode)
    : "overlay";
}
function asStringArray(v: unknown): string[] {
  return Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : [];
}
function asGraph(v: unknown): GraphMapping | undefined {
  if (!v || typeof v !== "object") return undefined;
  const o = v as Record<string, unknown>;
  if (typeof o.sourceKey === "string" && typeof o.targetKey === "string") {
    return {
      sourceKey: o.sourceKey,
      targetKey: o.targetKey,
      labelKey: typeof o.labelKey === "string" ? o.labelKey : undefined,
      valueKey: typeof o.valueKey === "string" ? o.valueKey : undefined,
    };
  }
  return undefined;
}
function asPanelConfig(v: unknown): VizPanelConfig {
  return v && typeof v === "object" ? (v as VizPanelConfig) : {};
}

export interface PanelFrameProps {
  dashId: string;
  panel: Panel;
  editing: boolean;
  /** false while the panel exists only in the draft */
  saved: boolean;
  /** PLAN_12 D3 — jump to another page of this dashboard on a click */
  onGoToPage?: (pageId: string) => void;
  /**
   * PLAN_12 D4 — where the data comes from. An embed has no session, so it
   * hands in a token-signed fetcher instead; everything else about the panel is
   * the same, which is the point of injecting it rather than forking the frame.
   */
  fetchData?: (body: PanelDataBody) => Promise<PanelData>;
  /**
   * PLAN_12 D4 — display config the caller already resolved. An embed gets this
   * from the server, so the frame never asks for a visualization it has no
   * session to read.
   */
  display?: {
    type: VizType;
    xKey: string;
    seriesKeys: string[];
    compare: CompareMode;
    graph?: GraphMapping;
    config: VizPanelConfig;
    pageable: boolean;
  };
  /** no drag handle, no menu, no selection — a viewer, not an editor */
  readOnly?: boolean;
  onRemove?: (panelId: string) => void;
  onDuplicate?: (panelId: string) => void;
  onCopy?: (panelId: string) => void;
  onToggleLock?: (panelId: string) => void;
}

export function PanelFrame({
  dashId,
  panel,
  editing,
  saved,
  onGoToPage,
  fetchData,
  display,
  readOnly = false,
  onRemove,
  onDuplicate,
  onCopy,
  onToggleLock,
}: PanelFrameProps) {
  // A resolved display means there is nothing to look up; the empty id keeps
  // the hook unconditional and disabled.
  const vizQuery = useVisualization(display ? "" : (panel.vizId ?? ""));

  const config: PanelChartConfig = useMemo(() => {
    if (display) {
      return {
        type: display.type,
        xKey: display.xKey,
        seriesKeys: display.seriesKeys,
        compare: display.compare,
        graph: display.graph,
        config: display.config,
        // The embed is told WHETHER it can page, never the model that makes it
        // so; an empty object is enough to drive the pager.
        query: display.pageable ? ({} as VizQueryModel) : null,
      };
    }
    if (panel.vizId && vizQuery.data) {
      const v = vizQuery.data;
      return {
        type: v.type,
        xKey: v.xKey,
        seriesKeys: v.seriesKeys,
        compare: v.compare,
        graph: v.graph ?? undefined,
        config: v.config ?? {},
        query: v.query ?? null,
      };
    }
    const inline = panel.inline;
    return {
      type: (typeof inline?.type === "string" ? inline.type : "bar") as VizType,
      xKey: typeof inline?.xKey === "string" ? inline.xKey : "",
      seriesKeys: asStringArray(inline?.seriesKeys),
      compare: asCompare(inline?.compare),
      graph: asGraph(inline?.graph),
      config: asPanelConfig(inline?.config),
      query: (inline?.query as VizQueryModel | undefined) ?? null,
    };
  }, [panel.vizId, panel.inline, vizQuery.data, display]);

  const def = getVizType(config.type);
  const readsData = def.capabilities.data;

  const pinned = usePinnedPanels((state) =>
    state.pins.some((pin) => pin.dashId === dashId && pin.panelId === panel.id),
  );
  const togglePin = () => {
    const store = usePinnedPanels.getState();
    if (pinned) {
      store.unpin(dashId, panel.id);
      return;
    }
    const workspaceId = activeWorkspaceId();
    if (!workspaceId) return;
    if (store.pins.filter((pin) => pin.workspaceId === workspaceId).length >= MAX_PINNED_PANELS) {
      toast.error(`At most ${MAX_PINNED_PANELS} panels can float at once — unpin one first`);
      return;
    }
    store.pin({ workspaceId, dashId, panelId: panel.id, title: panel.title || vizQuery.data?.name || def.label });
    toast.success("Pinned — it now floats on the right of every page");
  };
  const pageSize = config.config.table?.pageSize ?? DEFAULT_PAGE_SIZE;
  // Server-side paging needs a query model: paging a dataset's raw result would
  // page rows the source already truncated, which is a pager that lies.
  const pageable = config.type === "table" && !!config.query;

  const [offset, setOffset] = useState(0);
  const [sort, setSort] = useState<{ key: string; direction: "asc" | "desc" } | null>(null);

  // PLAN_12 D3 — everything the reader has done to this dashboard without
  // editing it. It travels as VALUES; the server decides what they mean.
  const interaction = useDashboardInteraction();
  const router = useRouter();
  const crossFilters = interaction.crossFiltersFor(panel, config.config);
  const drillState = interaction.drill[panel.id];
  const drillLevels = config.config.drill?.levels ?? [];
  const canDrill = drillLevels.length > 1 && !!config.query;

  const requestBody = useMemo(
    () => ({
      filters: interaction.filterValues,
      crossFilters,
      ...(drillState ? { drill: drillState } : {}),
      ...(pageable
        ? { page: { limit: pageSize + 1, offset, orderBy: sort ? [sort] : undefined } }
        : {}),
    }),
    [interaction.filterValues, crossFilters, drillState, pageable, pageSize, offset, sort],
  );

  const dataQuery = useQuery({
    // One extra row is requested so "is there a next page" is an answer rather
    // than an assumption; the extra is sliced off before the table sees it.
    queryKey: ["panel-data", dashId, panel.id, requestBody],
    queryFn: () =>
      fetchData ? fetchData(requestBody) : api.dashboards.panelData(dashId, panel.id, requestBody),
    enabled: saved && readsData,
  });

  const rawRows = dataQuery.data?.rows ?? [];
  const hasMore = pageable && rawRows.length > pageSize;

  const dataset = useMemo(() => {
    if (!dataQuery.data) return null;
    const built = toVizDataset(
      { id: panel.id, label: panel.title ?? "", sourceId: "", query: "" },
      dataQuery.data,
    );
    return pageable ? { ...built, rows: built.rows.slice(0, pageSize) } : built;
  }, [dataQuery.data, panel.id, panel.title, pageable, pageSize]);

  // Fill missing axes from the live result so sparse panels still render.
  const axes = useMemo(() => {
    let xKey = config.xKey;
    let seriesKeys = config.seriesKeys;
    if (dataset) {
      if (!xKey) {
        const dim = dataset.fields.find((f) => f.kind === "dimension");
        xKey = dim?.key ?? dataset.fields[0]?.key ?? "";
      }
      if (seriesKeys.length === 0) {
        seriesKeys = dataset.fields.filter((f) => f.kind === "metric").map((f) => f.key);
      }
    }
    return { xKey, seriesKeys };
  }, [config.xKey, config.seriesKeys, dataset]);

  const controls: TableControls | undefined = pageable
    ? {
        offset,
        pageSize,
        sort,
        hasMore,
        loading: dataQuery.isFetching,
        onOffset: setOffset,
        onSort: (key) => {
          setOffset(0);
          setSort((current) =>
            current?.key === key
              ? { key, direction: current.direction === "asc" ? "desc" : "asc" }
              : { key, direction: "desc" },
          );
        },
      }
    : undefined;

  /**
   * §16 — one click, and the panel's own config says what it means. A panel with
   * nothing configured still cross-filters, because that is the useful default
   * and the one a reader can undo from the filter bar.
   */
  const onClick = config.config.interaction?.onClick ?? "filter";
  const handleMark = (click: { field: string; value: string | number }) => {
    switch (onClick) {
      case "none":
        return;
      case "drill":
        if (canDrill && (drillState?.level ?? 0) < drillLevels.length - 1) {
          interaction.drillDown(panel.id, click);
        }
        return;
      case "page":
        if (config.config.interaction?.targetPageId) onGoToPage?.(config.config.interaction.targetPageId);
        return;
      case "dashboard":
        if (config.config.interaction?.targetDashboardId) {
          router.push(`/dashboards?id=${config.config.interaction.targetDashboardId}`);
        }
        return;
      case "url": {
        // Validated https at write time and re-checked here: a config written
        // before that check must not be able to navigate this tab anywhere.
        const url = config.config.interaction?.url;
        if (url?.startsWith("https://")) window.open(url, "_blank", "noopener,noreferrer");
        return;
      }
      default:
        interaction.emitCrossFilter({ panelId: panel.id, config: config.config }, click);
    }
  };
  // Editing is arranging, not reading: a drag that also cross-filtered the page
  // would make the studio unusable.
  const interactive = !editing && readsData && onClick !== "none";

  const skipped = dataQuery.data?.filtersSkipped ?? [];
  // "Out of scope" is the author's decision and needs no notice; the other
  // reasons mean a filter the reader can SEE did not reach this panel.
  const unreachable = skipped.filter((s) => s.reason !== "out_of_scope" && s.reason !== "no_value");

  const chartHeight = Math.max(panel.layout.h * 26 - 74, 120);
  const pendingViz = !display && !!panel.vizId;
  const loading = (saved && readsData && dataQuery.isLoading) || (pendingViz && vizQuery.isLoading);
  const failed = dataQuery.isError || (pendingViz && vizQuery.isError);

  const placeholder = (label: string, spinner = false) => (
    <div
      className="flex items-center justify-center gap-2 rounded-md bg-elev-2"
      style={{ height: chartHeight }}
    >
      {spinner && <Loader2 className="size-4 animate-spin text-fg-subtle" />}
      <span className="text-[11px] text-fg-subtle">{label}</span>
    </div>
  );

  const body = () => {
    // A platform panel reads this product with the READER's session, and an
    // embedded or publicly-shared page has none — the whole point of an embed
    // is that the audience is somebody else's customer. So it is not drawn
    // there. `display` is exactly that signal: the server resolved what draws
    // this panel because the frame had no session to look it up with.
    if (config.type === "platform" && display) {
      return placeholder("Platform panels are only shown inside the workspace");
    }
    // Furniture draws itself; it has no dataset and never waits for one.
    if (!readsData) {
      return (
        <PanelRenderer
          type={config.type}
          dataset={null}
          config={config.config}
          xKey=""
          seriesKeys={[]}
          compare="overlay"
          height={chartHeight}
        />
      );
    }
    if (!saved) return placeholder("Saving…", true);
    if (loading) return placeholder("", true);
    if (failed || !dataset) return placeholder("panel data unavailable");
    return (
      <PanelRenderer
        type={config.type}
        dataset={dataset}
        config={config.config}
        xKey={axes.xKey}
        seriesKeys={axes.seriesKeys}
        compare={config.compare}
        graph={config.graph}
        height={chartHeight}
        controls={controls}
        onMarkClick={interactive ? handleMark : undefined}
      />
    );
  };

  // A divider is a rule between sections; wrapping it in a titled card would
  // make it the loudest thing on the page.
  const bare = config.type === "divider";

  return (
    // §5.2 — card surface: hairline border, top highlight, no shadow; title left
    // in fg/500, meta (lock, actions) right in fg-subtle.
    <div
      className={cn(
        "flex h-full flex-col overflow-hidden rounded-xl text-[13px]",
        bare ? "bg-transparent" : "surface-highlight border border-border bg-card",
      )}
    >
      <div className="flex items-center justify-between gap-3 px-3.5 pt-3 pb-2">
        <div className="flex min-w-0 items-center gap-1.5">
          {editing && !readOnly && (
            <span
              className={cn(
                "shrink-0 text-fg-subtle",
                panel.locked ? "cursor-not-allowed opacity-40" : "panel-drag-handle cursor-grab active:cursor-grabbing",
              )}
              title={panel.locked ? "Locked" : "Drag to move"}
            >
              <GripVertical className="size-4" />
            </span>
          )}
          <div className="min-w-0">
            {!config.config.hideTitle && !bare && (
              <p className="truncate text-xs font-medium text-foreground">
                {panel.title || vizQuery.data?.name || def.label}
              </p>
            )}
            {config.config.subtitle && config.type !== "kpi" && !bare && (
              <p className="truncate text-[11px] text-fg-subtle">{config.config.subtitle}</p>
            )}
          </div>
        </div>
        <div className="flex shrink-0 items-center gap-1 text-fg-subtle">
        {panel.locked && <Lock className="size-3" aria-label="Locked" />}
        {readOnly ? null : (
        <DropdownMenu>
          <DropdownMenuTrigger className="inline-flex size-7 shrink-0 items-center justify-center rounded-md text-fg-subtle outline-none transition-colors duration-200 hover:bg-elev-3 hover:text-foreground focus-visible:ring-1 focus-visible:ring-ring">
            <MoreVertical className="h-4 w-4" />
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end">
            <DropdownMenuItem onClick={() => dataQuery.refetch()} disabled={!saved || !readsData}>
              <RefreshCw className="mr-2 size-4" />
              Refresh
            </DropdownMenuItem>
            {/* A pin asks the panel-data route, so only a stored panel that reads data can be one. */}
            <DropdownMenuItem onClick={togglePin} disabled={!pinned && (!saved || !readsData)}>
              {pinned ? <PinOff className="mr-2 size-4" /> : <Pin className="mr-2 size-4" />}
              {pinned ? "Unpin floating widget" : "Pin as floating widget"}
            </DropdownMenuItem>
            {editing && (
              <>
                <DropdownMenuItem onClick={() => onDuplicate?.(panel.id)}>
                  <Copy className="mr-2 size-4" />
                  Duplicate
                </DropdownMenuItem>
                <DropdownMenuItem onClick={() => onCopy?.(panel.id)}>
                  <Copy className="mr-2 size-4" />
                  Copy
                </DropdownMenuItem>
                <DropdownMenuItem onClick={() => onToggleLock?.(panel.id)}>
                  {panel.locked ? (
                    <LockOpen className="mr-2 size-4" />
                  ) : (
                    <Lock className="mr-2 size-4" />
                  )}
                  {panel.locked ? "Unlock" : "Lock"}
                </DropdownMenuItem>
                <DropdownMenuSeparator />
                <DropdownMenuItem variant="destructive" onClick={() => onRemove?.(panel.id)}>
                  <Trash2 className="mr-2 size-4" />
                  Remove
                </DropdownMenuItem>
              </>
            )}
          </DropdownMenuContent>
        </DropdownMenu>
        )}
        </div>
      </div>
      <div className="min-h-0 flex-1 px-3.5 pb-3.5">
        {/* §15 — where the reader has drilled to, and the way back out. */}
        {drillState && drillState.level > 0 && (
          <div className="mb-2 flex flex-wrap items-center gap-1 tabular-nums text-[11px] text-fg-subtle">
            <button
              type="button"
              onClick={() => interaction.drillTo(panel.id, 0)}
              className="cursor-pointer hover:text-foreground"
            >
              {drillLevels[0]?.field ?? "All"}
            </button>
            {drillState.path.map((step, index) => (
              <span key={`${step.field}-${index}`} className="flex items-center gap-1">
                <ChevronRight className="size-3 text-fg-subtle/60" />
                <button
                  type="button"
                  onClick={() => interaction.drillTo(panel.id, index + 1)}
                  className={cn(
                    "cursor-pointer hover:text-foreground",
                    index === drillState.path.length - 1 && "text-foreground",
                  )}
                >
                  {String(step.value)}
                </button>
              </span>
            ))}
          </div>
        )}
        {unreachable.length > 0 && (
          <div className="mb-2 flex items-center gap-1.5 rounded-md bg-warn/12 px-2 py-1 tabular-nums text-[11px] text-warn">
            <FilterX className="size-3 shrink-0" />
            {unreachable.length} filter{unreachable.length > 1 ? "s" : ""} could not reach this panel
            {unreachable.some((s) => s.reason === "other_dataset") && " (different dataset)"}
            {unreachable.some((s) => s.reason === "no_query_model") && " (no query model)"}
          </div>
        )}
        {body()}
      </div>
    </div>
  );
}
