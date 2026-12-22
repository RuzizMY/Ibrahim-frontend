// Data source connections — shared between /settings (CRUD) and the Sidebar tree.
// A "data source" is one named connection instance (IntelliJ-style): the same
// connector type can have any number of entries, each with its own credentials.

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
  | "telegram"
  | "email_smtp"
  | "resend"
  | "slack"
  | "whatsapp"
  | "teams"
  | "pagerduty"
  | "apache_fineract"
  | "jira"
  | "notion"
  | "clickup";

/** Integrations are grouped by what they do, not by vendor. */
export type ConnectorCategory = "data" | "notification" | "tracker";

export type FormValues = Record<string, string>;

export type DataSourceStatus = "connected" | "error";

export interface DataSourceEntry {
  id: string;
  name: string;
  type: ConnectorType;
  status: DataSourceStatus;
  values: FormValues;
}

export const DEFAULT_FORMS: Record<ConnectorType, FormValues> = {
  elasticsearch: { url: "", username: "", password: "", apiKey: "", indexPrefix: "", sslVerify: "true" },
  postgresql: { host: "", port: "5432", database: "", username: "", password: "", sslMode: "prefer" },
  mysql: { host: "", port: "3306", database: "", username: "", password: "", ssl: "false" },
  // Wire-compatible engines: the form of the driver they reuse, with their own port.
  mariadb: { host: "", port: "3306", database: "", username: "", password: "", ssl: "false" },
  cockroachdb: { host: "", port: "26257", database: "defaultdb", username: "", password: "", sslMode: "require" },
  timescaledb: { host: "", port: "5432", database: "", username: "", password: "", sslMode: "prefer" },
  // Read-only engines — queried from Query Labs, not usable for datasets or APIs.
  mssql: { host: "", port: "1433", database: "", username: "", password: "", encrypt: "true", trustServerCertificate: "false" },
  oracle: { host: "", port: "1521", serviceName: "", username: "", password: "" },
  firebird: { host: "", port: "3050", database: "", username: "SYSDBA", password: "", charset: "UTF8" },
  // SQL Account keeps each company in a Firebird .FDB file on the server's disk.
  sql_account: { host: "", port: "3050", database: "", username: "SYSDBA", password: "", charset: "UTF8" },
  mongodb: { uri: "", database: "", authSource: "admin", username: "", password: "", ssl: "false" },
  bearer: { name: "", token: "", baseUrl: "", headerName: "Authorization", prefix: "Bearer" },
  // PLAN_12 D0.3 — a Google service-account key. `clientEmail` is derived from
  // the pasted key rather than typed: it is the address files have to be shared
  // with, so it belongs on screen, and asking for it twice would only be a
  // chance to get it wrong.
  google_drive: { serviceAccountJson: "", clientEmail: "", projectId: "", folderId: "" },
  aws_s3: {
    region: "us-east-1",
    bucket: "",
    prefix: "",
    accessKeyId: "",
    secretAccessKey: "",
    sessionToken: "",
    endpoint: "",
    forcePathStyle: "false",
  },
  cloudflare_r2: {
    accountId: "",
    bucket: "",
    prefix: "",
    accessKeyId: "",
    secretAccessKey: "",
    endpoint: "",
    forcePathStyle: "true",
  },
  minio: {
    endpoint: "http://localhost:9000",
    bucket: "",
    prefix: "",
    accessKeyId: "",
    secretAccessKey: "",
    region: "us-east-1",
    forcePathStyle: "true",
    sslVerify: "true",
  },
  // `connectionMode` is the form's answer to "which credential do we query with",
  // and the backend reads it rather than inferring from whichever secret is set
  supabase: {
    projectUrl: "",
    connectionMode: "url",
    anonKey: "",
    serviceRoleKey: "",
    databaseUrl: "",
    host: "",
    port: "5432",
    database: "postgres",
    // blank, NOT "postgres": the pooler takes its tenant from the username, so
    // blank is what lets the server derive `postgres.<ref>`. Prefilling the bare
    // name made that derivation unreachable and every pooler connection failed
    // with Supavisor's "Tenant or user not found".
    username: "",
    password: "",
    sslMode: "require",
  },
  telegram: { botToken: "", chatId: "", parseMode: "HTML", webhookUrl: "" },
  email_smtp: {
    host: "",
    port: "587",
    username: "",
    password: "",
    secure: "false",
    rejectUnauthorized: "true",
    fromEmail: "",
    fromName: "",
    toEmail: "",
  },
  resend: { apiKey: "", fromEmail: "", fromName: "", toEmail: "", replyTo: "" },
  // PLAN_10 Phase 3 — support channel senders (also usable for notifications)
  slack: { botToken: "", webhookUrl: "", channel: "", signingSecret: "" },
  whatsapp: { accessToken: "", phoneNumberId: "", toPhone: "", appSecret: "" },
  teams: { webhookUrl: "", securityToken: "" },
  // DATADOG_IMPLT_2 O4 — Events API v2: an alert triggers, a resolve resolves, keyed by alert id
  pagerduty: { routingKey: "" },
  // CORE_BANKING.md — REST target for the apache-fineract app's stream worker.
  // Basic auth uses username/password; bearer/oauth2 use accessToken.
  apache_fineract: {
    baseUrl: "",
    tenantId: "default",
    apiBasePath: "/fineract-provider/api/v1",
    authMode: "basic",
    username: "",
    password: "",
    accessToken: "",
  },
  // TRACKER_SYNC.md step 1 — a Jira site a case can open or link issues in.
  // `deployment` decides auth and REST version, so it is asked, never guessed
  // from the hostname. priorityP1..P4 are Jira priority ids (config is flat).
  jira: {
    deployment: "cloud",
    siteUrl: "",
    email: "",
    apiToken: "",
    personalAccessToken: "",
    defaultProjectKey: "",
    defaultIssueTypeId: "",
    priorityP1: "",
    priorityP2: "",
    priorityP3: "",
    priorityP4: "",
  },
  // NOTION.md §4 — one Notion internal integration. It reaches only what was shared
  // with it. priorityP1..P4 are option NAMES of the tracker's priority property;
  // `roles` (which property plays which role) is edited from the Create dialog,
  // against the live schema, so it has no field here.
  notion: {
    integrationToken: "",
    defaultDataSourceId: "",
    // NOTION.md §8 — where a postmortem is published, and what it may include
    postmortemParent: "",
    postmortemParentKind: "page",
    postmortemIncludeNotes: "false",
    postmortemIncludeCustomer: "false",
    priorityP1: "",
    priorityP2: "",
    priorityP3: "",
    priorityP4: "",
  },
  // CLICKUP.md §3 — one ClickUp workspace. `teamId` can stay blank while the token
  // sees exactly one. priorityP1..P4 are ClickUp's fixed ids (1 Urgent … 4 Low);
  // blank = P1→1 … P4→4. `caseLinkFields` is edited from the Create dialog.
  clickup: {
    apiToken: "",
    teamId: "",
    defaultListId: "",
    priorityP1: "",
    priorityP2: "",
    priorityP3: "",
    priorityP4: "",
  },
};

