"use client";

import { TrackerSyncPanel } from "@/components/trackers/TrackerSyncPanel";
import { IntegrationMark } from "@/components/settings/IntegrationMark";
import { useEffect, useState } from "react";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { FilterChips, FocusRow, Frame, GlowCard, Panel, StatusPill, confirmAction, statusTone, type Status, InfoTip } from "@/components/ops";
import { AdvancedSection } from "@/components/apps/AdvancedSection";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  CheckCircle2,
  XCircle,
  Loader2,
  Eye,
  EyeOff,
  Zap,
  Save,
  ChevronRight,
  Plus,
  Trash2,
  Send,
  AlertTriangle,
  Cloud,
} from "lucide-react";
import { cn } from "@/lib/utils";
import {
  CONNECTOR_CATEGORY,
  DEFAULT_FORMS,
  type ConnectorCategory,
  type ConnectorType,
  type FormValues,
} from "@/lib/data-sources";
import type { Source } from "@/lib/api/endpoints/data-sources";
import {
  useDataSources,
  useCreateDataSource,
  useUpdateDataSource,
  useDeleteDataSource,
} from "@/hooks/api/useDataSources";
import {
  toCreateInput,
  toUpdateInput,
  toTestConfig,
  toFormValues,
  isFormConnector,
} from "@/lib/connectors";
import { QueryState } from "@/components/api/QueryState";
import { toast } from "@/components/api/toast";
import { api, isApiError } from "@/lib/api";
import { CloudAccountDetail, CloudConnectPane } from "@/components/cloud/CloudAccountsPanel";
import { CLOUD_PROVIDERS } from "@/components/cloud/shared";
import { useCloudAccounts } from "@/hooks/api/useCloudAccounts";
import { useGitConnections } from "@/hooks/api/usePipelines";
import type { CloudAccountProvider } from "@/lib/api/endpoints/cloud-accounts";
import type { ConnectProviderId, GitConnection } from "@/lib/api/endpoints/pipelines";
import { GitConnectionDetail, GitConnectPane } from "@/components/settings/GitConnectionsPanel";
import { githubAppErrorText } from "@/components/settings/GithubAppConnect";
import { CONNECT_LABELS, ConnectPickDialog, OAuthConnect, connectErrorText } from "@/components/settings/OAuthConnect";
import { FirewallPanel } from "@/components/settings/FirewallPanel";
import { SigningKeyPanel } from "@/components/settings/SigningKeyPanel";
import { RegistryPanel } from "@/components/settings/RegistryPanel";
import { EgressPanel } from "@/components/settings/EgressPanel";
import { BackupDestinationsPanel } from "@/components/settings/BackupDestinationsPanel";
import { BuildHostsPanel } from "@/components/settings/BuildHostsPanel";
import { PlatformSettingsPanel } from "@/components/settings/PlatformSettingsPanel";
import { usePlatformAccess } from "@/hooks/api/usePlatform";
import { SecuritySettingsPanel } from "@/components/security/SecuritySettingsPanel";
import { TelemetryLimitsPanel } from "@/components/telemetry/TelemetryLimitsPanel";
import { ApiTokensPanel } from "./ApiTokensPanel";
import { MembersPanel } from "./MembersPanel";
import { TeamsPanel } from "./TeamsPanel";
import { AccessPanel } from "./AccessPanel";
import { InfrastructurePanel } from "@/components/deployments/InfrastructurePanel";
import { CiSettingsPanel } from "@/components/ci/CiSettingsPanel";
import { SupportSettings } from "@/components/support/settings/SupportSettings";
import { AssistantSettingsPanel } from "@/components/assistant/AssistantSettingsPanel";
import { useMyAccess } from "@/hooks/api/useTeams";
import type { ModuleKey } from "@/lib/api/endpoints/teams";

// ─── Connector Definitions ──────────────────────────────────────────────────

type TestStatus = "idle" | "testing" | "success" | "error";

interface ConnectorMeta {
  id: ConnectorType;
  name: string;
  tagline: string;
  category: ConnectorCategory;
  icon: React.ReactNode;
}

const CONNECTORS: ConnectorMeta[] = [
  {
    id: "elasticsearch",
    name: "Elasticsearch",
    tagline: "Search & analytics engine",
    category: "data",
    icon: <IntegrationMark id="elasticsearch" label="Elasticsearch" />,
  },
  {
    id: "postgresql",
    name: "PostgreSQL",
    tagline: "Relational database",
    category: "data",
    icon: <IntegrationMark id="postgresql" label="PostgreSQL" />,
  },
  {
    id: "mysql",
    name: "MySQL",
    tagline: "Open-source RDBMS",
    category: "data",
    icon: <IntegrationMark id="mysql" label="MySQL" />,
  },
  {
    id: "mariadb",
    name: "MariaDB",
    tagline: "MySQL-compatible RDBMS",
    category: "data",
    icon: <IntegrationMark id="mariadb" label="MariaDB" />,
  },
  {
    id: "mssql",
    name: "Microsoft SQL Server",
    tagline: "SQL Server & Azure SQL · read-only",
    category: "data",
    icon: <IntegrationMark id="mssql" label="Microsoft SQL Server" />,
  },
  {
    id: "oracle",
    name: "Oracle Database",
    tagline: "Oracle 12c and later · read-only",
    category: "data",
    icon: <IntegrationMark id="oracle" label="Oracle Database" />,
  },
  {
    id: "sql_account",
    name: "SQL Account",
    tagline: "E Stream accounting database · read-only",
    category: "data",
    icon: <IntegrationMark id="sql_account" label="SQL Account" />,
  },
  {
    id: "firebird",
    name: "Firebird",
    tagline: "Firebird 3 and later · read-only",
    category: "data",
    icon: <IntegrationMark id="firebird" label="Firebird" />,
  },
  {
    id: "cockroachdb",
    name: "CockroachDB",
    tagline: "Distributed SQL, Postgres wire",
    category: "data",
    icon: <IntegrationMark id="cockroachdb" label="CockroachDB" />,
  },
  {
    id: "timescaledb",
    name: "TimescaleDB",
    tagline: "Time-series on Postgres",
    category: "data",
    icon: <IntegrationMark id="timescaledb" label="TimescaleDB" />,
  },
  {
    id: "mongodb",
    name: "MongoDB",
    tagline: "Document database",
    category: "data",
    icon: <IntegrationMark id="mongodb" label="MongoDB" />,
  },
  {
    id: "bearer",
    name: "Bearer Token",
    tagline: "HTTP authorization",
    category: "data",
    icon: <IntegrationMark id="bearer" label="Bearer Token" />,
  },
  {
    id: "google_drive",
    name: "Google Drive",
    tagline: "Sheets & files as datasets",
    category: "data",
    icon: <IntegrationMark id="google_drive" label="Google Drive" />,
  },
  {
    id: "aws_s3",
    name: "AWS S3",
    tagline: "Object storage for datasets",
    category: "data",
    icon: <IntegrationMark id="aws_s3" label="AWS S3" />,
  },
  {
    id: "cloudflare_r2",
    name: "Cloudflare R2",
    tagline: "S3-compatible lake storage",
    category: "data",
    icon: <IntegrationMark id="cloudflare_r2" label="Cloudflare R2" />,
  },
  {
    id: "minio",
    name: "MinIO",
    tagline: "Self-hosted S3-compatible storage",
    category: "data",
    icon: <IntegrationMark id="minio" label="MinIO" />,
  },
  {
    id: "supabase",
    name: "Supabase",
    tagline: "Postgres, API and storage",
    category: "data",
    icon: <IntegrationMark id="supabase" label="Supabase" />,
  },
  // CORE_BANKING.md — REST target the apache-fineract app's stream worker delivers to
  {
    id: "apache_fineract",
    name: "Apache Fineract",
    tagline: "Core banking REST API",
    category: "data",
    icon: <IntegrationMark id="apache_fineract" label="Apache Fineract" />,
  },
  {
    id: "telegram",
    name: "Telegram",
    tagline: "Bot notifications",
    category: "notification",
    icon: <IntegrationMark id="telegram" label="Telegram" />,
  },
  {
    id: "email_smtp",
    name: "SMTP",
    tagline: "Email via your own mail server",
    category: "notification",
    icon: <IntegrationMark id="email_smtp" label="SMTP" />,
  },
  {
    id: "resend",
    name: "Resend",
    tagline: "Transactional email API",
    category: "notification",
    icon: <IntegrationMark id="resend" label="Resend" />,
  },
  // PLAN_10 Phase 3 — support channel senders
  {
    id: "slack",
    name: "Slack",
    tagline: "Bot or incoming webhook",
    category: "notification",
    icon: <IntegrationMark id="slack" label="Slack" />,
  },
  {
    id: "whatsapp",
    name: "WhatsApp",
    tagline: "Meta Cloud API messaging",
    category: "notification",
    icon: <IntegrationMark id="whatsapp" label="WhatsApp" />,
  },
  {
    id: "teams",
    name: "Microsoft Teams",
    tagline: "Incoming webhook",
    category: "notification",
    icon: <IntegrationMark id="teams" label="Microsoft Teams" />,
  },
  // DATADOG_IMPLT_2 O4 — alert rules page on-call; one PagerDuty incident per alert
  {
    id: "pagerduty",
    name: "PagerDuty",
    tagline: "Events API v2 — page on-call from alert rules",
    category: "notification",
    icon: <IntegrationMark id="pagerduty" label="PagerDuty" />,
  },
  // TRACKER_SYNC.md — where a case's engineering work is tracked
  {
    id: "jira",
    name: "Jira",
    tagline: "Cloud or Data Center — open and link issues from cases",
    category: "tracker",
    icon: <IntegrationMark id="jira" label="Jira" />,
  },
  {
    id: "notion",
    name: "Notion",
    tagline: "Internal integration — open and link database rows from cases",
    category: "tracker",
    icon: <IntegrationMark id="notion" label="Notion" />,
  },
  {
    id: "clickup",
    name: "ClickUp",
    tagline: "Personal API token — open and link tasks from cases",
    category: "tracker",
    icon: <IntegrationMark id="clickup" label="ClickUp" />,
  },
];

/** Words that differ per settings tab — one table instead of a ternary per string. */
const CATEGORY_COPY: Record<
  ConnectorCategory,
  { crumb: string; noun: string; add: string; empty: string; pickTitle: string; pickBlurb: string }
> = {
  data: {
    crumb: "data sources",
    noun: "source",
    add: "Add data source",
    empty: "No connections yet. Add your first data source.",
    pickTitle: "Add a data source",
    pickBlurb: "Pick a connector type. You can add as many connections of the same type as you need.",
  },
  notification: {
    crumb: "integrations",
    noun: "channel",
    add: "Add notification channel",
    empty: "No channels yet. Add SMTP, Telegram, or Resend.",
    pickTitle: "Add a notification channel",
    pickBlurb: "Pick a provider. Each integration keeps its own credentials and can be tested independently.",
  },
  tracker: {
    crumb: "trackers",
    noun: "tracker",
    add: "Add issue tracker",
    empty: "No trackers yet. Connect Jira, Notion or ClickUp to open records from cases.",
    pickTitle: "Connect an issue tracker",
    pickBlurb: "One connection per Jira site, Notion workspace or ClickUp workspace. Cases and incidents can then open or link records in it.",
  },
};

const META: Record<ConnectorType, ConnectorMeta> = Object.fromEntries(
  CONNECTORS.map((c) => [c.id, c])
) as Record<ConnectorType, ConnectorMeta>;

function primaryFilled(type: ConnectorType, vals: FormValues): boolean {
  switch (type) {
    case "elasticsearch": return !!vals.url;
    case "postgresql":
    case "mysql":
    case "mariadb":
    case "cockroachdb":
    case "timescaledb": return !!vals.host;
    case "mssql": return !!(vals.host && vals.database && vals.username);
    case "oracle": return !!(vals.host && vals.serviceName && vals.username);
    case "firebird":
    case "sql_account": return !!(vals.host && vals.database);
    case "mongodb": return !!(vals.uri || vals.database);
    case "bearer": return !!vals.token;
    case "google_drive": return !!vals.serviceAccountJson;
    case "aws_s3": return !!(vals.bucket && vals.accessKeyId && vals.secretAccessKey);
    case "cloudflare_r2": return !!(vals.accountId && vals.bucket && vals.accessKeyId && vals.secretAccessKey);
    case "minio": return !!(vals.endpoint && vals.bucket && vals.accessKeyId && vals.secretAccessKey);
    // the database credential named by the toggle, not a key: every query path
    // here is the Postgres wire, and an anon key would save a connection that can
    // never read a row. Checking the OTHER mode's field would let Test pass on a
    // credential the backend is not going to read.
    case "supabase":
      return !!vals.projectUrl && !!(vals.connectionMode === "fields" ? vals.password : vals.databaseUrl);
    case "telegram": return !!vals.botToken;
    case "email_smtp": return !!(vals.host && vals.fromEmail);
    case "resend": return !!(vals.apiKey && vals.fromEmail);
    case "slack": return !!(vals.botToken || vals.webhookUrl);
    case "whatsapp": return !!(vals.accessToken && vals.phoneNumberId);
    case "teams": return !!vals.webhookUrl;
    case "pagerduty": return !!vals.routingKey;
    case "apache_fineract":
      return !!vals.baseUrl && (vals.authMode === "basic" ? !!(vals.username && vals.password) : !!vals.accessToken);
    case "jira":
      return !!vals.siteUrl && (vals.deployment === "datacenter" ? !!vals.personalAccessToken : !!(vals.email && vals.apiToken));
    case "notion": return !!vals.integrationToken;
    case "clickup": return !!vals.apiToken;
  }
}

