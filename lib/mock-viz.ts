import type {
  VizConfig,
  VizDataset,
  VizGraphEdge,
  VizGraphNode,
  VizSource,
} from "./viz-types";

// ─── Connected sources (mirrors /settings connectors) ───────────────────────

export const vizSources: VizSource[] = [
  { id: "es-prod", label: "es-prod-cluster", kind: "elasticsearch", status: "connected", detail: "3 nodes · v8.13" },
  { id: "es-staging", label: "es-staging-cluster", kind: "elasticsearch", status: "connected", detail: "1 node · v8.13" },
  { id: "pg-analytics", label: "pg-analytics", kind: "postgresql", status: "connected", detail: "PostgreSQL 16 · analytics" },
  { id: "mysql-legacy", label: "mysql-legacy", kind: "mysql", status: "error", detail: "MySQL 8 · erp" },
  { id: "mongo-events", label: "mongo-events", kind: "mongodb", status: "connected", detail: "Atlas M30 · events db" },
  { id: "api-core", label: "core-api", kind: "api", status: "connected", detail: "Bearer · api.internal/v1" },
];

export const getSource = (id: string) => vizSources.find((s) => s.id === id);

// ─── Datasets ───────────────────────────────────────────────────────────────

export const vizDatasets: VizDataset[] = [
  // ── Elasticsearch ──
  {
    id: "svc-metrics",
    label: "Service metrics (30m)",
    sourceId: "es-prod",
    query: `GET metrics-system-*/_search
{ "size": 0, "aggs": { "per_5m": { "date_histogram": { "field": "@timestamp", "fixed_interval": "5m" },
  "aggs": { "cpu": { "avg": { "field": "system.cpu.pct" } }, "memory": { "avg": { "field": "system.memory.pct" } } } } } }`,
    fields: [
      { key: "time", label: "Time", kind: "dimension" },
      { key: "cpu", label: "CPU %", kind: "metric" },
      { key: "memory", label: "Memory %", kind: "metric" },
      { key: "requests", label: "Requests /s", kind: "metric" },
      { key: "errors", label: "Errors /s", kind: "metric" },
      { key: "latency", label: "p95 Latency ms", kind: "metric" },
    ],
    rows: [
      { time: "10:00", cpu: 45, memory: 62, requests: 1200, errors: 8, latency: 210 },
      { time: "10:05", cpu: 52, memory: 63, requests: 1350, errors: 12, latency: 235 },
      { time: "10:10", cpu: 48, memory: 65, requests: 1100, errors: 6, latency: 198 },
      { time: "10:15", cpu: 61, memory: 68, requests: 1800, errors: 24, latency: 340 },
      { time: "10:20", cpu: 59, memory: 71, requests: 1650, errors: 18, latency: 305 },
      { time: "10:25", cpu: 42, memory: 66, requests: 1400, errors: 9, latency: 220 },
      { time: "10:30", cpu: 38, memory: 61, requests: 1250, errors: 5, latency: 190 },
    ],
  },
  {
    id: "svc-traffic",
    label: "Traffic by service",
    sourceId: "es-prod",
    query: `GET logs-app-production-*/_search
{ "size": 0, "aggs": { "by_service": { "terms": { "field": "service.name", "size": 10 },
  "aggs": { "errors": { "filter": { "term": { "log.level": "error" } } }, "p95": { "percentiles": { "field": "event.duration", "percents": [95] } } } } } }`,
    fields: [
      { key: "service", label: "Service", kind: "dimension" },
      { key: "requests", label: "Requests /min", kind: "metric" },
      { key: "errors", label: "Errors /min", kind: "metric" },
      { key: "p95", label: "p95 ms", kind: "metric" },
    ],
    rows: [
      { service: "api-gateway", requests: 4200, errors: 32, p95: 180 },
      { service: "auth-service", requests: 2800, errors: 12, p95: 95 },
      { service: "worker-service", requests: 1900, errors: 58, p95: 420 },
      { service: "billing-service", requests: 950, errors: 4, p95: 210 },
      { service: "notification-svc", requests: 720, errors: 9, p95: 130 },
    ],
  },
  {
    id: "index-sizes",
    label: "Index storage",
    sourceId: "es-prod",
    query: `GET _cat/indices?format=json&bytes=gb&h=index,store.size,docs.count`,
    fields: [
      { key: "index", label: "Index", kind: "dimension" },
      { key: "sizeGb", label: "Size GB", kind: "metric" },
      { key: "docs", label: "Docs (k)", kind: "metric" },
    ],
    rows: [
      { index: "logs-app-production-*", sizeGb: 482, docs: 91200 },
      { index: "metrics-system-*", sizeGb: 210, docs: 44100 },
      { index: "audit-events-*", sizeGb: 96, docs: 12800 },
      { index: "logs-app-staging-*", sizeGb: 41, docs: 8900 },
      { index: "traces-otel-*", sizeGb: 174, docs: 30500 },
    ],
  },
  {
    id: "error-heat",
    label: "Errors by service × hour",
    sourceId: "es-prod",
    query: `GET logs-app-production-*/_search
{ "size": 0, "query": { "term": { "log.level": "error" } },
  "aggs": { "by_service": { "terms": { "field": "service.name" },
  "aggs": { "by_hour": { "date_histogram": { "field": "@timestamp", "fixed_interval": "4h" } } } } } }`,
    fields: [
      { key: "service", label: "Service", kind: "dimension" },
      { key: "h00", label: "00", kind: "metric" },
      { key: "h04", label: "04", kind: "metric" },
      { key: "h08", label: "08", kind: "metric" },
      { key: "h12", label: "12", kind: "metric" },
      { key: "h16", label: "16", kind: "metric" },
      { key: "h20", label: "20", kind: "metric" },
    ],
    rows: [
      { service: "api-gateway", h00: 2, h04: 1, h08: 14, h12: 22, h16: 31, h20: 9 },
      { service: "auth-service", h00: 0, h04: 0, h08: 6, h12: 9, h16: 12, h20: 3 },
      { service: "worker-service", h00: 8, h04: 12, h08: 25, h12: 48, h16: 61, h20: 24 },
      { service: "billing-service", h00: 0, h04: 1, h08: 2, h12: 5, h16: 4, h20: 1 },
      { service: "notification-svc", h00: 1, h04: 0, h08: 4, h12: 8, h16: 11, h20: 5 },
    ],
  },
  {
    id: "staging-log-levels",
    label: "Log levels (staging, 24h)",
    sourceId: "es-staging",
    query: `GET logs-app-staging-*/_search
{ "size": 0, "aggs": { "by_level": { "terms": { "field": "log.level" } } } }`,
    fields: [
      { key: "level", label: "Level", kind: "dimension" },
      { key: "count", label: "Count", kind: "metric" },
    ],
    rows: [
      { level: "info", count: 48200 },
      { level: "warn", count: 3900 },
      { level: "error", count: 640 },
      { level: "debug", count: 21500 },
    ],
  },

  // ── Relations (edge-shaped: one row = one edge, graphable) ──
  {
    id: "svc-call-graph",
    label: "Service call graph (15m)",
    sourceId: "pg-analytics",
    query: `SELECT caller, callee,
       count(*)                 AS calls,
       percentile_cont(0.95) WITHIN GROUP (ORDER BY duration_ms) AS p95
FROM   traces
WHERE  ts > now() - interval '15 minutes'
GROUP  BY caller, callee;`,
    fields: [
      { key: "caller", label: "Caller", kind: "dimension" },
      { key: "callee", label: "Callee", kind: "dimension" },
      { key: "calls", label: "Calls", kind: "metric" },
      { key: "p95", label: "p95 ms", kind: "metric" },
    ],
    rows: [
      { caller: "web-frontend", callee: "api-gateway", calls: 4200, p95: 180 },
      { caller: "mobile-app", callee: "api-gateway", calls: 2600, p95: 210 },
      { caller: "api-gateway", callee: "auth-service", calls: 5800, p95: 95 },
      { caller: "api-gateway", callee: "billing-service", calls: 950, p95: 210 },
      { caller: "api-gateway", callee: "worker-service", calls: 1900, p95: 420 },
      { caller: "worker-service", callee: "notification-svc", calls: 720, p95: 130 },
      { caller: "billing-service", callee: "notification-svc", calls: 310, p95: 110 },
      { caller: "worker-service", callee: "search-service", calls: 1400, p95: 260 },
    ],
  },
  {
    id: "data-lineage",
    label: "Data lineage edges",
    sourceId: "pg-analytics",
    query: `SELECT upstream, downstream, relation, events_per_min
FROM   catalog.lineage_edges
ORDER  BY events_per_min DESC;`,
    fields: [
      { key: "upstream", label: "Upstream", kind: "dimension" },
      { key: "downstream", label: "Downstream", kind: "dimension" },
      { key: "relation", label: "Relation", kind: "dimension" },
      { key: "events_per_min", label: "Events /min", kind: "metric" },
    ],
    rows: [
      { upstream: "es-prod-cluster", downstream: "logs-app-production-*", relation: "indexes", events_per_min: 18000 },
      { upstream: "es-prod-cluster", downstream: "metrics-system-*", relation: "indexes", events_per_min: 6000 },
      { upstream: "pg-analytics", downstream: "events", relation: "stores", events_per_min: 2400 },
      { upstream: "pg-analytics", downstream: "transactions", relation: "stores", events_per_min: 800 },
      { upstream: "logs-app-production-*", downstream: "API Gateway", relation: "ships logs", events_per_min: 4200 },
      { upstream: "metrics-system-*", downstream: "Worker Service", relation: "ships metrics", events_per_min: 1900 },
      { upstream: "events", downstream: "Worker Service", relation: "reads", events_per_min: 1100 },
      { upstream: "transactions", downstream: "Billing Service", relation: "reads", events_per_min: 640 },
      { upstream: "API Gateway", downstream: "Ops Overview", relation: "feeds", events_per_min: 300 },
      { upstream: "Worker Service", downstream: "Ops Overview", relation: "feeds", events_per_min: 300 },
      { upstream: "Worker Service", downstream: "High p95 latency", relation: "p95 > 400ms", events_per_min: 12 },
      { upstream: "Billing Service", downstream: "Revenue Dashboard", relation: "feeds", events_per_min: 120 },
      { upstream: "transactions", downstream: "Vacuum lag", relation: "lag > 1h", events_per_min: 4 },
    ],
  },

  // ── PostgreSQL ──
  {
    id: "pg-signups",
    label: "Signups & revenue by week",
    sourceId: "pg-analytics",
    query: `SELECT date_trunc('week', created_at) AS week,
       count(*)                          AS signups,
       sum(amount) FILTER (WHERE kind = 'purchase') AS revenue,
       count(*) FILTER (WHERE churned)   AS churned
FROM   events
GROUP  BY 1 ORDER BY 1 DESC LIMIT 6;`,
    fields: [
      { key: "week", label: "Week", kind: "dimension" },
      { key: "signups", label: "Signups", kind: "metric" },
      { key: "revenue", label: "Revenue $", kind: "metric" },
      { key: "churned", label: "Churned", kind: "metric" },
    ],
    rows: [
      { week: "W22", signups: 320, revenue: 14200, churned: 18 },
      { week: "W23", signups: 385, revenue: 15800, churned: 22 },
      { week: "W24", signups: 290, revenue: 13100, churned: 31 },
      { week: "W25", signups: 460, revenue: 19400, churned: 15 },
      { week: "W26", signups: 510, revenue: 22600, churned: 19 },
      { week: "W27", signups: 495, revenue: 21900, churned: 12 },
    ],
  },
  {
    id: "deploy-funnel",
    label: "Deploy pipeline stages",
    sourceId: "pg-analytics",
    query: `SELECT stage, count(*) AS runs
FROM   pipeline_runs
WHERE  started_at > now() - interval '30 days'
GROUP  BY stage ORDER BY min(stage_order);`,
    fields: [
      { key: "stage", label: "Stage", kind: "dimension" },
      { key: "runs", label: "Runs", kind: "metric" },
    ],
    rows: [
      { stage: "Triggered", runs: 420 },
      { stage: "Built", runs: 398 },
      { stage: "Tests passed", runs: 355 },
      { stage: "Deployed staging", runs: 340 },
      { stage: "Deployed production", runs: 312 },
    ],
  },

  // ── MySQL ──
  {
    id: "mysql-orders",
    label: "Orders by status (ERP)",
    sourceId: "mysql-legacy",
    query: `SELECT status,
       COUNT(*)          AS orders,
       SUM(total_amount) AS value_usd
FROM   erp.orders
WHERE  created_at >= NOW() - INTERVAL 30 DAY
GROUP  BY status;`,
    fields: [
      { key: "status", label: "Status", kind: "dimension" },
      { key: "orders", label: "Orders", kind: "metric" },
      { key: "value_usd", label: "Value $", kind: "metric" },
    ],
    rows: [
      { status: "pending", orders: 142, value_usd: 8600 },
      { status: "paid", orders: 890, value_usd: 61200 },
      { status: "shipped", orders: 745, value_usd: 52300 },
      { status: "delivered", orders: 698, value_usd: 49100 },
      { status: "refunded", orders: 37, value_usd: 2900 },
    ],
  },

  // ── MongoDB ──
  {
    id: "mongo-event-types",
    label: "Events by type (7d)",
    sourceId: "mongo-events",
    query: `db.events.aggregate([
  { $match: { ts: { $gte: ISODate().getTime() - 7*86400000 } } },
  { $group: { _id: "$type", count: { $sum: 1 }, avgPayloadKb: { $avg: "$sizeKb" } } },
  { $sort: { count: -1 } }
])`,
    fields: [
      { key: "type", label: "Event type", kind: "dimension" },
      { key: "count", label: "Count", kind: "metric" },
      { key: "avgPayloadKb", label: "Avg payload KB", kind: "metric" },
    ],
    rows: [
      { type: "page_view", count: 182000, avgPayloadKb: 2 },
      { type: "api_call", count: 96500, avgPayloadKb: 6 },
      { type: "purchase", count: 4200, avgPayloadKb: 11 },
      { type: "signup", count: 2900, avgPayloadKb: 4 },
      { type: "error", count: 1850, avgPayloadKb: 18 },
    ],
  },

  // ── API (Bearer) ──
  {
    id: "svc-health",
    label: "Service health dimensions",
    sourceId: "api-core",
    query: `GET /v1/observability/golden-signals?window=1h
Authorization: Bearer ****`,
    fields: [
      { key: "dimension", label: "Dimension", kind: "dimension" },
      { key: "gateway", label: "API Gateway", kind: "metric" },
      { key: "auth", label: "Auth Service", kind: "metric" },
      { key: "worker", label: "Worker Service", kind: "metric" },
    ],
    rows: [
      { dimension: "Availability", gateway: 99, auth: 98, worker: 87 },
      { dimension: "Latency", gateway: 92, auth: 96, worker: 61 },
      { dimension: "Error rate", gateway: 95, auth: 97, worker: 70 },
      { dimension: "Saturation", gateway: 88, auth: 91, worker: 55 },
      { dimension: "Throughput", gateway: 94, auth: 89, worker: 78 },
    ],
  },
  {
    id: "api-endpoint-latency",
    label: "Endpoint latency percentiles",
    sourceId: "api-core",
    query: `GET /v1/observability/endpoints?metric=latency&window=15m
Authorization: Bearer ****`,
    fields: [
      { key: "endpoint", label: "Endpoint", kind: "dimension" },
      { key: "p50", label: "p50 ms", kind: "metric" },
      { key: "p95", label: "p95 ms", kind: "metric" },
      { key: "p99", label: "p99 ms", kind: "metric" },
    ],
    rows: [
      { endpoint: "/auth/login", p50: 42, p95: 120, p99: 310 },
      { endpoint: "/orders", p50: 65, p95: 210, p99: 520 },
      { endpoint: "/search", p50: 110, p95: 380, p99: 890 },
      { endpoint: "/billing/invoice", p50: 88, p95: 260, p99: 610 },
      { endpoint: "/notifications", p50: 30, p95: 95, p99: 180 },
    ],
  },
];

