// Shared shapes used across every domain module.

/** Cursor-paginated list response. Cursor encodes (createdAt, id) of the last row. */
export interface Page<T> {
  items: T[];
  nextCursor: string | null;
}

/** Standard cursor-pagination query params. */
export interface ListQuery {
  limit?: number;
  cursor?: string;
  /**
   * docs/TEAMS.md §8 — `mine` · a team slug · `unowned`. Honoured by the lists of
   * ownable objects (applications, services, nodes, clusters); ignored elsewhere.
   */
  team?: string;
}

/** Workspace membership roles, ascending. */
export type Role = "viewer" | "editor" | "admin" | "owner";

/** Registered connector types (mirrors the connector registry). */
export type ConnectorType =
  | "elasticsearch"
  | "postgresql"
  | "mysql"
  | "mariadb"
  | "cockroachdb"
  | "timescaledb"
  | "mssql"
  | "oracle"
  | "firebird"
  | "sql_account"
  | "mongodb"
  | "bearer"
  | "google_drive"
  | "aws_s3"
  | "cloudflare_r2"
  | "minio"
  | "supabase"
  | "slack"
  | "email_smtp"
  | "resend"
  | "telegram"
  | "whatsapp"
  | "teams"
  | "pagerduty"
  | "apache_fineract"
  | "jira"
  | "notion"
  | "clickup";

export type SourceStatus = "connected" | "error" | "unknown";

export type Severity = "critical" | "warning" | "info";

export type Environment = "dev" | "staging" | "production";

export type DeploymentStatus =
  | "pending"
  | "in_progress"
  | "healthy"
  | "unhealthy"
  | "rolled_back"
  | "failed";

export type HttpMethod = "GET" | "POST" | "PUT" | "PATCH" | "DELETE" | "HEAD" | "OPTIONS";

/** Relative/absolute time-range unions used by searches, dashboards, and viz. */
export type RelativeRangeValue = "15m" | "1h" | "6h" | "24h" | "7d";

export type TimeRange =
  | { type: "relative"; value: RelativeRangeValue }
  | { type: "absolute"; from: string; to: string };

/** Field-based time-range used by data/panel fetch bodies. */
export interface FieldTimeRange {
  field: string;
  from?: string;
  to?: string;
}

/** Result of a connector ping / connection test. */
export interface PingResult {
  ok: boolean;
  message?: string;
  [key: string]: unknown;
}