/**
 * Why a test is still blocked. Only the types whose requirement is not obvious
 * from the form need an entry — "fill the fields" is a fine answer when there is
 * one field and it is empty, and a bad one when a reader has filled three boxes
 * and the one that matters is labelled optional.
 */
const MISSING_HINT: Partial<Record<ConnectorType, string | ((vals: FormValues) => string)>> = {
  supabase: (vals) =>
    vals.connectionMode === "fields"
      ? "Add the database password. Ibrahim queries Supabase over Postgres — an anon or service_role key cannot run a query."
      : "Paste the connection string, or switch to host and password. Ibrahim queries Supabase over Postgres — an anon or service_role key cannot run a query.",
  apache_fineract: "Add the base URL and the credential for the selected auth mode.",
  mssql: "Add the host, the database name and a login.",
  oracle: "Add the host, the service name and a user.",
  firebird: "Add the host and the database path or alias.",
  sql_account: "Add the host and the path of the company's .FDB file on that machine.",
};

function missingHint(type: ConnectorType, vals: FormValues): string {
  const hint = MISSING_HINT[type];
  if (!hint) return "Fill in the required connection fields first.";
  return typeof hint === "function" ? hint(vals) : hint;
}

const lbl = "text-[11px] font-normal text-fg-subtle";

/** A saved connection's last probe result → tone. `unknown` means never tested. */
function sourceTone(status: Source["status"] | undefined): Status {
  if (status === "connected") return "ok";
  if (status === "error") return "error";
  return "warn";
}

function sourceStatusPill(source: Source | null) {
  if (!source) return <StatusPill status="neutral">not saved</StatusPill>;
  const label = source.status === "connected" ? "connected" : source.status === "error" ? "error" : "untested";
  return <StatusPill status={sourceTone(source.status)}>{label}</StatusPill>;
}

// ─── Password Field ──────────────────────────────────────────────────────────

function SecretInput({
  id,
  value,
  onChange,
  placeholder,
  fontMono = true,
}: {
  id: string;
  value: string;
  onChange: (v: string) => void;
  placeholder?: string;
  fontMono?: boolean;
}) {
  const [show, setShow] = useState(false);
  return (
    <div className="relative">
      <Input
        id={id}
        type={show ? "text" : "password"}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder={placeholder ?? "••••••••••••"}
        className={cn("pr-10 text-sm", fontMono && "font-mono text-xs")}
      />
      <button
        type="button"
        onClick={() => setShow((s) => !s)}
        className="absolute right-3 top-1/2 -translate-y-1/2 text-fg-subtle transition-colors duration-200 hover:text-foreground"
        tabIndex={-1}
      >
        {show ? <EyeOff className="size-3.5" /> : <Eye className="size-3.5" />}
      </button>
    </div>
  );
}

// ─── Form Sections ────────────────────────────────────────────────────────────

function FieldRow({ children }: { children: React.ReactNode }) {
  return <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">{children}</div>;
}

function Field({ label, children, full }: { label: string; children: React.ReactNode; full?: boolean }) {
  return (
    <div className={cn("space-y-1.5", full && "sm:col-span-2")}>
      <Label className={lbl}>{label}</Label>
      {children}
    </div>
  );
}

function ElasticsearchForm({ values, onChange }: { values: FormValues; onChange: (k: string, v: string) => void }) {
  return (
    <div className="space-y-3">
      <Field label="Node URL" full>
        <Input value={values.url} onChange={(e) => onChange("url", e.target.value)} placeholder="https://localhost:9200" className="text-sm tabular-nums" />
      </Field>
      <FieldRow>
        <Field label="Username">
          <Input value={values.username} onChange={(e) => onChange("username", e.target.value)} placeholder="elastic" className="text-sm" />
        </Field>
        <Field label="Password">
          <SecretInput id="es-pass" value={values.password} onChange={(v) => onChange("password", v)} />
        </Field>
      </FieldRow>
      <Field label="API Key (alternative to user/pass)" full>
        <SecretInput id="es-apikey" value={values.apiKey} onChange={(v) => onChange("apiKey", v)} placeholder="base64-encoded-api-key" />
      </Field>
      <FieldRow>
        <Field label="Index Prefix">
          <Input value={values.indexPrefix} onChange={(e) => onChange("indexPrefix", e.target.value)} placeholder="logs-*" className="text-sm tabular-nums" />
        </Field>
        <Field label="SSL Verification">
          <Select value={values.sslVerify} onValueChange={(v) => onChange("sslVerify", v ?? "")}>
            <SelectTrigger className="w-full text-sm">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="true">Enabled</SelectItem>
              <SelectItem value="false">Disabled (insecure)</SelectItem>
            </SelectContent>
          </Select>
        </Field>
      </FieldRow>
    </div>
  );
}

function PostgreSQLForm({ values, onChange }: { values: FormValues; onChange: (k: string, v: string) => void }) {
  return (
    <div className="space-y-3">
      <FieldRow>
        <Field label="Host">
          <Input value={values.host} onChange={(e) => onChange("host", e.target.value)} placeholder="db.prod.internal" className="text-sm tabular-nums" />
        </Field>
        <Field label="Port">
          <Input value={values.port} onChange={(e) => onChange("port", e.target.value)} placeholder="5432" type="number" className="text-sm tabular-nums" />
        </Field>
      </FieldRow>
      <Field label="Default Database (optional — all visible databases are listed)" full>
        <Input value={values.database} onChange={(e) => onChange("database", e.target.value)} placeholder="analytics" className="text-sm tabular-nums" />
      </Field>
      <FieldRow>
        <Field label="Username">
          <Input value={values.username} onChange={(e) => onChange("username", e.target.value)} placeholder="postgres" className="text-sm" />
        </Field>
        <Field label="Password">
          <SecretInput id="pg-pass" value={values.password} onChange={(v) => onChange("password", v)} />
        </Field>
      </FieldRow>
      <Field label="SSL Mode">
        <Select value={values.sslMode} onValueChange={(v) => onChange("sslMode", v ?? "")}>
          <SelectTrigger className="w-full text-sm">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="disable">Disable</SelectItem>
            <SelectItem value="allow">Allow</SelectItem>
            <SelectItem value="prefer">Prefer</SelectItem>
            <SelectItem value="require">Require</SelectItem>
            <SelectItem value="verify-full">Verify Full</SelectItem>
          </SelectContent>
        </Select>
      </Field>
    </div>
  );
}

function MySQLForm({ values, onChange }: { values: FormValues; onChange: (k: string, v: string) => void }) {
  return (
    <div className="space-y-3">
      <FieldRow>
        <Field label="Host">
          <Input value={values.host} onChange={(e) => onChange("host", e.target.value)} placeholder="mysql.prod.internal" className="text-sm tabular-nums" />
        </Field>
        <Field label="Port">
          <Input value={values.port} onChange={(e) => onChange("port", e.target.value)} placeholder="3306" type="number" className="text-sm tabular-nums" />
        </Field>
      </FieldRow>
      <Field label="Default Database (optional — all visible databases are listed)" full>
        <Input value={values.database} onChange={(e) => onChange("database", e.target.value)} placeholder="myapp" className="text-sm tabular-nums" />
      </Field>
      <FieldRow>
        <Field label="Username">
          <Input value={values.username} onChange={(e) => onChange("username", e.target.value)} placeholder="root" className="text-sm" />
        </Field>
        <Field label="Password">
          <SecretInput id="mysql-pass" value={values.password} onChange={(v) => onChange("password", v)} />
        </Field>
      </FieldRow>
      <Field label="SSL / TLS">
        <Select value={values.ssl} onValueChange={(v) => onChange("ssl", v ?? "")}>
          <SelectTrigger className="w-full text-sm">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="false">Disabled</SelectItem>
            <SelectItem value="true">Enabled</SelectItem>
          </SelectContent>
        </Select>
      </Field>
    </div>
  );
}

/** Shown on the engines the platform can read from but not build on. */
function ReadOnlyNote() {
  return (
    <p className="text-[11px] leading-relaxed text-fg-subtle">
      Read-only. This connection can be queried from Query Labs and its tables browsed, but it cannot back a
      dataset, a chart or a deployed API. Statements run in a transaction that is rolled back — connect with a
      database user that only has read access anyway.
    </p>
  );
}

function MssqlForm({ values, onChange }: { values: FormValues; onChange: (k: string, v: string) => void }) {
  return (
    <div className="space-y-3">
      <FieldRow>
        <Field label="Host">
          <Input value={values.host} onChange={(e) => onChange("host", e.target.value)} placeholder="sql.prod.internal" className="text-sm tabular-nums" />
        </Field>
        <Field label="Port">
          <Input value={values.port} onChange={(e) => onChange("port", e.target.value)} placeholder="1433" type="number" className="text-sm tabular-nums" />
        </Field>
      </FieldRow>
      <Field label="Database" full>
        <Input value={values.database} onChange={(e) => onChange("database", e.target.value)} placeholder="ERP" className="text-sm tabular-nums" />
      </Field>
      <FieldRow>
        <Field label="Login">
          <Input value={values.username} onChange={(e) => onChange("username", e.target.value)} placeholder="report_reader" className="text-sm" />
        </Field>
        <Field label="Password">
          <SecretInput id="mssql-pass" value={values.password} onChange={(v) => onChange("password", v)} />
        </Field>
      </FieldRow>
      <FieldRow>
        <Field label="Encrypt connection">
          <Select value={values.encrypt} onValueChange={(v) => onChange("encrypt", v ?? "")}>
            <SelectTrigger className="w-full text-sm">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="true">Enabled</SelectItem>
              <SelectItem value="false">Disabled</SelectItem>
            </SelectContent>
          </Select>
        </Field>
        <Field label="Server certificate">
          <Select value={values.trustServerCertificate} onValueChange={(v) => onChange("trustServerCertificate", v ?? "")}>
            <SelectTrigger className="w-full text-sm">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="false">Verify</SelectItem>
              <SelectItem value="true">Trust (self-signed)</SelectItem>
            </SelectContent>
          </Select>
        </Field>
      </FieldRow>
      <p className="text-[11px] leading-relaxed text-fg-subtle">
        SQL Server login only — Windows authentication is not supported. An on-premises server usually has a
        self-signed certificate: set Server certificate to Trust.
      </p>
      <ReadOnlyNote />
    </div>
  );
}

function OracleForm({ values, onChange }: { values: FormValues; onChange: (k: string, v: string) => void }) {
  return (
    <div className="space-y-3">
      <FieldRow>
        <Field label="Host">
          <Input value={values.host} onChange={(e) => onChange("host", e.target.value)} placeholder="oracle.prod.internal" className="text-sm tabular-nums" />
        </Field>
        <Field label="Port">
          <Input value={values.port} onChange={(e) => onChange("port", e.target.value)} placeholder="1521" type="number" className="text-sm tabular-nums" />
        </Field>
      </FieldRow>
      <Field label="Service name (not the SID)" full>
        <Input value={values.serviceName} onChange={(e) => onChange("serviceName", e.target.value)} placeholder="ORCLPDB1" className="text-sm tabular-nums" />
      </Field>
      <FieldRow>
        <Field label="Username">
          <Input value={values.username} onChange={(e) => onChange("username", e.target.value)} placeholder="REPORT_READER" className="text-sm" />
        </Field>
        <Field label="Password">
          <SecretInput id="oracle-pass" value={values.password} onChange={(v) => onChange("password", v)} />
        </Field>
      </FieldRow>
      <ReadOnlyNote />
    </div>
  );
}

function FirebirdForm({
  type,
  values,
  onChange,
}: {
  type: "firebird" | "sql_account";
  values: FormValues;
  onChange: (k: string, v: string) => void;
}) {
  const account = type === "sql_account";
  return (
    <div className="space-y-3">
      <FieldRow>
        <Field label={account ? "Host (the PC running SQL Account's Firebird server)" : "Host"}>
          <Input value={values.host} onChange={(e) => onChange("host", e.target.value)} placeholder={account ? "192.168.1.10" : "firebird.internal"} className="text-sm tabular-nums" />
        </Field>
        <Field label="Port">
          <Input value={values.port} onChange={(e) => onChange("port", e.target.value)} placeholder="3050" type="number" className="text-sm tabular-nums" />
        </Field>
      </FieldRow>
      <Field label={account ? "Company database file (path on that PC)" : "Database (server path or alias)"} full>
        <Input
          value={values.database}
          onChange={(e) => onChange("database", e.target.value)}
          placeholder={account ? "C:\\eStream\\SQLAccounting\\DB\\ACC-0001.FDB" : "/var/lib/firebird/data/app.fdb"}
          className="font-mono text-xs"
        />
      </Field>
      <FieldRow>
        <Field label="Username">
          <Input value={values.username} onChange={(e) => onChange("username", e.target.value)} placeholder="SYSDBA" className="text-sm" />
        </Field>
        <Field label="Password">
          <SecretInput id={`${type}-pass`} value={values.password} onChange={(v) => onChange("password", v)} />
        </Field>
      </FieldRow>
      <Field label="Character set">
        <Input value={values.charset} onChange={(e) => onChange("charset", e.target.value)} placeholder="UTF8" className="text-sm tabular-nums" />
      </Field>
      {account && (
        <p className="text-[11px] leading-relaxed text-fg-subtle">
          SQL Account stores each company in a Firebird database. The path is where the .FDB file sits on the
          server PC, not on this one, and port 3050 has to be reachable from Ibrahim. Tables are named by
          module — AR_IV for invoices, AR_CUSTOMER for customers, GL_ACC for the chart of accounts.
        </p>
      )}
      <ReadOnlyNote />
    </div>
  );
}