/** Which tab a connector lives under in /settings. */
export const CONNECTOR_CATEGORY: Record<ConnectorType, ConnectorCategory> = {
  elasticsearch: "data",
  postgresql: "data",
  mysql: "data",
  mariadb: "data",
  cockroachdb: "data",
  timescaledb: "data",
  mssql: "data",
  oracle: "data",
  firebird: "data",
  sql_account: "data",
  mongodb: "data",
  bearer: "data",
  google_drive: "data",
  aws_s3: "data",
  cloudflare_r2: "data",
  minio: "data",
  supabase: "data",
  telegram: "notification",
  email_smtp: "notification",
  resend: "notification",
  slack: "notification",
  whatsapp: "notification",
  teams: "notification",
  pagerduty: "notification",
  apache_fineract: "data",
  jira: "tracker",
  notion: "tracker",
  clickup: "tracker",
};

export const seedDataSources: DataSourceEntry[] = [
  {
    id: "es-prod",
    name: "es-prod-cluster",
    type: "elasticsearch",
    status: "connected",
    values: { ...DEFAULT_FORMS.elasticsearch, url: "https://es-prod.internal:9200", username: "elastic", indexPrefix: "logs-*" },
  },
  {
    id: "es-staging",
    name: "es-staging-cluster",
    type: "elasticsearch",
    status: "connected",
    values: { ...DEFAULT_FORMS.elasticsearch, url: "https://es-staging.internal:9200", username: "elastic" },
  },
  {
    id: "pg-analytics",
    name: "pg-analytics",
    type: "postgresql",
    status: "connected",
    values: { ...DEFAULT_FORMS.postgresql, host: "db.prod.internal", database: "analytics", username: "postgres" },
  },
  {
    id: "mysql-legacy",
    name: "mysql-legacy",
    type: "mysql",
    status: "error",
    values: { ...DEFAULT_FORMS.mysql, host: "mysql.legacy.internal", database: "legacy_app", username: "root" },
  },
];

// ─── Mock introspection ─────────────────────────────────────────────────────
// What the sidebar tree shows under each connection. Real backend would list
// this via SHOW DATABASES / information_schema / _cat/indices per connection;
// until then it is keyed by connection id, with a fallback derived from the
// connection's own form values.

export interface SqlDatabase {
  name: string;
  tables: string[];
}

export const MOCK_ES_INDICES: Record<string, string[]> = {
  "es-prod": ["logs-app-production-*", "metrics-system-*", "audit-events-*"],
  "es-staging": ["logs-app-staging-*"],
};

export const MOCK_SQL_DATABASES: Record<string, SqlDatabase[]> = {
  "pg-analytics": [
    { name: "analytics", tables: ["users", "transactions", "events", "sessions", "products"] },
    { name: "reporting", tables: ["daily_rollups", "kpi_snapshots"] },
  ],
  "mysql-legacy": [],
};

export function esIndicesFor(entry: DataSourceEntry): string[] {
  return MOCK_ES_INDICES[entry.id] ?? (entry.values.indexPrefix ? [entry.values.indexPrefix] : []);
}

export function sqlDatabasesFor(entry: DataSourceEntry): SqlDatabase[] {
  const mocked = MOCK_SQL_DATABASES[entry.id];
  if (mocked) return mocked;
  return entry.values.database ? [{ name: entry.values.database, tables: [] }] : [];
}