export const getDataset = (id: string) => vizDatasets.find((d) => d.id === id);
export const datasetsForSource = (sourceId: string) =>
  vizDatasets.filter((d) => d.sourceId === sourceId);

// ─── Seed visualizations ────────────────────────────────────────────────────

export const seedVisualizations: VizConfig[] = [
  {
    id: "viz-cpu-mem",
    name: "CPU vs Memory",
    description: "Resource pressure across the last 30 minutes",
    type: "line",
    datasetId: "svc-metrics",
    xKey: "time",
    seriesKeys: ["cpu", "memory"],
    compare: "overlay",
    createdAt: "2026-06-28",
  },
  {
    id: "viz-req-err",
    name: "Requests vs Errors",
    description: "Traffic volume against error rate, normalized",
    type: "area",
    datasetId: "svc-metrics",
    xKey: "time",
    seriesKeys: ["requests", "errors"],
    compare: "normalized",
    createdAt: "2026-06-29",
  },
  {
    id: "viz-signups-revenue",
    name: "Signups vs Revenue",
    description: "Weekly growth from pg-analytics, side by side",
    type: "bar",
    datasetId: "pg-signups",
    xKey: "week",
    seriesKeys: ["signups", "revenue"],
    compare: "side-by-side",
    createdAt: "2026-06-30",
  },
  {
    id: "viz-orders-status",
    name: "Orders by status",
    description: "ERP order pipeline from mysql-legacy",
    type: "donut",
    datasetId: "mysql-orders",
    xKey: "status",
    seriesKeys: ["orders"],
    compare: "overlay",
    createdAt: "2026-06-30",
  },
  {
    id: "viz-mongo-events",
    name: "Event volume by type",
    description: "MongoDB events collection, last 7 days",
    type: "treemap",
    datasetId: "mongo-event-types",
    xKey: "type",
    seriesKeys: ["count"],
    compare: "overlay",
    createdAt: "2026-07-01",
  },
  {
    id: "viz-health-radar",
    name: "Golden signals radar",
    description: "Health dimensions per service via core-api",
    type: "radar",
    datasetId: "svc-health",
    xKey: "dimension",
    seriesKeys: ["gateway", "auth", "worker"],
    compare: "overlay",
    createdAt: "2026-07-01",
  },
  {
    id: "viz-error-heatmap",
    name: "Error heatmap",
    description: "Errors by service and hour of day",
    type: "heatmap",
    datasetId: "error-heat",
    xKey: "service",
    seriesKeys: ["h00", "h04", "h08", "h12", "h16", "h20"],
    compare: "overlay",
    createdAt: "2026-07-02",
  },
  {
    id: "viz-lineage-graph",
    name: "Data lineage",
    description: "Sources → indices/tables → services → dashboards & alerts",
    type: "graph",
    datasetId: "data-lineage",
    xKey: "upstream",
    seriesKeys: [],
    compare: "overlay",
    createdAt: "2026-07-02",
    graph: { sourceKey: "upstream", targetKey: "downstream", labelKey: "relation", valueKey: "events_per_min" },
  },
  {
    id: "viz-call-graph",
    name: "Service call graph",
    description: "Who calls whom, weighted by call volume",
    type: "graph",
    datasetId: "svc-call-graph",
    xKey: "caller",
    seriesKeys: [],
    compare: "overlay",
    createdAt: "2026-07-03",
    graph: { sourceKey: "caller", targetKey: "callee", valueKey: "calls" },
  },
];