function MongoDBForm({ values, onChange }: { values: FormValues; onChange: (k: string, v: string) => void }) {
  return (
    <div className="space-y-3">
      <Field label="Connection URI" full>
        <SecretInput id="mongo-uri" value={values.uri} onChange={(v) => onChange("uri", v)} placeholder="mongodb://user:pass@host:27017/db?authSource=admin" fontMono />
      </Field>
      <div className="flex items-center gap-2 my-1">
        <div className="h-px flex-1 bg-border" />
        <span className="px-2 text-[11px] text-fg-subtle">or fill individually</span>
        <div className="h-px flex-1 bg-border" />
      </div>
      <FieldRow>
        <Field label="Database">
          <Input value={values.database} onChange={(e) => onChange("database", e.target.value)} placeholder="mydb" className="text-sm tabular-nums" />
        </Field>
        <Field label="Auth Source">
          <Input value={values.authSource} onChange={(e) => onChange("authSource", e.target.value)} placeholder="admin" className="text-sm tabular-nums" />
        </Field>
      </FieldRow>
      <FieldRow>
        <Field label="Username">
          <Input value={values.username} onChange={(e) => onChange("username", e.target.value)} placeholder="mongouser" className="text-sm" />
        </Field>
        <Field label="Password">
          <SecretInput id="mongo-pass" value={values.password} onChange={(v) => onChange("password", v)} />
        </Field>
      </FieldRow>
      <Field label="SSL / TLS">
        <Select value={values.ssl} onValueChange={(v) => onChange("ssl", v ?? "")}>
          <SelectTrigger className="w-full text-sm">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="false">Disabled</SelectItem>
            <SelectItem value="true">Enabled</SelectItem>
          </SelectContent>
        </Select>
      </Field>
    </div>
  );
}

function BearerForm({ values, onChange }: { values: FormValues; onChange: (k: string, v: string) => void }) {
  return (
    <div className="space-y-3">
      <FieldRow>
        <Field label="Token Name / Label">
          <Input value={values.name} onChange={(e) => onChange("name", e.target.value)} placeholder="Production API Token" className="text-sm" />
        </Field>
        <Field label="Header Name">
          <Input value={values.headerName} onChange={(e) => onChange("headerName", e.target.value)} placeholder="Authorization" className="text-sm tabular-nums" />
        </Field>
      </FieldRow>
      <Field label="Token Value" full>
        <SecretInput id="bearer-token" value={values.token} onChange={(v) => onChange("token", v)} placeholder="eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9..." />
      </Field>
      <FieldRow>
        <Field label="Base URL">
          <Input value={values.baseUrl} onChange={(e) => onChange("baseUrl", e.target.value)} placeholder="https://api.example.com/v1" className="text-sm tabular-nums" />
        </Field>
        <Field label="Prefix">
          <Input value={values.prefix} onChange={(e) => onChange("prefix", e.target.value)} placeholder="Bearer" className="text-sm tabular-nums" />
        </Field>
      </FieldRow>
    </div>
  );
}

/**
 * PLAN_12 D0.3 — Google Drive as a dataset source.
 *
 * A service-account key rather than an OAuth sign-in, because a dashboard
 * refreshes at 3am when nobody is there to consent. The trade is that access is
 * granted by SHARING: the account starts able to see nothing at all, so the
 * client_email below is the whole setup instruction, and it is read out of the
 * pasted key rather than typed.
 */
function GoogleDriveForm({ values, onChange }: { values: FormValues; onChange: (k: string, v: string) => void }) {
  const applyKey = (raw: string) => {
    onChange("serviceAccountJson", raw);
    // The browser is holding the key at this instant anyway, so reading the two
    // public fields out of it here costs nothing and saves a round trip.
    try {
      const parsed = JSON.parse(raw) as { client_email?: string; project_id?: string };
      if (parsed.client_email) onChange("clientEmail", parsed.client_email);
      if (parsed.project_id) onChange("projectId", parsed.project_id);
    } catch {
      /* half-pasted JSON is the normal state of this field while typing */
    }
  };

  return (
    <div className="space-y-3">
      <Field label="Service Account Key (JSON)" full>
        <Textarea
          value={values.serviceAccountJson}
          onChange={(e) => applyKey(e.target.value)}
          placeholder={'{\n  "type": "service_account",\n  "client_email": "...@....iam.gserviceaccount.com",\n  "private_key": "-----BEGIN PRIVATE KEY-----\\n..."\n}'}
          rows={6}
          className="font-mono text-xs"
        />
        <p className="mt-1.5 text-[11px] text-fg-subtle">
          Google Cloud Console → IAM &amp; Admin → Service Accounts → Keys → Add key (JSON). Enable
          the Drive API and the Sheets API on the same project. The key is stored in the vault and
          never sent back to the browser.
        </p>
      </Field>
      {values.clientEmail && (
        <div className="rounded-lg border border-border bg-elev-2 p-3.5">
          <p className="text-[13px] text-muted-foreground">
            Share each spreadsheet or folder with this address (Viewer is enough) — until you do,
            the connection works but sees nothing:
          </p>
          <p className="mt-1 break-all tabular-nums text-xs text-foreground">{values.clientEmail}</p>
        </div>
      )}
      <FieldRow>
        <Field label="Project ID">
          <Input value={values.projectId} onChange={(e) => onChange("projectId", e.target.value)} placeholder="ibrahim-analytics" className="text-sm tabular-nums" />
        </Field>
        <Field label="Default Folder ID (optional)">
          <Input value={values.folderId} onChange={(e) => onChange("folderId", e.target.value)} placeholder="1AbC_dEfGh…" className="text-sm tabular-nums" />
        </Field>
      </FieldRow>
    </div>
  );
}

function ObjectStorageForm({
  type,
  values,
  onChange,
}: {
  type: Extract<ConnectorType, "aws_s3" | "cloudflare_r2" | "minio">;
  values: FormValues;
  onChange: (k: string, v: string) => void;
}) {
  const r2 = type === "cloudflare_r2";
  const minio = type === "minio";
  const endpointPlaceholder = r2
    ? "https://<account-id>.r2.cloudflarestorage.com"
    : minio
      ? "https://minio.example.com"
      : "Optional S3-compatible endpoint";

  return (
    <div className="space-y-3">
      {r2 && (
        <Field label="Cloudflare Account ID" full>
          <Input value={values.accountId} onChange={(e) => onChange("accountId", e.target.value)} placeholder="0123456789abcdef0123456789abcdef" className="text-sm tabular-nums" />
        </Field>
      )}
      <FieldRow>
        <Field label="Bucket">
          <Input value={values.bucket} onChange={(e) => onChange("bucket", e.target.value)} placeholder="analytics-lake" className="text-sm tabular-nums" />
        </Field>
        <Field label="Prefix">
          <Input value={values.prefix} onChange={(e) => onChange("prefix", e.target.value)} placeholder="datasets/" className="text-sm tabular-nums" />
        </Field>
      </FieldRow>
      <Field label={minio || r2 ? "Endpoint" : "Endpoint override"} full>
        <Input value={values.endpoint} onChange={(e) => onChange("endpoint", e.target.value)} placeholder={endpointPlaceholder} className="text-sm tabular-nums" />
      </Field>
      <FieldRow>
        <Field label="Access Key ID">
          <SecretInput id={`${type}-access-key`} value={values.accessKeyId} onChange={(v) => onChange("accessKeyId", v)} placeholder="AKIA…" />
        </Field>
        <Field label="Secret Access Key">
          <SecretInput id={`${type}-secret-key`} value={values.secretAccessKey} onChange={(v) => onChange("secretAccessKey", v)} />
        </Field>
      </FieldRow>
      {type === "aws_s3" && (
        <Field label="Session Token (optional)" full>
          <SecretInput id="aws-s3-session-token" value={values.sessionToken} onChange={(v) => onChange("sessionToken", v)} />
        </Field>
      )}
      <FieldRow>
        <Field label="Region">
          <Input value={values.region} onChange={(e) => onChange("region", e.target.value)} placeholder="us-east-1" className="text-sm tabular-nums" />
        </Field>
        <Field label="Path-style URLs">
          <Select value={values.forcePathStyle} onValueChange={(v) => onChange("forcePathStyle", v ?? "")}>
            <SelectTrigger className="w-full text-sm">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="false">Disabled</SelectItem>
              <SelectItem value="true">Enabled</SelectItem>
            </SelectContent>
          </Select>
        </Field>
      </FieldRow>
      {minio && (
        <Field label="Verify TLS Certificate">
          <Select value={values.sslVerify} onValueChange={(v) => onChange("sslVerify", v ?? "")}>
            <SelectTrigger className="w-full text-sm">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="true">Enabled</SelectItem>
              <SelectItem value="false">Disabled (insecure)</SelectItem>
            </SelectContent>
          </Select>
        </Field>
      )}
    </div>
  );
}

function SupabaseForm({ values, onChange }: { values: FormValues; onChange: (k: string, v: string) => void }) {
  // One question up front — "which credential do we query with" — because the two
  // answers are alternatives, not a form to fill twice. The backend reads this
  // same field, so what is on screen is what will be used: with both a stored URL
  // and a stored password, nothing has to guess which one wins.
  const mode = values.connectionMode === "fields" ? "fields" : "url";
  const missing = mode === "url" ? !values.databaseUrl : !values.password;
  return (
    <div className="space-y-3">
      <Field label="Project URL" full>
        <Input value={values.projectUrl} onChange={(e) => onChange("projectUrl", e.target.value)} placeholder="https://abcxyz.supabase.co" className="text-sm tabular-nums" />
        <p className="text-[11px] text-fg-subtle">
          Your project&apos;s URL, or your own origin when self-hosting. Used to derive the database host, and to label the connection.
        </p>
      </Field>

      <div className="space-y-1.5">
        <Label className={lbl}>How to connect</Label>
        <FilterChips
          className="border-b-0 px-0 py-0 sm:px-0"
          value={mode}
          onChange={(v) => onChange("connectionMode", v)}
          options={[
            { value: "url", label: "Connection string" },
            { value: "fields", label: "Host and password" },
          ]}
        />
        <p className="text-[11px] text-fg-subtle">
          Ibrahim queries Supabase over Postgres, so one of these two is required. The API keys below are stored for
          Supabase&apos;s own REST, auth and storage APIs and cannot run a query.
        </p>
      </div>

      {missing && (
        <div className="flex items-start gap-2 rounded-md bg-warn/12 px-2.5 py-2 text-xs text-warn">
          <AlertTriangle className="mt-0.5 size-3.5 shrink-0" />
          <span>
            {mode === "url"
              ? "Paste the connection string to enable Test."
              : "Enter the database password to enable Test."}
          </span>
        </div>
      )}

      {mode === "url" ? (
        <Field label="Connection string" full>
          <SecretInput id="supabase-database-url" value={values.databaseUrl} onChange={(v) => onChange("databaseUrl", v)} placeholder="postgresql://postgres.abcxyz:password@aws-1-region.pooler.supabase.com:5432/postgres" />
          <p className="text-[11px] text-fg-subtle">
            Supabase → Project Settings → Database → Connection string (URI). Replace <span className="font-mono">[YOUR-PASSWORD]</span>.
            Prefer the <span className="font-mono">Session pooler</span> (port 5432): it is IPv4, and the direct host is IPv6-only on new
            projects. Carries its own host, port, database and user — the fields below are not used in this mode.
          </p>
        </Field>
      ) : (
        <>
          <FieldRow>
            <Field label="Host">
              <Input value={values.host} onChange={(e) => onChange("host", e.target.value)} placeholder="db.abcxyz.supabase.co" className="text-sm tabular-nums" />
            </Field>
            <Field label="Port">
              <Input value={values.port} onChange={(e) => onChange("port", e.target.value)} placeholder="5432" type="number" className="text-sm tabular-nums" />
            </Field>
          </FieldRow>
          <FieldRow>
            <Field label="Database">
              <Input value={values.database} onChange={(e) => onChange("database", e.target.value)} placeholder="postgres" className="text-sm tabular-nums" />
            </Field>
            <Field label="Username">
              <Input value={values.username} onChange={(e) => onChange("username", e.target.value)} placeholder="postgres — or blank to derive" className="text-sm tabular-nums" />
            </Field>
          </FieldRow>
          <FieldRow>
            <Field label="Password">
              <SecretInput id="supabase-password" value={values.password} onChange={(v) => onChange("password", v)} />
            </Field>
            <Field label="SSL Mode">
              <Select value={values.sslMode} onValueChange={(v) => onChange("sslMode", v ?? "")}>
                <SelectTrigger className="w-full text-sm">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="disable">Disable</SelectItem>
                  <SelectItem value="allow">Allow</SelectItem>
                  <SelectItem value="prefer">Prefer</SelectItem>
                  <SelectItem value="require">Require</SelectItem>
                  <SelectItem value="verify-full">Verify Full</SelectItem>
                </SelectContent>
              </Select>
            </Field>
          </FieldRow>
          <p className="text-[11px] text-fg-subtle">
            Leave the host blank to use <span className="font-mono">db.&lt;ref&gt;.supabase.co</span>, and the username blank to derive it —
            a pooler host needs <span className="font-mono">postgres.&lt;ref&gt;</span>, because that is where the pooler reads its tenant
            from.
            <br />
            Self-hosting? Point the host at your own server on port <span className="font-mono">5432</span> (not 8000, which is Kong) and
            set SSL Mode to <span className="font-mono">disable</span> — the Supabase Docker stack does not terminate TLS on Postgres. Going
            through a self-hosted pooler instead means username{" "}
            <span className="font-mono">postgres.&lt;POOLER_TENANT_ID&gt;</span> from your stack&apos;s{" "}
            <span className="font-mono">.env</span>.
          </p>
        </>
      )}

      <AdvancedSection title="Supabase API keys" description="Optional. Stored for Supabase's REST, auth and storage APIs — never used to query.">
        <FieldRow>
          <Field label="Anon Key">
            <SecretInput id="supabase-anon-key" value={values.anonKey} onChange={(v) => onChange("anonKey", v)} placeholder="eyJhbGciOiJIUzI1NiIs…" />
          </Field>
          <Field label="Service Role Key">
            <SecretInput id="supabase-service-role-key" value={values.serviceRoleKey} onChange={(v) => onChange("serviceRoleKey", v)} placeholder="eyJhbGciOiJIUzI1NiIs…" />
          </Field>
        </FieldRow>
        <p className="text-[11px] text-fg-subtle">
          The service_role key is also what the <span className="font-mono">Supabase project</span> observe template uses to scrape
          project metrics — that is a monitored service, configured in Observe, not here.
        </p>
      </AdvancedSection>
    </div>
  );
}

