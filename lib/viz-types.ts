/** Forms recharts draws — everything `ChartRenderer` knows how to render. */
export type ChartType =
  | "line"
  | "area"
  | "bar"
  | "stacked-bar"
  | "pie"
  | "donut"
  | "scatter"
  | "radar"
  | "radial"
  | "treemap"
  | "funnel"
  | "heatmap"
  | "graph"
  | "combo";

/** PLAN_12 D2 — panel forms that read data but are not recharts charts. */
export type PanelType = "kpi" | "gauge" | "table" | "pivot" | "leaderboard";

/** PLAN_12 D2 — furniture: no dataset, no query, no fetch. */
export type StaticType = "text" | "image" | "divider" | "iframe";

/**
 * A panel that reads THIS product rather than a dataset — monitored services,
 * applications, workflow runs, support cases. One type: which rollup it draws
 * is `config.platform.panel`, so a new rollup is a registry entry here and
 * never a backend enum value.
 */
export type PlatformVizType = "platform";

/** Anything a panel or a saved visualization may be. */
export type VizType = ChartType | PanelType | StaticType | PlatformVizType;

/** The rollups a `platform` panel can draw. Mirrors the backend enum. */
export type PlatformPanelId =
  | "service-health"
  | "service-focus"
  | "app-installs"
  | "deployments"
  | "workflow-runs"
  | "workflow-kpis"
  | "support-inbox"
  | "support-sla"
  | "app-health"
  | "app-metrics"
  | "fleet-nodes"
  | "fleet-metrics"
  | "k8s-clusters";

/** How far back a platform panel looks. */
export type PlatformRange = "15m" | "1h" | "6h" | "24h" | "7d";

/**
 * What a rollup is pinned to, when it reads one entity rather than the fleet.
 * Each rollup reads at most one of these; unset, it picks its own subject (the
 * worst service, the first node) rather than refusing to draw.
 */
export interface PlatformScope {
  serviceId?: string;
  appId?: string;
  nodeId?: string;
  clusterId?: string;
}

export type CompareMode = "overlay" | "side-by-side" | "normalized";

export type Granularity = "hour" | "day" | "week" | "month" | "quarter" | "year";

export type SemanticType =
  | "text"
  | "number"
  | "currency"
  | "percentage"
  | "date"
  | "datetime"
  | "boolean"
  | "geo"
  | "email"
  | "phone"
  | "id";

export interface NumberFormat {
  decimals?: number;
  currency?: string;
  unit?: string;
  prefix?: string;
  suffix?: string;
  compact?: boolean;
  percent?: boolean;
}

/**
 * PLAN_12 D2 §11 — how a panel is DRAWN. Every key is optional and every
 * default is the behaviour that shipped, so a stored visualization with no
 * config renders exactly as it did before. Mirrors `vizPanelConfigSchema`
 * on the backend; the server is the one that validates it.
 */
export interface VizPanelConfig {
  subtitle?: string;
  hideTitle?: boolean;
  legend?: { show?: boolean; position?: "bottom" | "right" };
  axis?: {
    xLabel?: string;
    yLabel?: string;
    hideX?: boolean;
    hideY?: boolean;
    yMin?: number;
    yMax?: number;
  };
  labels?: { show?: boolean };
  tooltip?: { show?: boolean };
  grid?: { show?: boolean };
  colors?: string[];
  format?: NumberFormat;

  kpi?: {
    metric?: string;
    compareTo?: "none" | "previous";
    target?: number;
    sparkline?: boolean;
    invertDelta?: boolean;
  };
  gauge?: {
    metric?: string;
    min?: number;
    max?: number;
    thresholds?: { value: number; color: "ok" | "warning" | "critical"; label?: string }[];
  };
  table?: { columns?: string[]; pageSize?: number; striped?: boolean; wrap?: boolean };
  pivot?: { rowField?: string; columnField?: string; metric?: string; showTotals?: boolean };
  leaderboard?: { labelField?: string; metric?: string; showBars?: boolean; showRank?: boolean };
  combo?: { barKeys?: string[]; lineKeys?: string[]; rightAxisKeys?: string[] };

  /**
   * PLAN_12 D3 §15 — the drill path, outermost first. A level is a field, and
   * optionally a granularity, so one shape covers `country → state → city` and
   * `year → quarter → month` alike. The request names an index into this, never
   * a field: a reader walks the path the author laid out and no other.
   */
  drill?: { levels?: { field: string; granularity?: Granularity }[] };
  /** PLAN_12 D3 §16 — what clicking a mark does, and who hears about it. */
  interaction?: {
    onClick?: "none" | "filter" | "drill" | "page" | "dashboard" | "url";
    targetPageId?: string;
    targetDashboardId?: string;
    /** https only, opened in a new tab */
    url?: string;
    emit?: "all" | "none" | string[];
    receive?: boolean;
  };

  text?: { body?: string; align?: "left" | "center" };
  image?: { url?: string; alt?: string; fit?: "contain" | "cover" };
  divider?: { label?: string };
  iframe?: { url?: string };

  /**
   * A `platform` panel: which rollup, and how far back it looks. The panel id
   * names a renderer this app ships, so an unrecognized one draws nothing
   * rather than an empty chart pretending to be data.
   */
  platform?: { panel?: PlatformPanelId; range?: PlatformRange } & PlatformScope;
}

export type SourceKind = "elasticsearch" | "postgresql" | "mysql" | "mongodb" | "api";

export interface VizSource {
  id: string;
  label: string;
  kind: SourceKind;
  status: "connected" | "error";
  detail: string;
}

export interface VizField {
  key: string;
  label: string;
  kind: "dimension" | "metric";
  /** PLAN_12 D0 — present when the row came back through the semantic layer */
  semanticType?: SemanticType;
  format?: NumberFormat | null;
}

export interface VizDataset {
  id: string;
  label: string;
  sourceId: string;
  /** The query that would run against the source — ES DSL, SQL, Mongo pipeline, or HTTP request. */
  query: string;
  fields: VizField[];
  rows: Record<string, string | number>[];
}

export type QueryMode = "dataset" | "custom";

/** How dataset rows become a node graph: each row is one edge. */
export interface GraphMapping {
  sourceKey: string;
  targetKey: string;
  /** Optional column rendered on the edge. */
  labelKey?: string;
  /** Optional metric column — drives edge thickness/animation and node sizing. */
  valueKey?: string;
}

export interface VizConfig {
  id: string;
  name: string;
  description?: string;
  type: VizType;
  datasetId: string;
  xKey: string;
  seriesKeys: string[];
  compare: CompareMode;
  createdAt: string;
  /** "custom" = user-authored query against sourceId; "dataset" = saved dataset. */
  queryMode?: QueryMode;
  sourceId?: string;
  customQuery?: string;
  /** Present when type === "graph". */
  graph?: GraphMapping;
}

export type GraphNodeKind =
  | "source"
  | "index"
  | "table"
  | "service"
  | "dashboard"
  | "alert";

export interface VizGraphNode {
  id: string;
  label: string;
  kind: GraphNodeKind;
  status: "healthy" | "degraded" | "critical";
  meta: string;
  position: { x: number; y: number };
}

export interface VizGraphEdge {
  id: string;
  source: string;
  target: string;
  label?: string;
  active?: boolean;
}