// ─── Relationship graph ─────────────────────────────────────────────────────

export const vizGraphNodes: VizGraphNode[] = [
  { id: "es-prod", label: "es-prod-cluster", kind: "source", status: "healthy", meta: "Elasticsearch · 3 nodes", position: { x: 0, y: 120 } },
  { id: "pg-analytics", label: "pg-analytics", kind: "source", status: "healthy", meta: "PostgreSQL 16", position: { x: 0, y: 320 } },

  { id: "idx-logs", label: "logs-app-production-*", kind: "index", status: "healthy", meta: "482 GB · 91.2M docs", position: { x: 280, y: 40 } },
  { id: "idx-metrics", label: "metrics-system-*", kind: "index", status: "healthy", meta: "210 GB · 44.1M docs", position: { x: 280, y: 160 } },
  { id: "tbl-events", label: "events", kind: "table", status: "healthy", meta: "12.4M rows", position: { x: 280, y: 300 } },
  { id: "tbl-transactions", label: "transactions", kind: "table", status: "degraded", meta: "3.1M rows · vacuum lag", position: { x: 280, y: 420 } },

  { id: "svc-gateway", label: "API Gateway", kind: "service", status: "healthy", meta: "4.2k req/min", position: { x: 580, y: 100 } },
  { id: "svc-worker", label: "Worker Service", kind: "service", status: "degraded", meta: "p95 420ms", position: { x: 580, y: 240 } },
  { id: "svc-billing", label: "Billing Service", kind: "service", status: "healthy", meta: "950 req/min", position: { x: 580, y: 380 } },

  { id: "dash-overview", label: "Ops Overview", kind: "dashboard", status: "healthy", meta: "12 panels", position: { x: 880, y: 60 } },
  { id: "dash-billing", label: "Revenue Dashboard", kind: "dashboard", status: "healthy", meta: "6 panels", position: { x: 880, y: 320 } },
  { id: "alert-latency", label: "High p95 latency", kind: "alert", status: "critical", meta: "firing · 18m", position: { x: 880, y: 190 } },
  { id: "alert-vacuum", label: "Vacuum lag", kind: "alert", status: "degraded", meta: "pending", position: { x: 880, y: 440 } },
];

export const vizGraphEdges: VizGraphEdge[] = [
  { id: "e1", source: "es-prod", target: "idx-logs", label: "18k docs/s", active: true },
  { id: "e2", source: "es-prod", target: "idx-metrics", label: "6k docs/s", active: true },
  { id: "e3", source: "pg-analytics", target: "tbl-events" },
  { id: "e4", source: "pg-analytics", target: "tbl-transactions" },
  { id: "e5", source: "idx-logs", target: "svc-gateway", label: "ships logs" },
  { id: "e6", source: "idx-metrics", target: "svc-worker", label: "ships metrics" },
  { id: "e7", source: "tbl-events", target: "svc-worker", label: "reads" },
  { id: "e8", source: "tbl-transactions", target: "svc-billing", label: "reads" },
  { id: "e9", source: "svc-gateway", target: "dash-overview" },
  { id: "e10", source: "svc-worker", target: "dash-overview" },
  { id: "e11", source: "svc-worker", target: "alert-latency", label: "p95 > 400ms", active: true },
  { id: "e12", source: "svc-billing", target: "dash-billing" },
  { id: "e13", source: "tbl-transactions", target: "alert-vacuum", label: "lag > 1h" },
];