function TelegramForm({ values, onChange }: { values: FormValues; onChange: (k: string, v: string) => void }) {
  return (
    <div className="space-y-3">
      <Field label="Bot Token" full>
        <SecretInput id="tg-token" value={values.botToken} onChange={(v) => onChange("botToken", v)} placeholder="1234567890:ABCdefGHIjklMNOpqrsTUVwxyz" />
      </Field>
      <FieldRow>
        <Field label="Chat ID">
          <Input value={values.chatId} onChange={(e) => onChange("chatId", e.target.value)} placeholder="-100123456789" className="text-sm tabular-nums" />
        </Field>
        <Field label="Parse Mode">
          <Select value={values.parseMode} onValueChange={(v) => onChange("parseMode", v ?? "")}>
            <SelectTrigger className="w-full text-sm">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="HTML">HTML</SelectItem>
              <SelectItem value="MarkdownV2">MarkdownV2</SelectItem>
              <SelectItem value="none">Plain text</SelectItem>
            </SelectContent>
          </Select>
        </Field>
      </FieldRow>
      <Field label="Webhook URL (optional)" full>
        <Input value={values.webhookUrl} onChange={(e) => onChange("webhookUrl", e.target.value)} placeholder="https://yourserver.com/webhook" className="text-sm tabular-nums" />
      </Field>
      {/* PLAN_10 Phase 8 — the value passed to setWebhook's `secret_token`; Telegram
          echoes it on every delivery, which is what authenticates the caller */}
      <Field label="Webhook Secret Token (support inbound — authenticates deliveries)" full>
        <SecretInput id="tg-hook-secret" value={values.webhookSecretToken} onChange={(v) => onChange("webhookSecretToken", v)} placeholder="a long random string you also pass to setWebhook" />
      </Field>
    </div>
  );
}

function SmtpForm({ values, onChange }: { values: FormValues; onChange: (k: string, v: string) => void }) {
  return (
    <div className="space-y-3">
      <FieldRow>
        <Field label="SMTP Host">
          <Input value={values.host} onChange={(e) => onChange("host", e.target.value)} placeholder="smtp.gmail.com" className="text-sm tabular-nums" />
        </Field>
        <Field label="Port">
          <Input value={values.port} onChange={(e) => onChange("port", e.target.value)} placeholder="587" type="number" className="text-sm tabular-nums" />
        </Field>
      </FieldRow>
      <FieldRow>
        <Field label="Username">
          <Input value={values.username} onChange={(e) => onChange("username", e.target.value)} placeholder="apikey / you@example.com" className="text-sm" />
        </Field>
        <Field label="Password">
          <SecretInput id="smtp-pass" value={values.password} onChange={(v) => onChange("password", v)} />
        </Field>
      </FieldRow>
      <FieldRow>
        <Field label="From Email">
          <Input value={values.fromEmail} onChange={(e) => onChange("fromEmail", e.target.value)} placeholder="alerts@example.com" className="text-sm tabular-nums" />
        </Field>
        <Field label="From Name">
          <Input value={values.fromName} onChange={(e) => onChange("fromName", e.target.value)} placeholder="Ibrahim Alerts" className="text-sm" />
        </Field>
      </FieldRow>
      <Field label="Default Recipients (comma-separated)" full>
        <Input value={values.toEmail} onChange={(e) => onChange("toEmail", e.target.value)} placeholder="oncall@example.com, ops@example.com" className="text-sm tabular-nums" />
      </Field>
      <FieldRow>
        <Field label="Implicit TLS (port 465)">
          <Select value={values.secure} onValueChange={(v) => onChange("secure", v ?? "")}>
            <SelectTrigger className="w-full text-sm">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="false">Disabled (STARTTLS)</SelectItem>
              <SelectItem value="true">Enabled</SelectItem>
            </SelectContent>
          </Select>
        </Field>
        <Field label="Verify TLS Certificate">
          <Select value={values.rejectUnauthorized} onValueChange={(v) => onChange("rejectUnauthorized", v ?? "")}>
            <SelectTrigger className="w-full text-sm">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="true">Enabled</SelectItem>
              <SelectItem value="false">Disabled (insecure)</SelectItem>
            </SelectContent>
          </Select>
        </Field>
      </FieldRow>
    </div>
  );
}

function ResendForm({ values, onChange }: { values: FormValues; onChange: (k: string, v: string) => void }) {
  return (
    <div className="space-y-3">
      <Field label="API Key" full>
        <SecretInput id="resend-key" value={values.apiKey} onChange={(v) => onChange("apiKey", v)} placeholder="re_xxxxxxxxxxxxxxxxxxxx" />
      </Field>
      <FieldRow>
        <Field label="From Email (verified domain)">
          <Input value={values.fromEmail} onChange={(e) => onChange("fromEmail", e.target.value)} placeholder="alerts@yourdomain.com" className="text-sm tabular-nums" />
        </Field>
        <Field label="From Name">
          <Input value={values.fromName} onChange={(e) => onChange("fromName", e.target.value)} placeholder="Ibrahim Alerts" className="text-sm" />
        </Field>
      </FieldRow>
      <Field label="Default Recipients (comma-separated)" full>
        <Input value={values.toEmail} onChange={(e) => onChange("toEmail", e.target.value)} placeholder="oncall@example.com, ops@example.com" className="text-sm tabular-nums" />
      </Field>
      <Field label="Reply-To (optional)" full>
        <Input value={values.replyTo} onChange={(e) => onChange("replyTo", e.target.value)} placeholder="support@yourdomain.com" className="text-sm tabular-nums" />
      </Field>
    </div>
  );
}

function SlackForm({ values, onChange }: { values: FormValues; onChange: (k: string, v: string) => void }) {
  return (
    <div className="space-y-3">
      <Field label="Bot Token (preferred — enables threaded replies)" full>
        <SecretInput id="slack-bot" value={values.botToken} onChange={(v) => onChange("botToken", v)} placeholder="xoxb-…" />
      </Field>
      <Field label="Default Channel (with a bot token)" full>
        <Input value={values.channel} onChange={(e) => onChange("channel", e.target.value)} placeholder="C0123456789 or #support" className="text-sm tabular-nums" />
      </Field>
      <Field label="Incoming Webhook URL (alternative to bot token)" full>
        <SecretInput id="slack-hook" value={values.webhookUrl} onChange={(v) => onChange("webhookUrl", v)} placeholder="https://hooks.slack.com/services/…" />
      </Field>
      {/* PLAN_10 Phase 8 — Slack signs every event with this; without it the
          support inbound door cannot tell a real delivery from a forged one */}
      <Field label="Signing Secret (support inbound — verifies Slack's signature)" full>
        <SecretInput id="slack-signing" value={values.signingSecret} onChange={(v) => onChange("signingSecret", v)} placeholder="from Slack app → Basic Information" />
      </Field>
    </div>
  );
}

function WhatsAppForm({ values, onChange }: { values: FormValues; onChange: (k: string, v: string) => void }) {
  return (
    <div className="space-y-3">
      <Field label="Access Token (Meta Cloud API)" full>
        <SecretInput id="wa-token" value={values.accessToken} onChange={(v) => onChange("accessToken", v)} placeholder="EAAG…" />
      </Field>
      <FieldRow>
        <Field label="Phone Number ID">
          <SecretInput id="wa-phone-id" value={values.phoneNumberId} onChange={(v) => onChange("phoneNumberId", v)} placeholder="123456789012345" />
        </Field>
        <Field label="Default Recipient (E.164, no +)">
          <Input value={values.toPhone} onChange={(e) => onChange("toPhone", e.target.value)} placeholder="60123456789" className="text-sm tabular-nums" />
        </Field>
      </FieldRow>
      {/* PLAN_10 Phase 8 — the Meta app secret behind X-Hub-Signature-256 */}
      <Field label="App Secret (support inbound — verifies Meta's signature)" full>
        <SecretInput id="wa-app-secret" value={values.appSecret} onChange={(v) => onChange("appSecret", v)} placeholder="from Meta app → Settings → Basic" />
      </Field>
    </div>
  );
}

function TeamsForm({ values, onChange }: { values: FormValues; onChange: (k: string, v: string) => void }) {
  return (
    <div className="space-y-3">
      <Field label="Incoming Webhook URL" full>
        <SecretInput id="teams-hook" value={values.webhookUrl} onChange={(v) => onChange("webhookUrl", v)} placeholder="https://outlook.office.com/webhook/…" />
      </Field>
      {/* PLAN_10 Phase 8 — the HMAC key Teams issues for an outgoing webhook */}
      <Field label="Security Token (support inbound — verifies the HMAC header)" full>
        <SecretInput id="teams-security" value={values.securityToken} onChange={(v) => onChange("securityToken", v)} placeholder="base64 token from the Teams outgoing webhook" />
      </Field>
    </div>
  );
}

function FineractForm({ values, onChange }: { values: FormValues; onChange: (k: string, v: string) => void }) {
  const basic = (values.authMode || "basic") === "basic";
  return (
    <div className="space-y-3">
      <Field label="Base URL" full>
        <Input value={values.baseUrl} onChange={(e) => onChange("baseUrl", e.target.value)} placeholder="https://fineract.internal:8443" className="text-sm tabular-nums" />
      </Field>
      <FieldRow>
        <Field label="Tenant ID">
          <Input value={values.tenantId} onChange={(e) => onChange("tenantId", e.target.value)} placeholder="default" className="text-sm tabular-nums" />
        </Field>
        <Field label="API Base Path">
          <Input value={values.apiBasePath} onChange={(e) => onChange("apiBasePath", e.target.value)} placeholder="/fineract-provider/api/v1" className="text-sm tabular-nums" />
        </Field>
      </FieldRow>
      <Field label="Auth Mode">
        <Select value={values.authMode || "basic"} onValueChange={(v) => onChange("authMode", v ?? "basic")}>
          <SelectTrigger className="w-full text-sm">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="basic">Basic (username / password)</SelectItem>
            <SelectItem value="bearer">Bearer token</SelectItem>
            <SelectItem value="oauth2">OAuth 2.0 access token</SelectItem>
          </SelectContent>
        </Select>
      </Field>
      {basic ? (
        <FieldRow>
          <Field label="Username">
            <Input value={values.username} onChange={(e) => onChange("username", e.target.value)} placeholder="mifos" className="text-sm" />
          </Field>
          <Field label="Password">
            <SecretInput id="fineract-pass" value={values.password} onChange={(v) => onChange("password", v)} />
          </Field>
        </FieldRow>
      ) : (
        <Field label="Access Token" full>
          <SecretInput id="fineract-token" value={values.accessToken} onChange={(v) => onChange("accessToken", v)} />
        </Field>
      )}
      <p className="text-[11px] text-fg-subtle">
        Used by the Apache Fineract app to deliver queued <code className="font-mono">stream_events</code>. Private or loopback
        hosts need an egress allowlist entry. Delivery errors show up on each event&apos;s <code className="font-mono">error</code> column.
      </p>
    </div>
  );
}

