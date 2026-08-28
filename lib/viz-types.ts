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
  | "graph";

export type CompareMode = "overlay" | "side-by-side" | "normalized";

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
  type: ChartType;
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