function JiraForm({ values, onChange }: { values: FormValues; onChange: (k: string, v: string) => void }) {
  const cloud = (values.deployment || "cloud") === "cloud";
  return (
    <div className="space-y-3">
      {/* Asked, never inferred: a Data Center site can live on any hostname, and the
          answer decides auth, REST version and the body format. */}
      <Field label="Deployment">
        <Select value={values.deployment || "cloud"} onValueChange={(v) => onChange("deployment", v ?? "cloud")}>
          <SelectTrigger className="w-full text-sm">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="cloud">Jira Cloud (atlassian.net)</SelectItem>
            <SelectItem value="datacenter">Jira Data Center / Server</SelectItem>
          </SelectContent>
        </Select>
      </Field>
      <Field label="Site URL" full>
        <Input
          value={values.siteUrl}
          onChange={(e) => onChange("siteUrl", e.target.value)}
          placeholder={cloud ? "https://your-team.atlassian.net" : "https://jira.internal.example.com"}
          className="text-sm"
        />
      </Field>
      {cloud ? (
        <FieldRow>
          <Field label="Account email">
            <Input value={values.email} onChange={(e) => onChange("email", e.target.value)} placeholder="ibrahim-bot@your-team.com" className="text-sm" />
          </Field>
          <Field label="API token">
            <SecretInput id="jira-token" value={values.apiToken} onChange={(v) => onChange("apiToken", v)} placeholder="from id.atlassian.com → Security" />
          </Field>
        </FieldRow>
      ) : (
        <Field label="Personal access token" full>
          <SecretInput id="jira-pat" value={values.personalAccessToken} onChange={(v) => onChange("personalAccessToken", v)} placeholder="Profile → Personal Access Tokens" />
        </Field>
      )}
      <p className="text-[11px] text-fg-subtle">
        Use a dedicated service account: issues are created as that account, and the case only sees projects it can see.
        {cloud ? null : " A site on a private network also needs an entry in Server Egress."}
      </p>
      <AdvancedSection
        title="Defaults"
        description="Preselected in the Create issue dialog. The dialog can always pick another project or type."
      >
        <div className="space-y-3">
          <FieldRow>
            <Field label="Default project key">
              <Input
                value={values.defaultProjectKey}
                onChange={(e) => onChange("defaultProjectKey", e.target.value.toUpperCase())}
                placeholder="OPS"
                className="text-sm tabular-nums"
              />
            </Field>
            <Field label="Default issue type id">
              <Input
                value={values.defaultIssueTypeId}
                onChange={(e) => onChange("defaultIssueTypeId", e.target.value)}
                placeholder="10001"
                className="text-sm tabular-nums"
              />
            </Field>
          </FieldRow>
          <p className="text-[11px] text-fg-subtle">
            Jira priority id per case priority. Blank leaves the issue at Jira&apos;s default priority.
          </p>
          <FieldRow>
            {(["P1", "P2", "P3", "P4"] as const).map((p) => (
              <Field key={p} label={p}>
                <Input
                  value={values[`priority${p}`]}
                  onChange={(e) => onChange(`priority${p}`, e.target.value)}
                  placeholder={{ P1: "1", P2: "2", P3: "3", P4: "4" }[p]}
                  className="text-sm tabular-nums"
                />
              </Field>
            ))}
          </FieldRow>
        </div>
      </AdvancedSection>
    </div>
  );
}

function NotionForm({ values, onChange }: { values: FormValues; onChange: (k: string, v: string) => void }) {
  return (
    <div className="space-y-3">
      <Field label="Integration token" full>
        <SecretInput
          id="notion-token"
          value={values.integrationToken}
          onChange={(v) => onChange("integrationToken", v)}
          placeholder="ntn_… from notion.so/profile/integrations"
        />
      </Field>
      {/* The integration reaches nothing until a database is shared with it — the
          step people miss, so it is written out rather than left to an empty picker. */}
      <ol className="list-decimal space-y-1 pl-4 text-[11px] text-fg-subtle">
        <li>
          Create an internal integration at notion.so/profile/integrations with Read content, Update content, Insert content,
          Read comments and Insert comments.
        </li>
        <li>Paste its token here and save.</li>
        <li>In Notion, open the tracker database → ••• → Connections → add the integration.</li>
      </ol>
      <p className="text-[11px] text-fg-subtle">
        Rows are created as the integration, and it only sees what was shared with it. Which column is the status, the
        priority or the case link is set in the Create dialog on a case, where the database&apos;s own columns are listed.
      </p>
      {/* NOTION.md §8 — a postmortem page is shared wider than the case, so what it may
          carry is opted INTO here, by whoever administers the connector. */}
      <AdvancedSection
        title="Postmortems"
        description="Where a case is published as a postmortem page, and what the page may include."
      >
        <div className="space-y-3">
          <FieldRow>
            <Field label="Publish under">
              <Select value={values.postmortemParentKind || "page"} onValueChange={(v) => onChange("postmortemParentKind", v ?? "page")}>
                <SelectTrigger className="w-full text-sm">
                  <SelectValue>{(v: string) => (v === "data_source" ? "A database (one row per postmortem)" : "A page (as sub-pages)")}</SelectValue>
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="page">A page (as sub-pages)</SelectItem>
                  <SelectItem value="data_source">A database (one row per postmortem)</SelectItem>
                </SelectContent>
              </Select>
            </Field>
            <Field label="Link to that page or database">
              <Input
                value={values.postmortemParent}
                onChange={(e) => onChange("postmortemParent", e.target.value.trim())}
                placeholder="https://www.notion.so/…"
                className="text-sm"
              />
            </Field>
          </FieldRow>
          <p className="text-[11px] text-fg-subtle">
            Share it with the integration first (••• → Connections). A page never includes the customer conversation, request
            details or screenshots, and its root cause is always left for the team to write.
          </p>
          <label className="flex items-center gap-2 text-xs text-muted-foreground">
            <input
              type="checkbox"
              checked={values.postmortemIncludeNotes === "true"}
              onChange={(e) => onChange("postmortemIncludeNotes", e.target.checked ? "true" : "false")}
            />
            Include internal notes in the timeline
          </label>
          <label className="flex items-center gap-2 text-xs text-muted-foreground">
            <input
              type="checkbox"
              checked={values.postmortemIncludeCustomer === "true"}
              onChange={(e) => onChange("postmortemIncludeCustomer", e.target.checked ? "true" : "false")}
            />
            Name the customer (name only — never an email or contact)
          </label>
        </div>
      </AdvancedSection>
      <AdvancedSection
        title="Defaults"
        description="The database preselected in the Create dialog, and which priority option each case priority becomes."
      >
        <div className="space-y-3">
          <Field label="Default database (data source id)" full>
            <Input
              value={values.defaultDataSourceId}
              onChange={(e) => onChange("defaultDataSourceId", e.target.value.trim())}
              placeholder="set from the Create dialog → Preselect this next time"
              className="text-sm tabular-nums"
            />
          </Field>
          <p className="text-[11px] text-fg-subtle">
            Priority option name per case priority. Blank, or a name the database does not have, leaves the row&apos;s priority
            empty — Ibrahim never adds an option to your database.
          </p>
          <FieldRow>
            {(["P1", "P2", "P3", "P4"] as const).map((p) => (
              <Field key={p} label={p}>
                <Input
                  value={values[`priority${p}`]}
                  onChange={(e) => onChange(`priority${p}`, e.target.value)}
                  placeholder={{ P1: "Urgent", P2: "High", P3: "Medium", P4: "Low" }[p]}
                  className="text-sm"
                />
              </Field>
            ))}
          </FieldRow>
        </div>
      </AdvancedSection>
    </div>
  );
}

function ClickUpForm({ values, onChange }: { values: FormValues; onChange: (k: string, v: string) => void }) {
  return (
    <div className="space-y-3">
      <Field label="API token" full>
        <SecretInput id="clickup-token" value={values.apiToken} onChange={(v) => onChange("apiToken", v)} placeholder="pk_… from ClickUp → Settings → Apps" />
      </Field>
      <Field label="Workspace id" full>
        <Input
          value={values.teamId}
          onChange={(e) => onChange("teamId", e.target.value.trim())}
          placeholder="blank when the token is in one workspace — Test names them when there are several"
          className="text-sm tabular-nums"
        />
      </Field>
      {/* A personal token acts as that person: use a dedicated MEMBER. A guest cannot
          see custom fields, and the case-link field is what a create depends on. */}
      <p className="text-[11px] text-fg-subtle">
        Use the token of a dedicated member account (an “Ibrahim bot” user): tasks are created as that account. A guest is not
        enough — guests cannot see custom fields, and each list needs a URL custom field named “Ibrahim case” to hold the link
        back to the case. The Create dialog checks for it.
      </p>
      <AdvancedSection
        title="Defaults"
        description="The list preselected in the Create dialog, and which ClickUp priority each case priority becomes."
      >
        <div className="space-y-3">
          <Field label="Default list id" full>
            <Input
              value={values.defaultListId}
              onChange={(e) => onChange("defaultListId", e.target.value.trim())}
              placeholder="set from the Create dialog → Preselect this next time"
              className="text-sm tabular-nums"
            />
          </Field>
          <p className="text-[11px] text-fg-subtle">
            ClickUp priority per case priority: 1 Urgent · 2 High · 3 Normal · 4 Low. Blank uses P1→1 … P4→4.
          </p>
          <FieldRow>
            {(["P1", "P2", "P3", "P4"] as const).map((p) => (
              <Field key={p} label={p}>
                <Input
                  value={values[`priority${p}`]}
                  onChange={(e) => onChange(`priority${p}`, e.target.value)}
                  placeholder={{ P1: "1", P2: "2", P3: "3", P4: "4" }[p]}
                  className="text-sm tabular-nums"
                />
              </Field>
            ))}
          </FieldRow>
        </div>
      </AdvancedSection>
    </div>
  );
}

function ConnectorForm({ type, values, onChange }: { type: ConnectorType; values: FormValues; onChange: (k: string, v: string) => void }) {
  switch (type) {
    case "elasticsearch": return <ElasticsearchForm values={values} onChange={onChange} />;
    case "postgresql": return <PostgreSQLForm values={values} onChange={onChange} />;
    case "mysql":
    case "mariadb": return <MySQLForm values={values} onChange={onChange} />;
    case "cockroachdb":
    case "timescaledb": return <PostgreSQLForm values={values} onChange={onChange} />;
    case "mssql": return <MssqlForm values={values} onChange={onChange} />;
    case "oracle": return <OracleForm values={values} onChange={onChange} />;
    case "firebird": return <FirebirdForm type="firebird" values={values} onChange={onChange} />;
    case "sql_account": return <FirebirdForm type="sql_account" values={values} onChange={onChange} />;
    case "mongodb": return <MongoDBForm values={values} onChange={onChange} />;
    case "bearer": return <BearerForm values={values} onChange={onChange} />;
    case "google_drive": return <GoogleDriveForm values={values} onChange={onChange} />;
    case "aws_s3": return <ObjectStorageForm type="aws_s3" values={values} onChange={onChange} />;
    case "cloudflare_r2": return <ObjectStorageForm type="cloudflare_r2" values={values} onChange={onChange} />;
    case "minio": return <ObjectStorageForm type="minio" values={values} onChange={onChange} />;
    case "supabase": return <SupabaseForm values={values} onChange={onChange} />;
    case "telegram": return <TelegramForm values={values} onChange={onChange} />;
    case "email_smtp": return <SmtpForm values={values} onChange={onChange} />;
    case "resend": return <ResendForm values={values} onChange={onChange} />;
    case "slack": return <SlackForm values={values} onChange={onChange} />;
    case "whatsapp": return <WhatsAppForm values={values} onChange={onChange} />;
    case "teams": return <TeamsForm values={values} onChange={onChange} />;
    case "apache_fineract": return <FineractForm values={values} onChange={onChange} />;
    case "jira": return <JiraForm values={values} onChange={onChange} />;
    case "notion": return <NotionForm values={values} onChange={onChange} />;
    case "clickup": return <ClickUpForm values={values} onChange={onChange} />;
  }
}

// ─── Source Editor ────────────────────────────────────────────────────────────

function SourceEditor({
  source,
  type,
  saving,
  deleting,
  onSave,
  onDelete,
  onCancel,
}: {
  source: Source | null; // null = creating a new source
  type: ConnectorType;
  saving: boolean;
  deleting?: boolean;
  onSave: (name: string, values: FormValues) => void;
  onDelete?: () => void;
  onCancel?: () => void;
}) {
  const meta = META[type];
  const [name, setName] = useState(source?.name ?? "");
  const [values, setValues] = useState<FormValues>(() =>
    source ? toFormValues(source) : { ...DEFAULT_FORMS[type] }
  );
  const [test, setTest] = useState<TestStatus>("idle");
  const [testMsg, setTestMsg] = useState<string | null>(null);
  const [sendTo, setSendTo] = useState("");
  const [sending, setSending] = useState(false);

  const isNotification = meta.category === "notification";
  const category = meta.category;
  const copy = CATEGORY_COPY[category];
  // The backend has no probe driver for Fineract yet, so a test would always fail.
  const canTest = type !== "apache_fineract";

  // Delivers for real through the saved credentials (notification channels only).
  const handleSendTest = async () => {
    if (!source) return;
    setSending(true);
    setTestMsg(null);
    try {
      const res = await api.dataSources.sendTestMessage(source.id, {
        to: sendTo.trim() || undefined,
      });
      setTest(res.ok ? "success" : "error");
      setTestMsg(res.message ?? null);
      if (res.ok) toast.success("Test message sent.");
      else toast.error(res.message ?? "Delivery failed.");
    } catch (err) {
      setTest("error");
      const msg = isApiError(err) ? err.message : "Could not send test message.";
      setTestMsg(msg);
      toast.error(msg);
    } finally {
      setSending(false);
    }
  };

  const updateField = (key: string, value: string) =>
    setValues((prev) => ({ ...prev, [key]: value }));

  // A connector made by an OAuth sign-in (docs/CONNECT_APPS.md §4) holds its
  // token in the vault only — the form never has it — so Test reads the saved
  // source instead of the form, which also refreshes the token on the server.
  const viaOAuth = !!source && source.config?.connectedVia === "oauth";

  const handleTest = async () => {
    if (viaOAuth && source) {
      setTest("testing");
      setTestMsg(null);
      try {
        const res = await api.dataSources.test(source.id);
        setTest(res.ok ? "success" : "error");
        setTestMsg(res.message ?? null);
      } catch (err) {
        setTest("error");
        setTestMsg(err instanceof Error ? err.message : "Test failed");
      }
      return;
    }
    if (!primaryFilled(type, values)) {
      setTest("error");
      setTestMsg(missingHint(type, values));
      return;
    }
    setTest("testing");
    setTestMsg(null);
    try {
      const res = await api.dataSources.testConfig(toTestConfig(type, values));
      setTest(res.ok ? "success" : "error");
      setTestMsg(res.message ?? null);
    } catch (err) {
      setTest("error");
      setTestMsg(isApiError(err) ? err.message : "Connection test failed.");
    }
  };

  const canSave = name.trim().length > 0 && !saving;

  const handleSave = () => {
    if (canSave) onSave(name, values);
  };

  const handleReveal = async (key: string, secretId: string) => {
    try {
      const revealed = await api.secrets.reveal(secretId);
      updateField(key, revealed.value);
      toast.success(`Revealed ${key}.`);
    } catch (err) {
      toast.error(isApiError(err) ? err.message : "Reveal failed (admin only).");
    }
  };

  // Stored secrets that can be revealed (existing source, admin only).
  const revealable = source
    ? Object.entries(source.secrets ?? {}).filter(([, v]) => v.set && v.secretId)
    : [];

  return (
    <div className="@container w-full p-3 sm:p-4">
      <Frame
        crumbs={["workspace", "settings", copy.crumb, source ? source.name : "new"]}
        right={sourceStatusPill(source)}
        bodyClassName="space-y-4"
      >
        {/* Editor header */}
        <div className="flex items-center gap-3">
          <div className="flex size-10 shrink-0 items-center justify-center rounded-lg border border-border bg-elev-2 text-muted-foreground">
            {meta.icon}
          </div>
          <div className="min-w-0">
            <h2 className="truncate text-base font-semibold text-foreground">
              {source ? source.name : `New ${meta.name} ${copy.noun}`}
            </h2>
            <p className="truncate text-[13px] text-muted-foreground">
              {source ? `${meta.name} · ${meta.tagline}` : meta.tagline}
            </p>
          </div>
        </div>

        {/* docs/CONNECT_APPS.md §4 — Slack: "Add to Slack" picks the channel; the form stays below */}
        {!source && type === "slack" && (
          <div className="space-y-1.5">
            <OAuthConnect provider="slack" />
            <p className="text-[11px] text-fg-subtle">Or paste a bot token or incoming webhook URL below.</p>
          </div>
        )}
        {!source && type === "notion" && (
          <div className="space-y-1.5">
            <OAuthConnect provider="notion" />
            <p className="text-[11px] text-fg-subtle">Or paste an internal integration token below.</p>
          </div>
        )}
        {!source && type === "clickup" && (
          <div className="space-y-1.5">
            <OAuthConnect provider="clickup" />
            <p className="text-[11px] text-fg-subtle">Or paste a personal API token below.</p>
          </div>
        )}
        {!source && type === "jira" && (
          <div className="space-y-1.5">
            <OAuthConnect provider="jira" />
            <p className="text-[11px] text-fg-subtle">
              Or use the form below: an API token for Jira Cloud, a personal access token for Jira Data Center.
            </p>
          </div>
        )}

        <div className="border-t border-border" />

        {/* Connection name */}
        <div className="space-y-1.5">
          <Label className={lbl}>Connection name</Label>
          <Input
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder={`e.g. ${
              type === "elasticsearch"
                ? "es-prod-cluster"
                : type === "postgresql"
                  ? "pg-analytics"
                  : type === "email_smtp"
                    ? "smtp-alerts"
                    : `${type}-main`
            }`}
            className="text-sm"
          />
        </div>

        {/* Form body */}
        <ConnectorForm type={type} values={values} onChange={updateField} />

        {/* Stored secrets (reveal) */}
        {revealable.length > 0 && (
          <div className="space-y-1.5">
            <Label className={lbl}>Stored secrets</Label>
            <div className="flex flex-wrap gap-2">
              {revealable.map(([key, v]) => (
                <Button
                  key={key}
                  variant="outline"
                  size="sm"
                  className="gap-1.5 text-xs"
                  onClick={() => handleReveal(key, v.secretId!)}
                >
                  <Eye className="size-3" />
                  Reveal {key}
                </Button>
              ))}
            </div>
          </div>
        )}

        {/* TRACKER_SYNC §6.2 — status mapping, sync toggles and the webhook, once the tracker is saved */}
        {meta.category === "tracker" && source && <TrackerSyncPanel key={source.id} connectorId={source.id} />}

        {/* Send a real test message — notification channels, saved sources only */}
        {isNotification && source && (
          <Panel title="Send test message" meta="real delivery" icon={<Send />}>
            <p className="text-[13px] text-muted-foreground">Delivers a real message through the stored credentials.</p>
            <div className="mt-3 flex flex-wrap items-center gap-2">
              {(type === "email_smtp" || type === "resend") && (
                <Input
                  value={sendTo}
                  onChange={(e) => setSendTo(e.target.value)}
                  placeholder="override recipients (comma-separated, optional)"
                  className="min-w-[220px] flex-1 text-sm"
                />
              )}
              <Button variant="outline" size="sm" onClick={handleSendTest} disabled={sending} className="gap-1.5">
                {sending ? <Loader2 className="size-3.5 animate-spin" /> : <Send className="size-3.5" />}
                Send test
              </Button>
            </div>
          </Panel>
        )}

        {/* Actions */}
        <div className="flex flex-wrap items-center gap-2 border-t border-border pt-4">
          {canTest && (
            <Button variant="outline" size="sm" onClick={handleTest} disabled={test === "testing"} className="gap-1.5">
              {test === "testing" ? (
                <Loader2 className="size-3.5 animate-spin" />
              ) : test === "success" ? (
                <CheckCircle2 className="size-3.5 text-ok" />
              ) : test === "error" ? (
                <XCircle className="size-3.5 text-error" />
              ) : (
                <Zap className="size-3.5" />
              )}
              {test === "testing"
                ? "Testing…"
                : test === "success"
                  ? "Connection OK"
                  : test === "error"
                    ? "Test failed"
                    : "Test connection"}
            </Button>
          )}

          <Button size="sm" onClick={handleSave} disabled={!canSave} className="gap-1.5">
            {saving ? <Loader2 className="size-3.5 animate-spin" /> : <Save className="size-3.5" />}
            {source ? "Save changes" : category === "data" ? "Create data source" : `Create ${copy.noun}`}
          </Button>

          {onCancel && (
            <Button variant="ghost" size="sm" onClick={onCancel} className="text-muted-foreground hover:text-foreground">
              Cancel
            </Button>
          )}

          {onDelete && (
            <Button
              variant="ghost"
              size="icon"
              onClick={onDelete}
              disabled={deleting}
              className="ml-auto size-8 text-fg-subtle hover:text-error"
              title="Delete data source"
            >
              {deleting ? <Loader2 className="size-3.5 animate-spin" /> : <Trash2 className="size-3.5" />}
            </Button>
          )}
        </div>

        {/* Test status feedback */}
        {test === "success" && (
          <p className="flex items-start gap-2 rounded-md bg-ok/12 px-2.5 py-2 text-xs text-ok">
            <CheckCircle2 className="mt-px size-3.5 shrink-0" />
            <span>{testMsg ?? "Connection established successfully. Your credentials are valid."}</span>
          </p>
        )}
        {test === "error" && (
          <p className="flex items-start gap-2 rounded-md bg-error/12 px-2.5 py-2 text-xs text-error">
            <XCircle className="mt-px size-3.5 shrink-0" />
            <span>{testMsg ?? "Could not connect. Verify your credentials and network access."}</span>
          </p>
        )}
      </Frame>
    </div>
  );
}

// ─── Integrations: one rail for every connector kind ─────────────────────────

/**
 * Every integration the workspace can hold, grouped by what it does. Form
 * connectors (data · notification · tracker) are `dataSources` rows; cloud
 * accounts and git connections are their own objects with their own panes.
 */
type IntegrationGroup = ConnectorCategory | "cloud" | "git";

const GROUPS: { id: IntegrationGroup; label: string; blurb: string }[] = [
  { id: "data", label: "Data sources", blurb: "Databases, search clusters, object storage and APIs the platform reads from." },
  { id: "notification", label: "Notifications", blurb: "Where alerts, digests and support replies are delivered — email, chat and on-call." },
  { id: "tracker", label: "Issue trackers", blurb: "Jira sites, Notion and ClickUp workspaces a case or incident can open and link records in." },
  { id: "cloud", label: "Cloud", blurb: "Provider accounts for resource inventory, cost and Cloudflare." },
  { id: "git", label: "Git", blurb: "Accounts whose repositories can be imported as applications." },
];

const GIT_PROVIDERS: { id: GitConnection["provider"]; label: string; tagline: string; icon: React.ReactNode }[] = [
  { id: "github", label: "GitHub", tagline: "Connect with GitHub, or a personal access token", icon: <IntegrationMark id="github" label="GitHub" /> },
  { id: "gitlab", label: "GitLab", tagline: "gitlab.com or self-hosted", icon: <IntegrationMark id="gitlab" label="GitLab" /> },
  { id: "bitbucket", label: "Bitbucket", tagline: "Atlassian API token", icon: <IntegrationMark id="bitbucket" label="Bitbucket" /> },
];

type PickerItem = { key: string; name: string; tagline: string; icon: React.ReactNode; onPick: () => void };

function ConnectorPicker({
  initialGroup = "all",
  onPickConnector,
  onPickCloud,
  onPickGit,
}: {
  initialGroup?: IntegrationGroup | "all";
  onPickConnector: (type: ConnectorType) => void;
  onPickCloud: (provider: CloudAccountProvider) => void;
  onPickGit: (provider: GitConnection["provider"]) => void;
}) {
  const [group, setGroup] = useState<IntegrationGroup | "all">(initialGroup);

  const itemsFor = (g: IntegrationGroup): PickerItem[] => {
    if (g === "cloud") {
      return CLOUD_PROVIDERS.map((p) => ({
        key: `cloud-${p.key}`,
        name: p.label,
        tagline: "Inventory, topology and spend",
        icon: <IntegrationMark id={p.key} label={p.label} fallback={<Cloud className="h-5 w-5" />} />,
        onPick: () => onPickCloud(p.key),
      }));
    }
    if (g === "git") {
      return GIT_PROVIDERS.map((p) => ({ key: `git-${p.id}`, name: p.label, tagline: p.tagline, icon: p.icon, onPick: () => onPickGit(p.id) }));
    }
    return CONNECTORS.filter((c) => c.category === g).map((c) => ({
      key: c.id,
      name: c.name,
      tagline: c.tagline,
      icon: c.icon,
      onPick: () => onPickConnector(c.id),
    }));
  };

  const shown = GROUPS.filter((g) => group === "all" || g.id === group);

  return (
    <div className="@container w-full space-y-4 p-3 sm:p-4">
      <div>
        <h2 className="text-base font-semibold text-foreground">Add an integration</h2>
        <p className="mt-0.5 text-[13px] text-muted-foreground">
          Pick a connector. You can add as many connections of the same type as you need — credentials go to the vault.
        </p>
      </div>
      <FilterChips
        options={[{ value: "all" as const, label: "All" }, ...GROUPS.map((g) => ({ value: g.id, label: g.label }))]}
        value={group}
        onChange={setGroup}
        className="flex-wrap border-b-0 px-0 py-0 sm:px-0"
      />
      {shown.map((g) => (
        <section key={g.id} className="space-y-2">
          <div>
            <p className="text-xs font-medium text-foreground">{g.label}</p>
            <p className="text-[11px] text-fg-subtle">{g.blurb}</p>
          </div>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            {itemsFor(g.id).map((item) => (
              <GlowCard key={item.key} className="p-0">
                <button type="button" onClick={item.onPick} className="group flex w-full items-center gap-3 p-4 text-left">
                  <span className="flex size-10 shrink-0 items-center justify-center rounded-lg border border-border bg-elev-2 text-muted-foreground transition-colors duration-200 group-hover:text-foreground">
                    {item.icon}
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-[13px] font-medium text-foreground">{item.name}</span>
                    <span className="mt-0.5 block truncate text-[11px] text-fg-subtle">{item.tagline}</span>
                  </span>
                  <ChevronRight className="size-3.5 shrink-0 text-fg-subtle transition-transform duration-200 group-hover:translate-x-0.5" />
                </button>
              </GlowCard>
            ))}
          </div>
        </section>
      ))}
    </div>
  );
}

/** A rail row's name with its integration's mark in front. */
function RailName({ id, label, name }: { id: string; label: string; name: string }) {
  return (
    <span className="flex min-w-0 items-center gap-2">
      <IntegrationMark id={id} label={label} className="size-3.5" />
      <span className="truncate">{name}</span>
    </span>
  );
}

// ─── Main Page ────────────────────────────────────────────────────────────────

type Mode =
  | { kind: "pick" }
  | { kind: "add"; type: ConnectorType }
  | { kind: "edit"; id: string }
  | { kind: "cloud-add"; provider: CloudAccountProvider }
  | { kind: "cloud"; id: string }
  | { kind: "git-add"; provider: GitConnection["provider"] }
  | { kind: "git"; id: string };

/** Every connection in the workspace — data sources, channels, trackers, cloud, git — in one rail. */
function IntegrationsPanel({ initialGroup }: { initialGroup?: IntegrationGroup }) {
  const query = useDataSources();
  const cloudQ = useCloudAccounts();
  const gitQ = useGitConnections();
  const create = useCreateDataSource();
  const update = useUpdateDataSource();
  const del = useDeleteDataSource();

  // Only sources with a settings form are editable here.
  const dataSources = (query.data?.items ?? []).filter((s) => isFormConnector(s.type));
  const cloudAccounts = cloudQ.data?.items ?? [];
  const gitConnections = gitQ.data?.items ?? [];
  const total = dataSources.length + cloudAccounts.length + gitConnections.length;

  // A deep link from an old tab (`?tab=cloud`, `?tab=git`) opens that group's
  // pane; otherwise the first connection once the list resolves.
  const [mode, setMode] = useState<Mode>(() =>
    initialGroup === "git" ? { kind: "git-add", provider: "github" } : initialGroup === "cloud" ? { kind: "cloud-add", provider: "aws" } : { kind: "pick" },
  );
  const [initialized, setInitialized] = useState(initialGroup === "git" || initialGroup === "cloud");
  // docs/CONNECT_APPS.md §4.3 — a sign-in that reached several sites, waiting for a pick
  const [picking, setPicking] = useState<{ provider: ConnectProviderId; pick: string } | null>(null);

  useEffect(() => {
    if (initialized || !query.isSuccess) return;
    const first = initialGroup
      ? dataSources.find((s) => CONNECTOR_CATEGORY[s.type as ConnectorType] === initialGroup)
      : dataSources[0];
    if (first) setMode({ kind: "edit", id: first.id });
    setInitialized(true);
  }, [initialized, query.isSuccess, dataSources, initialGroup]);

  // An old `?tab=cloud` / `?tab=git` link lands on the first connection when there is one.
  useEffect(() => {
    if (initialGroup !== "cloud" || !cloudQ.isSuccess) return;
    setMode((m) => (m.kind === "cloud-add" && cloudAccounts[0] ? { kind: "cloud", id: cloudAccounts[0].id } : m));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [cloudQ.isSuccess]);
  useEffect(() => {
    if (initialGroup !== "git" || !gitQ.isSuccess) return;
    setMode((m) => (m.kind === "git-add" && gitConnections[0] ? { kind: "git", id: gitConnections[0].id } : m));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [gitQ.isSuccess]);

  // Back from GitHub (docs/CONNECT_APPS.md §3): the API's callbacks redirect here
  // with `github_app=` or `github_app_error=`. Say what happened once, open the
  // connection it made, and drop the params so a reload does not repeat it.
  useEffect(() => {
    const url = new URL(window.location.href);
    const outcome = url.searchParams.get("github_app");
    const error = url.searchParams.get("github_app_error");
    const connection = url.searchParams.get("connection");
    if (!outcome && !error) return;
    if (error) {
      toast.error(githubAppErrorText(error));
      setMode({ kind: "git-add", provider: "github" });
    } else if (outcome === "connected" && connection) {
      toast.success("GitHub connected");
      setMode({ kind: "git", id: connection });
    } else if (outcome === "created") {
      toast.success("GitHub App created — now connect an account");
      setMode({ kind: "git-add", provider: "github" });
    } else if (outcome === "requested") {
      toast.success("Install requested — an owner of that GitHub organization has to approve it");
      setMode({ kind: "git-add", provider: "github" });
    }
    setInitialized(true);
    for (const k of ["github_app", "github_app_error", "connection"]) url.searchParams.delete(k);
    window.history.replaceState(null, "", url);
  }, []);

  // Back from "Connect with GitLab / Bitbucket" (docs/CONNECT_APPS.md §4): the API's
  // callback redirects here with `connect=` or `connect_error=` plus `provider=`.
  useEffect(() => {
    const url = new URL(window.location.href);
    const outcome = url.searchParams.get("connect");
    const error = url.searchParams.get("connect_error");
    if (!outcome && !error) return;
    const provider = url.searchParams.get("provider");
    const connection = url.searchParams.get("connection");
    // a connector-target provider (Slack) comes back with the connector it made
    const source = url.searchParams.get("source");
    // …and Cloudflare with the cloud account
    const account = url.searchParams.get("account");
    const pick = url.searchParams.get("pick");
    const label = CONNECT_LABELS[provider as ConnectProviderId] ?? "Integration";
    const gitProvider = provider === "gitlab" || provider === "bitbucket" ? provider : "github";
    if (error) {
      toast.error(connectErrorText(error, provider));
      if (provider === "slack" || provider === "jira" || provider === "notion" || provider === "clickup") setMode({ kind: "add", type: provider });
      else if (provider === "cloudflare" || provider === "digitalocean") setMode({ kind: "cloud-add", provider });
      else setMode({ kind: "git-add", provider: gitProvider });
    } else if (outcome === "choose" && pick && provider) {
      // the sign-in reached several sites: ask which one before anything is created
      setPicking({ provider: provider as ConnectProviderId, pick });
    } else if (source) {
      toast.success(outcome === "reconnected" ? `${label} reconnected` : `${label} connected`);
      setMode({ kind: "edit", id: source });
    } else if (account) {
      toast.success(outcome === "reconnected" ? `${label} reconnected` : `${label} connected`);
      setMode({ kind: "cloud", id: account });
    } else if (connection) {
      toast.success(outcome === "reconnected" ? `${label} reconnected` : `${label} connected`);
      setMode({ kind: "git", id: connection });
    }
    setInitialized(true);
    for (const k of ["connect", "connect_error", "provider", "connection", "source", "account", "pick"]) url.searchParams.delete(k);
    window.history.replaceState(null, "", url);
  }, []);

  const activeSource = mode.kind === "edit" ? dataSources.find((ds) => ds.id === mode.id) ?? null : null;
  const activeCloud = mode.kind === "cloud" ? cloudAccounts.find((a) => a.id === mode.id) ?? null : null;
  const activeGit = mode.kind === "git" ? gitConnections.find((c) => c.id === mode.id) ?? null : null;
  // Deleted (or bad id) — fall back to the picker
  const effectiveMode: Mode =
    (mode.kind === "edit" && !activeSource) || (mode.kind === "cloud" && !activeCloud) || (mode.kind === "git" && !activeGit)
      ? { kind: "pick" }
      : mode;
  const activeType: ConnectorType | null =
    effectiveMode.kind === "add"
      ? effectiveMode.type
      : activeSource && isFormConnector(activeSource.type)
        ? activeSource.type
        : null;

  const saving = create.isPending || update.isPending;

  const handleSave = async (name: string, values: FormValues) => {
    if (effectiveMode.kind === "add") {
      try {
        const created = await create.mutateAsync(toCreateInput(name, effectiveMode.type, values));
        toast.success(`Created ${created.name}.`);
        setMode({ kind: "edit", id: created.id });
      } catch (err) {
        toast.error(isApiError(err) ? err.message : "Could not create integration.");
      }
    } else if (activeSource) {
      try {
        await update.mutateAsync({
          id: activeSource.id,
          body: toUpdateInput(name, activeSource.type as ConnectorType, values),
        });
        toast.success("Saved changes.");
      } catch (err) {
        toast.error(isApiError(err) ? err.message : "Could not save changes.");
      }
    }
  };

  const handleDelete = async () => {
    if (effectiveMode.kind !== "edit" || !activeSource) return;
    if (
      !(await confirmAction({
        title: `Delete the connection "${activeSource.name}"?`,
        description: "Its stored credentials are removed and anything reading through it stops working. This cannot be undone.",
        confirmLabel: "Delete connection",
        tone: "danger",
        typed: activeSource.name,
      }))
    )
      return;
    const id = activeSource.id;
    const remaining = dataSources.filter((ds) => ds.id !== id);
    try {
      await del.mutateAsync(id);
      toast.success("Deleted.");
      setMode(remaining[0] ? { kind: "edit", id: remaining[0].id } : { kind: "pick" });
    } catch (err) {
      toast.error(isApiError(err) ? err.message : "Could not delete integration.");
    }
  };

  const rows = (g: IntegrationGroup): React.ReactNode[] => {
    if (g === "cloud") {
      return cloudAccounts.map((acc) => (
        <FocusRow
          key={acc.id}
          status={statusTone(acc.status)}
          name={<RailName id={acc.provider} label={acc.provider} name={acc.name} />}
          secondary={CLOUD_PROVIDERS.find((p) => p.key === acc.provider)?.label ?? acc.provider}
          active={effectiveMode.kind === "cloud" && effectiveMode.id === acc.id}
          className={(effectiveMode.kind === "cloud" && effectiveMode.id === acc.id) ? "rail-item-active" : undefined}
          onSelect={() => setMode({ kind: "cloud", id: acc.id })}
        />
      ));
    }
    if (g === "git") {
      return gitConnections.map((c) => (
        <FocusRow
          key={c.id}
          status="ok"
          name={<RailName id={c.provider} label={c.provider} name={c.accountLogin} />}
          secondary={GIT_PROVIDERS.find((p) => p.id === c.provider)?.label ?? c.provider}
          active={effectiveMode.kind === "git" && effectiveMode.id === c.id}
          className={(effectiveMode.kind === "git" && effectiveMode.id === c.id) ? "rail-item-active" : undefined}
          onSelect={() => setMode({ kind: "git", id: c.id })}
        />
      ));
    }
    return dataSources
      .filter((ds) => CONNECTOR_CATEGORY[ds.type as ConnectorType] === g)
      .map((ds) => (
        <FocusRow
          key={ds.id}
          status={sourceTone(ds.status)}
          name={<RailName id={ds.type} label={META[ds.type as ConnectorType].name} name={ds.name} />}
          secondary={META[ds.type as ConnectorType].name}
          active={effectiveMode.kind === "edit" && effectiveMode.id === ds.id}
          className={(effectiveMode.kind === "edit" && effectiveMode.id === ds.id) ? "rail-item-active" : undefined}
          onSelect={() => setMode({ kind: "edit", id: ds.id })}
        />
      ));
  };

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <QueryState
        isLoading={query.isLoading}
        isError={query.isError}
        error={query.error}
        onRetry={() => query.refetch()}
        className="flex-1"
      >
      <div className="flex min-h-0 flex-1 flex-col md:flex-row">
        {/* ── Connection list, grouped by category ── */}
        <aside className="max-h-64 w-full shrink-0 overflow-y-auto border-b border-border px-3 py-4 md:max-h-none md:w-72 md:border-b-0 md:border-r">
          <div className="mb-2 flex items-center justify-between px-2">
            <p className="text-xs font-semibold text-foreground">
              Connections
              {total > 0 && <span className="ml-1.5 tabular-nums">{total}</span>}
            </p>
            <Button
              variant="ghost"
              size="icon"
              className="size-6 text-fg-subtle hover:text-foreground"
              title="Add integration"
              onClick={() => setMode({ kind: "pick" })}
            >
              <Plus className="size-3.5" />
            </Button>
          </div>

          {total === 0 && (
            <p className="px-2 text-[11px] text-fg-subtle">No integrations yet. Add your first one.</p>
          )}

          {GROUPS.map((g) => {
            const list = rows(g.id);
            if (list.length === 0) return null;
            return (
              <div key={g.id} className="mt-3 space-y-1">
                <p className="flex items-center justify-between px-2 text-[11px] font-semibold text-foreground">
                  <span>{g.label}</span>
                  <span className="font-normal tabular-nums text-muted-foreground">{list.length}</span>
                </p>
                {list}
              </div>
            );
          })}
        </aside>

        {/* ── Editor / picker ── */}
        <main className="flex-1 overflow-y-auto">
          {effectiveMode.kind === "pick" && (
            <ConnectorPicker
              initialGroup={initialGroup}
              onPickConnector={(type) => setMode({ kind: "add", type })}
              onPickCloud={(provider) => setMode({ kind: "cloud-add", provider })}
              onPickGit={(provider) => setMode({ kind: "git-add", provider })}
            />
          )}
          {picking && (
            <ConnectPickDialog
              provider={picking.provider}
              pick={picking.pick}
              onClose={() => setPicking(null)}
              onDone={({ sourceId, accountId, created }) => {
                setPicking(null);
                const label = CONNECT_LABELS[picking.provider] ?? "Integration";
                toast.success(created ? `${label} connected` : `${label} reconnected`);
                if (accountId) setMode({ kind: "cloud", id: accountId });
                else if (sourceId) setMode({ kind: "edit", id: sourceId });
              }}
            />
          )}
          {effectiveMode.kind === "add" && (
            <SourceEditor
              key={`add-${effectiveMode.type}`}
              source={null}
              type={effectiveMode.type}
              saving={saving}
              onSave={handleSave}
              onCancel={() => setMode({ kind: "pick" })}
            />
          )}
          {effectiveMode.kind === "edit" && activeSource && activeType && (
            <SourceEditor
              key={activeSource.id}
              source={activeSource}
              type={activeType}
              saving={saving}
              deleting={del.isPending}
              onSave={handleSave}
              onDelete={handleDelete}
            />
          )}
          {effectiveMode.kind === "cloud-add" && (
            <CloudConnectPane
              initialProvider={effectiveMode.provider}
              onCreated={(acc) => setMode({ kind: "cloud", id: acc.id })}
            />
          )}
          {effectiveMode.kind === "cloud" && activeCloud && <CloudAccountDetail account={activeCloud} />}
          {effectiveMode.kind === "git-add" && (
            <GitConnectPane
              key={effectiveMode.provider}
              initialProvider={effectiveMode.provider}
              onCreated={(c) => setMode({ kind: "git", id: c.id })}
            />
          )}
          {effectiveMode.kind === "git" && activeGit && (
            <GitConnectionDetail
              key={activeGit.id}
              connection={activeGit}
              onDeleted={() => setMode({ kind: "pick" })}
            />
          )}
        </main>
      </div>
      </QueryState>
    </div>
  );
}

// ─── Main Page (grouped rail) ─────────────────────────────────────────────────
//
// Workspace settings live here, and only here: anything that applies to the whole
// workspace rather than to one object. Settings that belong to ONE object (an app,
// a cluster, a zone) stay on that object's own pages. Module settings that used to
// sit on their module's page — deploy targets (/apps), CI (/ci), support policy +
// SLA + portal (/support/*), the assistant drawer, security (/security/settings) —
// were moved in and their old addresses redirect here.

type SectionDef = {
  id: string;
  label: string;
  title: string;
  blurb: string;
  /** Hidden when /me/access says this module is `none` for the reader. */
  module?: ModuleKey;
  /** docs/PLATFORM_SETTINGS.md — deployment-wide: shown only to a platform admin */
  platformAdmin?: boolean;
};

const SECTION_GROUPS: { label: string; sections: SectionDef[] }[] = [
  {
    label: "Workspace",
    sections: [
      { id: "members", label: "Members", title: "Members", blurb: "Who can open this workspace, and with which role." },
      // docs/TEAMS.md — teams group members; Access decides which modules a team may use
      { id: "teams", label: "Teams", title: "Teams", blurb: "Groups of members, what they own, who is on call, and their service-account tokens." },
      { id: "access", label: "Access", title: "Module access", blurb: "Restrict a module to the teams and people you grant. Open modules follow the workspace role." },
      { id: "tokens", label: "API tokens", title: "API tokens", blurb: "Scoped tokens for scripts, CI and telemetry shippers." },
    ],
  },
  {
    label: "Connections",
    sections: [
      // Data sources, notification channels, trackers, cloud accounts and git
      // connections — one rail, grouped by category (see IntegrationsPanel).
      { id: "integrations", label: "Integrations", title: "Integrations", blurb: "Data sources, notification channels, issue trackers, cloud accounts and git connections. Credentials go to the vault." },
      // KUBERNETES.md §28 CS4 — where built images go; the REGISTRY_* env values are only the default now
      { id: "registry", label: "Container registry", title: "Container registry", blurb: "Where builds push images and your servers pull them from." },
      // PLAN_11 R2 §42 — the workspace cosign key builds sign pushed images with
      { id: "signing", label: "Image signing", title: "Image signing", blurb: "The cosign key every pushed image is signed with." },
      // docs/BARE_HOST.md BK — the customer's own buckets that host backups go to
      { id: "backups", label: "Backups", title: "Backup destinations", blurb: "Buckets of yours that host database and file backups are written to." },
    ],
  },
  {
    label: "Network",
    sections: [
      // The platform's own edge rules — NOT Cloudflare's. See CLOUDFLARE.md §8.1.
      { id: "firewall", label: "Edge firewall", title: "Edge firewall rules", blurb: "The platform's own inbound rules — separate from any Cloudflare zone's firewall." },
      // §22.4 — which private hosts the SERVER may fetch. Inbound rules live on the
      // Edge Firewall tab; this is the outbound side, and they are not the same object.
      { id: "egress", label: "Server egress", title: "Server egress allow-list", blurb: "Private hosts the server may fetch on this workspace's behalf." },
    ],
  },
  {
    label: "Platform",
    sections: [
      // PLAN_13 S2 — deploy targets + shared secrets (was /apps → Settings)
      { id: "deploy", label: "Deploy targets", title: "Deploy targets & shared secrets", blurb: "The machines and accounts applications deploy onto, and secret groups shared across deployments.", module: "apps" },
      // docs/CI.md — runner cost, auto-retry, PR comments (was /ci → Settings)
      { id: "ci", label: "CI", title: "CI", blurb: "What a runner minute costs, which flaky jobs retry on their own, and which pipelines comment on pull requests.", module: "apps" },
      // DATADOG_IMPLT_2 O2 — telemetry usage against limits, metric cardinality, drop rules
      { id: "telemetry", label: "Telemetry", title: "Telemetry usage & limits", blurb: "Ingest against limits, retention, sampling, metric cardinality and drop rules.", module: "observe" },
      // BURPSUITE — security engines + whether a live check may reach production (was /security/settings)
      { id: "security", label: "Security testing", title: "Security testing", blurb: "Which external engines run security checks, and whether a live check may reach production.", module: "security" },
      // PLAN_10 — retention, webhooks, support model, SLA policies, customer portal
      // (were /support/settings, /support/sla, /support/portal). Channels stay in Support.
      { id: "support", label: "Support", title: "Support", blurb: "Retention, webhook signatures, the model that analyses cases, SLA policies and the customer portal.", module: "support" },
      // PLAN_9 N1–N5 — was the gear drawer on /assistant
      { id: "assistant", label: "Assistant", title: "Assistant", blurb: "Which model answers, what it may read, whether it is on, and how long conversations are kept.", module: "assistant" },
    ],
  },
  {
    // docs/PLATFORM_SETTINGS.md — the whole deployment, every workspace: platform admins only
    label: "Server",
    sections: [
      { id: "platform-settings", label: "Server settings", title: "Server settings", blurb: "Build timeouts, concurrency and limits for this whole server, applied without a restart. Values set in the server’s environment win.", platformAdmin: true },
      { id: "build-hosts", label: "Build hosts", title: "Build hosts", blurb: "Machines with Docker that pipeline runs build on, and how many runs each takes at once.", platformAdmin: true },
    ],
  },
];

const SECTIONS = SECTION_GROUPS.flatMap((g) => g.sections);

/** Old `?tab=` ids that still resolve. */
const TAB_ALIASES: Record<string, string> = { infrastructure: "deploy", portal: "support", sla: "support" };

function SectionBody({ id }: { id: string }) {
  switch (id) {
    case "egress": return <EgressPanel />;
    case "telemetry": return <TelemetryLimitsPanel />;
    case "signing": return <SigningKeyPanel />;
    case "registry": return <RegistryPanel />;
    case "firewall": return <FirewallPanel />;
    case "backups": return <BackupDestinationsPanel />;
    case "security": return <SecuritySettingsPanel />;
    case "tokens": return <ApiTokensPanel />;
    case "members": return <MembersPanel />;
    case "teams": return <TeamsPanel />;
    case "access": return <AccessPanel />;
    case "deploy": return <InfrastructurePanel />;
    case "ci": return <CiSettingsPanel />;
    case "support": return <SupportSettings />;
    case "platform-settings": return <PlatformSettingsPanel />;
    case "build-hosts": return <BuildHostsPanel />;
    case "assistant":
      return (
        <div className="max-w-2xl">
          <AssistantSettingsPanel />
        </div>
      );
    default: return null;
  }
}

export default function SettingsPage() {
  const [view, setView] = useState<string>("integrations");
  const [initialGroup, setInitialGroup] = useState<IntegrationGroup | undefined>(undefined);
  const access = useMyAccess();

  // A section whose module the reader cannot open is not offered. Hiding is
  // convenience only — the server refuses the module's routes either way.
  const platform = usePlatformAccess();
  const visible = (s: SectionDef) =>
    (!s.platformAdmin || platform.data?.admin === true) && (!s.module || (access.data?.modules[s.module] ?? "manage") !== "none");
  const groups = SECTION_GROUPS.map((g) => ({ ...g, sections: g.sections.filter(visible) })).filter((g) => g.sections.length > 0);
  const active = SECTIONS.find((t) => t.id === view && visible(t)) ?? SECTIONS[0]!;

  const pick = (id: string) => {
    setView(id);
    const url = new URL(window.location.href);
    url.searchParams.set("tab", id);
    url.hash = "";
    window.history.replaceState(null, "", url);
  };

  // `?tab=` deep links. Read after mount rather than through `useSearchParams`,
  // which would force this page behind a Suspense boundary.
  useEffect(() => {
    const raw = new URLSearchParams(window.location.search).get("tab");
    const wanted = raw ? (TAB_ALIASES[raw] ?? raw) : null;
    // The five tabs folded into Integrations still resolve, opening their group.
    const legacy: Record<string, IntegrationGroup> = {
      sources: "data",
      notifications: "notification",
      trackers: "tracker",
      cloud: "cloud",
      git: "git",
    };
    if (wanted && legacy[wanted]) {
      setInitialGroup(legacy[wanted]);
      setView("integrations");
      return;
    }
    if (wanted && SECTIONS.some((t) => t.id === wanted)) setView(wanted);
  }, []);

  // `#sla` / `#portal` — scroll to that part of a section once it has rendered.
  useEffect(() => {
    const hash = window.location.hash.slice(1);
    if (!hash) return;
    const t = setTimeout(() => document.getElementById(hash)?.scrollIntoView({ block: "start" }), 300);
    return () => clearTimeout(t);
  }, [view]);

  return (
    <div className="flex flex-col md:h-full md:flex-row">
      {/* ── Section rail (md+) ── */}
      <nav
        aria-label="Settings sections"
        className="hidden w-52 shrink-0 overflow-y-auto border-r border-border px-2 py-4 md:block"
      >
        {groups.map((g) => (
          <div key={g.label} className="mb-4 last:mb-0">
            <p className="mb-1 px-2.5 text-[11px] font-semibold text-foreground">{g.label}</p>
            <ul className="space-y-px">
              {g.sections.map((s) => (
                <li key={s.id}>
                  <button
                    type="button"
                    onClick={() => pick(s.id)}
                    aria-current={s.id === active.id ? "page" : undefined}
                    className={cn(
                      "w-full rounded-md px-2.5 py-1.5 text-left text-[13px] transition-colors duration-200",
                      s.id === active.id
                        ? "rail-item-active"
                        : "text-muted-foreground hover:bg-muted/40 hover:text-foreground",
                    )}
                  >
                    {s.label}
                  </button>
                </li>
              ))}
            </ul>
          </div>
        ))}
      </nav>

      <div className="flex min-h-0 min-w-0 flex-1 flex-col">
        {/* ── Header ── */}
        <div className="shrink-0 space-y-3 border-b border-border px-4 pt-4 pb-3 sm:px-6 sm:pt-6">
          {/* below md the rail folds into one picker */}
          <div className="md:hidden">
            <Select value={active.id} onValueChange={(v) => v && pick(v)}>
              <SelectTrigger className="w-full">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {groups.flatMap((g) =>
                  g.sections.map((s) => (
                    <SelectItem key={s.id} value={s.id}>
                      {g.label} · {s.label}
                    </SelectItem>
                  )),
                )}
              </SelectContent>
            </Select>
          </div>
          <div className="flex min-w-0 items-center gap-1.5">
            <h1 className="truncate text-lg font-semibold tracking-tight">{active.title}</h1>
            <InfoTip>{active.blurb}</InfoTip>
          </div>
        </div>

        {active.id === "integrations" ? (
          <IntegrationsPanel key={initialGroup ?? "all"} initialGroup={initialGroup} />
        ) : (
          <div className="flex-1 overflow-y-auto">
            <SectionBody id={active.id} />
          </div>
        )}
      </div>
    </div>
  );
}
