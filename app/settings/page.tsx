"use client";

import { Landmark as FineractGlyph, Siren as PagerDutyGlyph } from "lucide-react";
import { useEffect, useState } from "react";
import { InfrastructurePanel } from "@/components/deployments/InfrastructurePanel";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Badge } from "@/components/ui/badge";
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
  Wifi,
  WifiOff,
  Plus,
  Trash2,
  AlertCircle,
  Send,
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
import { CloudAccountsPanel } from "@/components/cloud/CloudAccountsPanel";
import { GitConnectionsPanel } from "@/components/settings/GitConnectionsPanel";
import { FirewallPanel } from "@/components/settings/FirewallPanel";
import { SigningKeyPanel } from "@/components/settings/SigningKeyPanel";
import { EgressPanel } from "@/components/settings/EgressPanel";
import { TelemetryLimitsPanel } from "@/components/telemetry/TelemetryLimitsPanel";
import { ApiTokensPanel } from "./ApiTokensPanel";
import { MembersPanel } from "./MembersPanel";

// ─── Connector Definitions ──────────────────────────────────────────────────

type TestStatus = "idle" | "testing" | "success" | "error";

interface ConnectorMeta {
  id: ConnectorType;
  name: string;
  tagline: string;
  category: ConnectorCategory;
  accent: string;
  accentDim: string;
  icon: React.ReactNode;
}

function ElasticIcon({ color }: { color: string }) {
  return (
    <svg viewBox="0 0 32 32" fill="none" className="h-7 w-7">
      <circle cx="16" cy="16" r="14" fill={color} opacity="0.15" />
      <ellipse cx="16" cy="10" rx="7" ry="4.5" fill={color} />
      <ellipse cx="16" cy="22" rx="7" ry="4.5" fill={color} />
      <ellipse cx="16" cy="16" rx="9" ry="3" fill={color} opacity="0.6" />
    </svg>
  );
}

function PGIcon({ color }: { color: string }) {
  return (
    <svg viewBox="0 0 32 32" fill="none" className="h-7 w-7">
      <rect x="4" y="8" width="24" height="18" rx="3" fill={color} opacity="0.15" />
      <rect x="4" y="8" width="24" height="7" rx="3" fill={color} opacity="0.5" />
      <circle cx="10" cy="19" r="2" fill={color} />
      <circle cx="16" cy="19" r="2" fill={color} />
      <circle cx="22" cy="19" r="2" fill={color} />
    </svg>
  );
}

function DriveIcon({ color }: { color: string }) {
  return (
    <svg viewBox="0 0 32 32" fill="none" className="h-7 w-7">
      <path d="M12 4h8l8 14h-8L12 4z" fill={color} opacity="0.9" />
      <path d="M12 4 4 18l4 7 8-14-4-7z" fill={color} opacity="0.45" />
      <path d="M8 25h16l4-7H12l-4 7z" fill={color} opacity="0.65" />
    </svg>
  );
}

function MySQLIcon({ color }: { color: string }) {
  return (
    <svg viewBox="0 0 32 32" fill="none" className="h-7 w-7">
      <path d="M6 10 Q16 6 26 10 L26 22 Q16 26 6 22 Z" fill={color} opacity="0.15" />
      <path d="M6 10 Q16 14 26 10" stroke={color} strokeWidth="1.5" fill="none" />
      <path d="M6 16 Q16 20 26 16" stroke={color} strokeWidth="1.5" fill="none" />
      <path d="M6 10 L6 22" stroke={color} strokeWidth="1.5" />
      <path d="M26 10 L26 22" stroke={color} strokeWidth="1.5" />
    </svg>
  );
}

function MongoIcon({ color }: { color: string }) {
  return (
    <svg viewBox="0 0 32 32" fill="none" className="h-7 w-7">
      <path d="M16 4 C16 4 22 12 22 18 C22 21.3 19.3 24 16 24 C12.7 24 10 21.3 10 18 C10 12 16 4 16 4Z" fill={color} opacity="0.7" />
      <path d="M16 24 L16 28" stroke={color} strokeWidth="2" strokeLinecap="round" />
    </svg>
  );
}

function BearerIcon({ color }: { color: string }) {
  return (
    <svg viewBox="0 0 32 32" fill="none" className="h-7 w-7">
      <rect x="5" y="12" width="22" height="14" rx="2.5" fill={color} opacity="0.15" />
      <rect x="5" y="12" width="22" height="14" rx="2.5" stroke={color} strokeWidth="1.5" />
      <path d="M11 12 V9 A5 5 0 0 1 21 9 V12" stroke={color} strokeWidth="1.5" strokeLinecap="round" fill="none" />
      <circle cx="16" cy="19" r="2.5" fill={color} />
      <line x1="16" y1="21.5" x2="16" y2="24" stroke={color} strokeWidth="1.5" strokeLinecap="round" />
    </svg>
  );
}

function TelegramIcon({ color }: { color: string }) {
  return (
    <svg viewBox="0 0 32 32" fill="none" className="h-7 w-7">
      <circle cx="16" cy="16" r="12" fill={color} opacity="0.15" />
      <path d="M8 15.5 L24 9 L19 23 L14.5 18.5 L22 12" stroke={color} strokeWidth="1.5" strokeLinejoin="round" strokeLinecap="round" fill="none" />
      <path d="M14.5 18.5 L13 22.5 L11.5 19.5" stroke={color} strokeWidth="1.5" strokeLinejoin="round" strokeLinecap="round" fill="none" />
    </svg>
  );
}

function SmtpIcon({ color }: { color: string }) {
  return (
    <svg viewBox="0 0 32 32" fill="none" className="h-7 w-7">
      <rect x="4" y="8" width="24" height="16" rx="3" fill={color} opacity="0.15" />
      <rect x="4" y="8" width="24" height="16" rx="3" stroke={color} strokeWidth="1.5" />
      <path d="M5 10 L16 18 L27 10" stroke={color} strokeWidth="1.5" strokeLinejoin="round" strokeLinecap="round" fill="none" />
    </svg>
  );
}

function ResendIcon({ color }: { color: string }) {
  return (
    <svg viewBox="0 0 32 32" fill="none" className="h-7 w-7">
      <circle cx="16" cy="16" r="13" fill={color} opacity="0.12" />
      <path d="M12 23 V9 h6.5 a4 4 0 0 1 0 8 H12" stroke={color} strokeWidth="2.2" strokeLinejoin="round" strokeLinecap="round" fill="none" />
      <path d="M16.5 17 L21 23" stroke={color} strokeWidth="2.2" strokeLinecap="round" />
    </svg>
  );
}

function SlackIcon({ color }: { color: string }) {
  return (
    <svg viewBox="0 0 32 32" fill="none" className="h-7 w-7">
      <circle cx="16" cy="16" r="13" fill={color} opacity="0.12" />
      <rect x="14" y="7" width="4" height="10" rx="2" fill={color} opacity="0.85" />
      <rect x="7" y="14" width="10" height="4" rx="2" fill={color} opacity="0.45" />
      <rect x="15" y="15" width="10" height="4" rx="2" fill={color} opacity="0.85" transform="rotate(90 20 17)" />
      <rect x="15" y="21" width="10" height="4" rx="2" fill={color} opacity="0.45" />
    </svg>
  );
}

function WhatsAppIcon({ color }: { color: string }) {
  return (
    <svg viewBox="0 0 32 32" fill="none" className="h-7 w-7">
      <circle cx="16" cy="16" r="12" fill={color} opacity="0.15" />
      <path d="M16 8 a8 8 0 1 1 -6.9 12 L8 24 l4.1 -1.1 A8 8 0 0 1 16 8 Z" stroke={color} strokeWidth="1.5" strokeLinejoin="round" fill="none" />
      <path d="M13 13.5 c0 3 2.5 5.5 5.5 5.5 l1 -1.5 -2 -1 -1 1 a4.5 4.5 0 0 1 -2 -2 l1 -1 -1 -2 Z" fill={color} opacity="0.8" />
    </svg>
  );
}

function TeamsIcon({ color }: { color: string }) {
  return (
    <svg viewBox="0 0 32 32" fill="none" className="h-7 w-7">
      <rect x="5" y="9" width="14" height="14" rx="3" fill={color} opacity="0.15" />
      <rect x="5" y="9" width="14" height="14" rx="3" stroke={color} strokeWidth="1.5" />
      <path d="M9 13.5 h6 M12 13.5 V19" stroke={color} strokeWidth="1.5" strokeLinecap="round" />
      <circle cx="23.5" cy="12.5" r="2.5" stroke={color} strokeWidth="1.5" />
      <path d="M21 23 c0 -3 1 -4.5 2.5 -4.5 S26 20 26 23" stroke={color} strokeWidth="1.5" strokeLinecap="round" fill="none" />
    </svg>
  );
}

function StorageIcon({ color }: { color: string }) {
  return (
    <svg viewBox="0 0 32 32" fill="none" className="h-7 w-7">
      <rect x="5" y="7" width="22" height="18" rx="3" fill={color} opacity="0.14" />
      <path d="M7 12 h18 M7 18 h18" stroke={color} strokeWidth="1.5" strokeLinecap="round" />
      <circle cx="11" cy="12" r="1.2" fill={color} />
      <circle cx="11" cy="18" r="1.2" fill={color} />
    </svg>
  );
}

function SupabaseIcon({ color }: { color: string }) {
  return (
    <svg viewBox="0 0 32 32" fill="none" className="h-7 w-7">
      <path d="M18 4 8 18 h8 l-2 10 10-14 h-8 l2-10Z" fill={color} opacity="0.8" />
      <path d="M18 4 8 18 h8" stroke={color} strokeWidth="1.5" strokeLinejoin="round" />
    </svg>
  );
}

const CONNECTORS: ConnectorMeta[] = [
  {
    id: "elasticsearch",
    name: "Elasticsearch",
    tagline: "Search & analytics engine",
    category: "data",
    accent: "#F5A623",
    accentDim: "rgba(245,166,35,0.12)",
    icon: <ElasticIcon color="#F5A623" />,
  },
  {
    id: "postgresql",
    name: "PostgreSQL",
    tagline: "Relational database",
    category: "data",
    accent: "#4A9EDB",
    accentDim: "rgba(74,158,219,0.12)",
    icon: <PGIcon color="#4A9EDB" />,
  },
  {
    id: "mysql",
    name: "MySQL",
    tagline: "Open-source RDBMS",
    category: "data",
    accent: "#E8890C",
    accentDim: "rgba(232,137,12,0.12)",
    icon: <MySQLIcon color="#E8890C" />,
  },
  {
    id: "mongodb",
    name: "MongoDB",
    tagline: "Document database",
    category: "data",
    accent: "#13AA52",
    accentDim: "rgba(19,170,82,0.12)",
    icon: <MongoIcon color="#13AA52" />,
  },
  {
    id: "bearer",
    name: "Bearer Token",
    tagline: "HTTP authorization",
    category: "data",
    accent: "#9B72D0",
    accentDim: "rgba(155,114,208,0.12)",
    icon: <BearerIcon color="#9B72D0" />,
  },
  {
    id: "google_drive",
    name: "Google Drive",
    tagline: "Sheets & files as datasets",
    category: "data",
    accent: "#2AA05A",
    accentDim: "rgba(42,160,90,0.12)",
    icon: <DriveIcon color="#2AA05A" />,
  },
  {
    id: "aws_s3",
    name: "AWS S3",
    tagline: "Object storage for datasets",
    category: "data",
    accent: "#E39B26",
    accentDim: "rgba(227,155,38,0.12)",
    icon: <StorageIcon color="#E39B26" />,
  },
  {
    id: "cloudflare_r2",
    name: "Cloudflare R2",
    tagline: "S3-compatible lake storage",
    category: "data",
    accent: "#F48120",
    accentDim: "rgba(244,129,32,0.12)",
    icon: <StorageIcon color="#F48120" />,
  },
  {
    id: "minio",
    name: "MinIO",
    tagline: "Self-hosted S3-compatible storage",
    category: "data",
    accent: "#C72E49",
    accentDim: "rgba(199,46,73,0.12)",
    icon: <StorageIcon color="#C72E49" />,
  },
  {
    id: "supabase",
    name: "Supabase",
    tagline: "Postgres, API and storage",
    category: "data",
    accent: "#3ECF8E",
    accentDim: "rgba(62,207,142,0.12)",
    icon: <SupabaseIcon color="#3ECF8E" />,
  },
  // CORE_BANKING.md — REST target the apache-fineract app's stream worker delivers to
  {
    id: "apache_fineract",
    name: "Apache Fineract",
    tagline: "Core banking REST API",
    category: "data",
    accent: "#2E7D9A",
    accentDim: "rgba(46,125,154,0.12)",
    icon: <FineractGlyph className="h-5 w-5" style={{ color: "#2E7D9A" }} />,
  },
  {
    id: "telegram",
    name: "Telegram",
    tagline: "Bot notifications",
    category: "notification",
    accent: "#2CA5E0",
    accentDim: "rgba(44,165,224,0.12)",
    icon: <TelegramIcon color="#2CA5E0" />,
  },
  {
    id: "email_smtp",
    name: "SMTP",
    tagline: "Email via your own mail server",
    category: "notification",
    accent: "#6B8AFD",
    accentDim: "rgba(107,138,253,0.12)",
    icon: <SmtpIcon color="#6B8AFD" />,
  },
  {
    id: "resend",
    name: "Resend",
    tagline: "Transactional email API",
    category: "notification",
    accent: "#E5E7EB",
    accentDim: "rgba(229,231,235,0.10)",
    icon: <ResendIcon color="#E5E7EB" />,
  },
  // PLAN_10 Phase 3 — support channel senders
  {
    id: "slack",
    name: "Slack",
    tagline: "Bot or incoming webhook",
    category: "notification",
    accent: "#B07CC6",
    accentDim: "rgba(176,124,198,0.12)",
    icon: <SlackIcon color="#B07CC6" />,
  },
  {
    id: "whatsapp",
    name: "WhatsApp",
    tagline: "Meta Cloud API messaging",
    category: "notification",
    accent: "#25D366",
    accentDim: "rgba(37,211,102,0.12)",
    icon: <WhatsAppIcon color="#25D366" />,
  },
  {
    id: "teams",
    name: "Microsoft Teams",
    tagline: "Incoming webhook",
    category: "notification",
    accent: "#6264A7",
    accentDim: "rgba(98,100,167,0.14)",
    icon: <TeamsIcon color="#8B8CC7" />,
  },
  // DATADOG_IMPLT_2 O4 — alert rules page on-call; one PagerDuty incident per alert
  {
    id: "pagerduty",
    name: "PagerDuty",
    tagline: "Events API v2 — page on-call from alert rules",
    category: "notification",
    accent: "#25C151",
    accentDim: "rgba(37,193,81,0.12)",
    icon: <PagerDutyGlyph className="h-5 w-5" style={{ color: "#25C151" }} />,
  },
];

const META: Record<ConnectorType, ConnectorMeta> = Object.fromEntries(
  CONNECTORS.map((c) => [c.id, c])
) as Record<ConnectorType, ConnectorMeta>;

function primaryFilled(type: ConnectorType, vals: FormValues): boolean {
  switch (type) {
    case "elasticsearch": return !!vals.url;
    case "postgresql":
    case "mysql": return !!vals.host;
    case "mongodb": return !!(vals.uri || vals.database);
    case "bearer": return !!vals.token;
    case "google_drive": return !!vals.serviceAccountJson;
    case "aws_s3": return !!(vals.bucket && vals.accessKeyId && vals.secretAccessKey);
    case "cloudflare_r2": return !!(vals.accountId && vals.bucket && vals.accessKeyId && vals.secretAccessKey);
    case "minio": return !!(vals.endpoint && vals.bucket && vals.accessKeyId && vals.secretAccessKey);
    case "supabase": return !!(vals.projectUrl && (vals.serviceRoleKey || vals.anonKey || vals.databaseUrl || vals.password));
    case "telegram": return !!vals.botToken;
    case "email_smtp": return !!(vals.host && vals.fromEmail);
    case "resend": return !!(vals.apiKey && vals.fromEmail);
    case "slack": return !!(vals.botToken || vals.webhookUrl);
    case "whatsapp": return !!(vals.accessToken && vals.phoneNumberId);
    case "teams": return !!vals.webhookUrl;
    case "pagerduty": return !!vals.routingKey;
    case "apache_fineract":
      return !!vals.baseUrl && (vals.authMode === "basic" ? !!(vals.username && vals.password) : !!vals.accessToken);
  }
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
        className={cn(
          "pr-10 bg-muted/40 border-border/60 focus-visible:border-[var(--conn-accent)] focus-visible:ring-[var(--conn-accent)]/20 transition-colors",
          fontMono && "font-mono text-sm tracking-wider"
        )}
      />
      <button
        type="button"
        onClick={() => setShow((s) => !s)}
        className="absolute right-3 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground transition-colors"
        tabIndex={-1}
      >
        {show ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
      </button>
    </div>
  );
}

// ─── Form Sections ────────────────────────────────────────────────────────────

function FieldRow({ children }: { children: React.ReactNode }) {
  return <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">{children}</div>;
}

function Field({ label, children, full }: { label: string; children: React.ReactNode; full?: boolean }) {
  return (
    <div className={cn("space-y-1.5", full && "sm:col-span-2")}>
      <Label className="text-xs font-semibold tracking-widest uppercase text-muted-foreground">{label}</Label>
      {children}
    </div>
  );
}

function ElasticsearchForm({ values, onChange }: { values: FormValues; onChange: (k: string, v: string) => void }) {
  return (
    <div className="space-y-4">
      <Field label="Node URL" full>
        <Input value={values.url} onChange={(e) => onChange("url", e.target.value)} placeholder="https://localhost:9200" className="font-mono text-sm bg-muted/40 border-border/60 focus-visible:border-[var(--conn-accent)] focus-visible:ring-[var(--conn-accent)]/20" />
      </Field>
      <FieldRow>
        <Field label="Username">
          <Input value={values.username} onChange={(e) => onChange("username", e.target.value)} placeholder="elastic" className="bg-muted/40 border-border/60 focus-visible:border-[var(--conn-accent)] focus-visible:ring-[var(--conn-accent)]/20" />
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
          <Input value={values.indexPrefix} onChange={(e) => onChange("indexPrefix", e.target.value)} placeholder="logs-*" className="font-mono text-sm bg-muted/40 border-border/60 focus-visible:border-[var(--conn-accent)] focus-visible:ring-[var(--conn-accent)]/20" />
        </Field>
        <Field label="SSL Verification">
          <Select value={values.sslVerify} onValueChange={(v) => onChange("sslVerify", v ?? "")}>
            <SelectTrigger className="bg-muted/40 border-border/60 focus:ring-[var(--conn-accent)]/20">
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
    <div className="space-y-4">
      <FieldRow>
        <Field label="Host">
          <Input value={values.host} onChange={(e) => onChange("host", e.target.value)} placeholder="db.prod.internal" className="font-mono text-sm bg-muted/40 border-border/60 focus-visible:border-[var(--conn-accent)] focus-visible:ring-[var(--conn-accent)]/20" />
        </Field>
        <Field label="Port">
          <Input value={values.port} onChange={(e) => onChange("port", e.target.value)} placeholder="5432" type="number" className="font-mono text-sm bg-muted/40 border-border/60 focus-visible:border-[var(--conn-accent)] focus-visible:ring-[var(--conn-accent)]/20" />
        </Field>
      </FieldRow>
      <Field label="Default Database (optional — all visible databases are listed)" full>
        <Input value={values.database} onChange={(e) => onChange("database", e.target.value)} placeholder="analytics" className="font-mono text-sm bg-muted/40 border-border/60 focus-visible:border-[var(--conn-accent)] focus-visible:ring-[var(--conn-accent)]/20" />
      </Field>
      <FieldRow>
        <Field label="Username">
          <Input value={values.username} onChange={(e) => onChange("username", e.target.value)} placeholder="postgres" className="bg-muted/40 border-border/60 focus-visible:border-[var(--conn-accent)] focus-visible:ring-[var(--conn-accent)]/20" />
        </Field>
        <Field label="Password">
          <SecretInput id="pg-pass" value={values.password} onChange={(v) => onChange("password", v)} />
        </Field>
      </FieldRow>
      <Field label="SSL Mode">
        <Select value={values.sslMode} onValueChange={(v) => onChange("sslMode", v ?? "")}>
          <SelectTrigger className="bg-muted/40 border-border/60 focus:ring-[var(--conn-accent)]/20">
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
    <div className="space-y-4">
      <FieldRow>
        <Field label="Host">
          <Input value={values.host} onChange={(e) => onChange("host", e.target.value)} placeholder="mysql.prod.internal" className="font-mono text-sm bg-muted/40 border-border/60 focus-visible:border-[var(--conn-accent)] focus-visible:ring-[var(--conn-accent)]/20" />
        </Field>
        <Field label="Port">
          <Input value={values.port} onChange={(e) => onChange("port", e.target.value)} placeholder="3306" type="number" className="font-mono text-sm bg-muted/40 border-border/60 focus-visible:border-[var(--conn-accent)] focus-visible:ring-[var(--conn-accent)]/20" />
        </Field>
      </FieldRow>
      <Field label="Default Database (optional — all visible databases are listed)" full>
        <Input value={values.database} onChange={(e) => onChange("database", e.target.value)} placeholder="myapp" className="font-mono text-sm bg-muted/40 border-border/60 focus-visible:border-[var(--conn-accent)] focus-visible:ring-[var(--conn-accent)]/20" />
      </Field>
      <FieldRow>
        <Field label="Username">
          <Input value={values.username} onChange={(e) => onChange("username", e.target.value)} placeholder="root" className="bg-muted/40 border-border/60 focus-visible:border-[var(--conn-accent)] focus-visible:ring-[var(--conn-accent)]/20" />
        </Field>
        <Field label="Password">
          <SecretInput id="mysql-pass" value={values.password} onChange={(v) => onChange("password", v)} />
        </Field>
      </FieldRow>
      <Field label="SSL / TLS">
        <Select value={values.ssl} onValueChange={(v) => onChange("ssl", v ?? "")}>
          <SelectTrigger className="bg-muted/40 border-border/60 focus:ring-[var(--conn-accent)]/20">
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

function MongoDBForm({ values, onChange }: { values: FormValues; onChange: (k: string, v: string) => void }) {
  return (
    <div className="space-y-4">
      <Field label="Connection URI" full>
        <SecretInput id="mongo-uri" value={values.uri} onChange={(v) => onChange("uri", v)} placeholder="mongodb://user:pass@host:27017/db?authSource=admin" fontMono />
      </Field>
      <div className="flex items-center gap-2 my-1">
        <div className="flex-1 h-px bg-border/60" />
        <span className="text-xs text-muted-foreground px-2">or fill individually</span>
        <div className="flex-1 h-px bg-border/60" />
      </div>
      <FieldRow>
        <Field label="Database">
          <Input value={values.database} onChange={(e) => onChange("database", e.target.value)} placeholder="mydb" className="font-mono text-sm bg-muted/40 border-border/60 focus-visible:border-[var(--conn-accent)] focus-visible:ring-[var(--conn-accent)]/20" />
        </Field>
        <Field label="Auth Source">
          <Input value={values.authSource} onChange={(e) => onChange("authSource", e.target.value)} placeholder="admin" className="font-mono text-sm bg-muted/40 border-border/60 focus-visible:border-[var(--conn-accent)] focus-visible:ring-[var(--conn-accent)]/20" />
        </Field>
      </FieldRow>
      <FieldRow>
        <Field label="Username">
          <Input value={values.username} onChange={(e) => onChange("username", e.target.value)} placeholder="mongouser" className="bg-muted/40 border-border/60 focus-visible:border-[var(--conn-accent)] focus-visible:ring-[var(--conn-accent)]/20" />
        </Field>
        <Field label="Password">
          <SecretInput id="mongo-pass" value={values.password} onChange={(v) => onChange("password", v)} />
        </Field>
      </FieldRow>
      <Field label="SSL / TLS">
        <Select value={values.ssl} onValueChange={(v) => onChange("ssl", v ?? "")}>
          <SelectTrigger className="bg-muted/40 border-border/60 focus:ring-[var(--conn-accent)]/20">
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
    <div className="space-y-4">
      <FieldRow>
        <Field label="Token Name / Label">
          <Input value={values.name} onChange={(e) => onChange("name", e.target.value)} placeholder="Production API Token" className="bg-muted/40 border-border/60 focus-visible:border-[var(--conn-accent)] focus-visible:ring-[var(--conn-accent)]/20" />
        </Field>
        <Field label="Header Name">
          <Input value={values.headerName} onChange={(e) => onChange("headerName", e.target.value)} placeholder="Authorization" className="font-mono text-sm bg-muted/40 border-border/60 focus-visible:border-[var(--conn-accent)] focus-visible:ring-[var(--conn-accent)]/20" />
        </Field>
      </FieldRow>
      <Field label="Token Value" full>
        <SecretInput id="bearer-token" value={values.token} onChange={(v) => onChange("token", v)} placeholder="eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9..." />
      </Field>
      <FieldRow>
        <Field label="Base URL">
          <Input value={values.baseUrl} onChange={(e) => onChange("baseUrl", e.target.value)} placeholder="https://api.example.com/v1" className="font-mono text-sm bg-muted/40 border-border/60 focus-visible:border-[var(--conn-accent)] focus-visible:ring-[var(--conn-accent)]/20" />
        </Field>
        <Field label="Prefix">
          <Input value={values.prefix} onChange={(e) => onChange("prefix", e.target.value)} placeholder="Bearer" className="font-mono text-sm bg-muted/40 border-border/60 focus-visible:border-[var(--conn-accent)] focus-visible:ring-[var(--conn-accent)]/20" />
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
    <div className="space-y-4">
      <Field label="Service Account Key (JSON)" full>
        <Textarea
          value={values.serviceAccountJson}
          onChange={(e) => applyKey(e.target.value)}
          placeholder={'{\n  "type": "service_account",\n  "client_email": "...@....iam.gserviceaccount.com",\n  "private_key": "-----BEGIN PRIVATE KEY-----\\n..."\n}'}
          rows={6}
          className="font-mono text-xs bg-muted/40 border-border/60 focus-visible:border-[var(--conn-accent)] focus-visible:ring-[var(--conn-accent)]/20"
        />
        <p className="mt-1.5 text-xs text-muted-foreground">
          Google Cloud Console → IAM &amp; Admin → Service Accounts → Keys → Add key (JSON). Enable
          the Drive API and the Sheets API on the same project. The key is stored in the vault and
          never sent back to the browser.
        </p>
      </Field>
      {values.clientEmail && (
        <div className="rounded-md border border-border/60 bg-muted/30 p-3">
          <p className="text-xs text-muted-foreground">
            Share each spreadsheet or folder with this address (Viewer is enough) — until you do,
            the connection works but sees nothing:
          </p>
          <p className="mt-1 font-mono text-xs break-all text-foreground">{values.clientEmail}</p>
        </div>
      )}
      <FieldRow>
        <Field label="Project ID">
          <Input value={values.projectId} onChange={(e) => onChange("projectId", e.target.value)} placeholder="ibrahim-analytics" className="font-mono text-sm bg-muted/40 border-border/60 focus-visible:border-[var(--conn-accent)] focus-visible:ring-[var(--conn-accent)]/20" />
        </Field>
        <Field label="Default Folder ID (optional)">
          <Input value={values.folderId} onChange={(e) => onChange("folderId", e.target.value)} placeholder="1AbC_dEfGh…" className="font-mono text-sm bg-muted/40 border-border/60 focus-visible:border-[var(--conn-accent)] focus-visible:ring-[var(--conn-accent)]/20" />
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
    <div className="space-y-4">
      {r2 && (
        <Field label="Cloudflare Account ID" full>
          <Input value={values.accountId} onChange={(e) => onChange("accountId", e.target.value)} placeholder="0123456789abcdef0123456789abcdef" className="font-mono text-sm bg-muted/40 border-border/60 focus-visible:border-[var(--conn-accent)] focus-visible:ring-[var(--conn-accent)]/20" />
        </Field>
      )}
      <FieldRow>
        <Field label="Bucket">
          <Input value={values.bucket} onChange={(e) => onChange("bucket", e.target.value)} placeholder="analytics-lake" className="font-mono text-sm bg-muted/40 border-border/60 focus-visible:border-[var(--conn-accent)] focus-visible:ring-[var(--conn-accent)]/20" />
        </Field>
        <Field label="Prefix">
          <Input value={values.prefix} onChange={(e) => onChange("prefix", e.target.value)} placeholder="datasets/" className="font-mono text-sm bg-muted/40 border-border/60 focus-visible:border-[var(--conn-accent)] focus-visible:ring-[var(--conn-accent)]/20" />
        </Field>
      </FieldRow>
      <Field label={minio || r2 ? "Endpoint" : "Endpoint override"} full>
        <Input value={values.endpoint} onChange={(e) => onChange("endpoint", e.target.value)} placeholder={endpointPlaceholder} className="font-mono text-sm bg-muted/40 border-border/60 focus-visible:border-[var(--conn-accent)] focus-visible:ring-[var(--conn-accent)]/20" />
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
          <Input value={values.region} onChange={(e) => onChange("region", e.target.value)} placeholder="us-east-1" className="font-mono text-sm bg-muted/40 border-border/60 focus-visible:border-[var(--conn-accent)] focus-visible:ring-[var(--conn-accent)]/20" />
        </Field>
        <Field label="Path-style URLs">
          <Select value={values.forcePathStyle} onValueChange={(v) => onChange("forcePathStyle", v ?? "")}>
            <SelectTrigger className="bg-muted/40 border-border/60 focus:ring-[var(--conn-accent)]/20">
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
            <SelectTrigger className="bg-muted/40 border-border/60 focus:ring-[var(--conn-accent)]/20">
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
  return (
    <div className="space-y-4">
      <Field label="Project URL" full>
        <Input value={values.projectUrl} onChange={(e) => onChange("projectUrl", e.target.value)} placeholder="https://abcxyz.supabase.co" className="font-mono text-sm bg-muted/40 border-border/60 focus-visible:border-[var(--conn-accent)] focus-visible:ring-[var(--conn-accent)]/20" />
      </Field>
      <FieldRow>
        <Field label="Anon Key">
          <SecretInput id="supabase-anon-key" value={values.anonKey} onChange={(v) => onChange("anonKey", v)} placeholder="eyJhbGciOiJIUzI1NiIs…" />
        </Field>
        <Field label="Service Role Key">
          <SecretInput id="supabase-service-role-key" value={values.serviceRoleKey} onChange={(v) => onChange("serviceRoleKey", v)} placeholder="eyJhbGciOiJIUzI1NiIs…" />
        </Field>
      </FieldRow>
      <Field label="Database URL (optional)" full>
        <SecretInput id="supabase-database-url" value={values.databaseUrl} onChange={(v) => onChange("databaseUrl", v)} placeholder="postgresql://postgres:password@db.project.supabase.co:5432/postgres" />
      </Field>
      <div className="flex items-center gap-2 my-1">
        <div className="flex-1 h-px bg-border/60" />
        <span className="text-xs text-muted-foreground px-2">or fill database fields</span>
        <div className="flex-1 h-px bg-border/60" />
      </div>
      <FieldRow>
        <Field label="Host">
          <Input value={values.host} onChange={(e) => onChange("host", e.target.value)} placeholder="db.abcxyz.supabase.co" className="font-mono text-sm bg-muted/40 border-border/60 focus-visible:border-[var(--conn-accent)] focus-visible:ring-[var(--conn-accent)]/20" />
        </Field>
        <Field label="Port">
          <Input value={values.port} onChange={(e) => onChange("port", e.target.value)} placeholder="5432" type="number" className="font-mono text-sm bg-muted/40 border-border/60 focus-visible:border-[var(--conn-accent)] focus-visible:ring-[var(--conn-accent)]/20" />
        </Field>
      </FieldRow>
      <FieldRow>
        <Field label="Database">
          <Input value={values.database} onChange={(e) => onChange("database", e.target.value)} placeholder="postgres" className="font-mono text-sm bg-muted/40 border-border/60 focus-visible:border-[var(--conn-accent)] focus-visible:ring-[var(--conn-accent)]/20" />
        </Field>
        <Field label="Username">
          <Input value={values.username} onChange={(e) => onChange("username", e.target.value)} placeholder="postgres" className="font-mono text-sm bg-muted/40 border-border/60 focus-visible:border-[var(--conn-accent)] focus-visible:ring-[var(--conn-accent)]/20" />
        </Field>
      </FieldRow>
      <FieldRow>
        <Field label="Password">
          <SecretInput id="supabase-password" value={values.password} onChange={(v) => onChange("password", v)} />
        </Field>
        <Field label="SSL Mode">
          <Select value={values.sslMode} onValueChange={(v) => onChange("sslMode", v ?? "")}>
            <SelectTrigger className="bg-muted/40 border-border/60 focus:ring-[var(--conn-accent)]/20">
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
    </div>
  );
}

function TelegramForm({ values, onChange }: { values: FormValues; onChange: (k: string, v: string) => void }) {
  return (
    <div className="space-y-4">
      <Field label="Bot Token" full>
        <SecretInput id="tg-token" value={values.botToken} onChange={(v) => onChange("botToken", v)} placeholder="1234567890:ABCdefGHIjklMNOpqrsTUVwxyz" />
      </Field>
      <FieldRow>
        <Field label="Chat ID">
          <Input value={values.chatId} onChange={(e) => onChange("chatId", e.target.value)} placeholder="-100123456789" className="font-mono text-sm bg-muted/40 border-border/60 focus-visible:border-[var(--conn-accent)] focus-visible:ring-[var(--conn-accent)]/20" />
        </Field>
        <Field label="Parse Mode">
          <Select value={values.parseMode} onValueChange={(v) => onChange("parseMode", v ?? "")}>
            <SelectTrigger className="bg-muted/40 border-border/60 focus:ring-[var(--conn-accent)]/20">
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
        <Input value={values.webhookUrl} onChange={(e) => onChange("webhookUrl", e.target.value)} placeholder="https://yourserver.com/webhook" className="font-mono text-sm bg-muted/40 border-border/60 focus-visible:border-[var(--conn-accent)] focus-visible:ring-[var(--conn-accent)]/20" />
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
    <div className="space-y-4">
      <FieldRow>
        <Field label="SMTP Host">
          <Input value={values.host} onChange={(e) => onChange("host", e.target.value)} placeholder="smtp.gmail.com" className="font-mono text-sm bg-muted/40 border-border/60 focus-visible:border-[var(--conn-accent)] focus-visible:ring-[var(--conn-accent)]/20" />
        </Field>
        <Field label="Port">
          <Input value={values.port} onChange={(e) => onChange("port", e.target.value)} placeholder="587" type="number" className="font-mono text-sm bg-muted/40 border-border/60 focus-visible:border-[var(--conn-accent)] focus-visible:ring-[var(--conn-accent)]/20" />
        </Field>
      </FieldRow>
      <FieldRow>
        <Field label="Username">
          <Input value={values.username} onChange={(e) => onChange("username", e.target.value)} placeholder="apikey / you@example.com" className="bg-muted/40 border-border/60 focus-visible:border-[var(--conn-accent)] focus-visible:ring-[var(--conn-accent)]/20" />
        </Field>
        <Field label="Password">
          <SecretInput id="smtp-pass" value={values.password} onChange={(v) => onChange("password", v)} />
        </Field>
      </FieldRow>
      <FieldRow>
        <Field label="From Email">
          <Input value={values.fromEmail} onChange={(e) => onChange("fromEmail", e.target.value)} placeholder="alerts@example.com" className="font-mono text-sm bg-muted/40 border-border/60 focus-visible:border-[var(--conn-accent)] focus-visible:ring-[var(--conn-accent)]/20" />
        </Field>
        <Field label="From Name">
          <Input value={values.fromName} onChange={(e) => onChange("fromName", e.target.value)} placeholder="Ibrahim Alerts" className="bg-muted/40 border-border/60 focus-visible:border-[var(--conn-accent)] focus-visible:ring-[var(--conn-accent)]/20" />
        </Field>
      </FieldRow>
      <Field label="Default Recipients (comma-separated)" full>
        <Input value={values.toEmail} onChange={(e) => onChange("toEmail", e.target.value)} placeholder="oncall@example.com, ops@example.com" className="font-mono text-sm bg-muted/40 border-border/60 focus-visible:border-[var(--conn-accent)] focus-visible:ring-[var(--conn-accent)]/20" />
      </Field>
      <FieldRow>
        <Field label="Implicit TLS (port 465)">
          <Select value={values.secure} onValueChange={(v) => onChange("secure", v ?? "")}>
            <SelectTrigger className="bg-muted/40 border-border/60 focus:ring-[var(--conn-accent)]/20">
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
            <SelectTrigger className="bg-muted/40 border-border/60 focus:ring-[var(--conn-accent)]/20">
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
    <div className="space-y-4">
      <Field label="API Key" full>
        <SecretInput id="resend-key" value={values.apiKey} onChange={(v) => onChange("apiKey", v)} placeholder="re_xxxxxxxxxxxxxxxxxxxx" />
      </Field>
      <FieldRow>
        <Field label="From Email (verified domain)">
          <Input value={values.fromEmail} onChange={(e) => onChange("fromEmail", e.target.value)} placeholder="alerts@yourdomain.com" className="font-mono text-sm bg-muted/40 border-border/60 focus-visible:border-[var(--conn-accent)] focus-visible:ring-[var(--conn-accent)]/20" />
        </Field>
        <Field label="From Name">
          <Input value={values.fromName} onChange={(e) => onChange("fromName", e.target.value)} placeholder="Ibrahim Alerts" className="bg-muted/40 border-border/60 focus-visible:border-[var(--conn-accent)] focus-visible:ring-[var(--conn-accent)]/20" />
        </Field>
      </FieldRow>
      <Field label="Default Recipients (comma-separated)" full>
        <Input value={values.toEmail} onChange={(e) => onChange("toEmail", e.target.value)} placeholder="oncall@example.com, ops@example.com" className="font-mono text-sm bg-muted/40 border-border/60 focus-visible:border-[var(--conn-accent)] focus-visible:ring-[var(--conn-accent)]/20" />
      </Field>
      <Field label="Reply-To (optional)" full>
        <Input value={values.replyTo} onChange={(e) => onChange("replyTo", e.target.value)} placeholder="support@yourdomain.com" className="font-mono text-sm bg-muted/40 border-border/60 focus-visible:border-[var(--conn-accent)] focus-visible:ring-[var(--conn-accent)]/20" />
      </Field>
    </div>
  );
}

function SlackForm({ values, onChange }: { values: FormValues; onChange: (k: string, v: string) => void }) {
  return (
    <div className="space-y-4">
      <Field label="Bot Token (preferred — enables threaded replies)" full>
        <SecretInput id="slack-bot" value={values.botToken} onChange={(v) => onChange("botToken", v)} placeholder="xoxb-…" />
      </Field>
      <Field label="Default Channel (with a bot token)" full>
        <Input value={values.channel} onChange={(e) => onChange("channel", e.target.value)} placeholder="C0123456789 or #support" className="font-mono text-sm bg-muted/40 border-border/60 focus-visible:border-[var(--conn-accent)] focus-visible:ring-[var(--conn-accent)]/20" />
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
    <div className="space-y-4">
      <Field label="Access Token (Meta Cloud API)" full>
        <SecretInput id="wa-token" value={values.accessToken} onChange={(v) => onChange("accessToken", v)} placeholder="EAAG…" />
      </Field>
      <FieldRow>
        <Field label="Phone Number ID">
          <SecretInput id="wa-phone-id" value={values.phoneNumberId} onChange={(v) => onChange("phoneNumberId", v)} placeholder="123456789012345" />
        </Field>
        <Field label="Default Recipient (E.164, no +)">
          <Input value={values.toPhone} onChange={(e) => onChange("toPhone", e.target.value)} placeholder="60123456789" className="font-mono text-sm bg-muted/40 border-border/60 focus-visible:border-[var(--conn-accent)] focus-visible:ring-[var(--conn-accent)]/20" />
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
    <div className="space-y-4">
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
    <div className="space-y-4">
      <Field label="Base URL" full>
        <Input value={values.baseUrl} onChange={(e) => onChange("baseUrl", e.target.value)} placeholder="https://fineract.internal:8443" className="font-mono text-sm bg-muted/40 border-border/60 focus-visible:border-[var(--conn-accent)] focus-visible:ring-[var(--conn-accent)]/20" />
      </Field>
      <FieldRow>
        <Field label="Tenant ID">
          <Input value={values.tenantId} onChange={(e) => onChange("tenantId", e.target.value)} placeholder="default" className="font-mono text-sm bg-muted/40 border-border/60 focus-visible:border-[var(--conn-accent)] focus-visible:ring-[var(--conn-accent)]/20" />
        </Field>
        <Field label="API Base Path">
          <Input value={values.apiBasePath} onChange={(e) => onChange("apiBasePath", e.target.value)} placeholder="/fineract-provider/api/v1" className="font-mono text-sm bg-muted/40 border-border/60 focus-visible:border-[var(--conn-accent)] focus-visible:ring-[var(--conn-accent)]/20" />
        </Field>
      </FieldRow>
      <Field label="Auth Mode">
        <Select value={values.authMode || "basic"} onValueChange={(v) => onChange("authMode", v ?? "basic")}>
          <SelectTrigger className="bg-muted/40 border-border/60 focus:ring-[var(--conn-accent)]/20">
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
            <Input value={values.username} onChange={(e) => onChange("username", e.target.value)} placeholder="mifos" className="bg-muted/40 border-border/60 focus-visible:border-[var(--conn-accent)] focus-visible:ring-[var(--conn-accent)]/20" />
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
      <p className="text-xs text-muted-foreground">
        Used by the Apache Fineract app to deliver queued <code>stream_events</code>. Private or loopback
        hosts need an egress allowlist entry. Delivery errors show up on each event&apos;s <code>error</code> column.
      </p>
    </div>
  );
}

function ConnectorForm({ type, values, onChange }: { type: ConnectorType; values: FormValues; onChange: (k: string, v: string) => void }) {
  switch (type) {
    case "elasticsearch": return <ElasticsearchForm values={values} onChange={onChange} />;
    case "postgresql": return <PostgreSQLForm values={values} onChange={onChange} />;
    case "mysql": return <MySQLForm values={values} onChange={onChange} />;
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

  const handleTest = async () => {
    if (!primaryFilled(type, values)) {
      setTest("error");
      setTestMsg("Fill in the required connection fields first.");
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
    <div className="max-w-2xl mx-auto px-8 py-7">
      {/* Editor header */}
      <div className="flex items-center gap-4 mb-7">
        <div
          className="flex h-12 w-12 items-center justify-center rounded-xl border"
          style={{ borderColor: `${meta.accent}50`, background: meta.accentDim }}
        >
          {meta.icon}
        </div>
        <div>
          <h2 className="text-lg font-bold">
            {source ? source.name : `New ${meta.name} ${isNotification ? "Channel" : "Source"}`}
          </h2>
          <p className="text-sm text-muted-foreground">{meta.tagline}</p>
        </div>
        <div className="ml-auto">
          {source && source.status === "connected" && (
            <Badge variant="outline" className="gap-1.5 border-emerald-500/40 text-emerald-500 bg-emerald-500/5">
              <Wifi className="h-3 w-3" />
              Connected
            </Badge>
          )}
          {source && source.status === "error" && (
            <Badge variant="outline" className="gap-1.5 border-destructive/40 text-destructive bg-destructive/5">
              <WifiOff className="h-3 w-3" />
              Error
            </Badge>
          )}
          {source && source.status === "unknown" && (
            <Badge variant="outline" className="gap-1.5 border-amber-500/40 text-amber-500 bg-amber-500/5">
              <AlertCircle className="h-3 w-3" />
              Untested
            </Badge>
          )}
          {!source && (
            <Badge variant="outline" className="gap-1.5 text-muted-foreground">
              <AlertCircle className="h-3 w-3" />
              Not saved
            </Badge>
          )}
        </div>
      </div>

      {/* Divider */}
      <div
        className="h-px mb-7"
        style={{ background: `linear-gradient(to right, ${meta.accent}30, transparent)` }}
      />

      {/* Connection name */}
      <div className="space-y-1.5 mb-4">
        <Label className="text-xs font-semibold tracking-widest uppercase text-muted-foreground">
          Connection Name
        </Label>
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
          className="font-mono text-sm bg-muted/40 border-border/60 focus-visible:border-[var(--conn-accent)] focus-visible:ring-[var(--conn-accent)]/20"
        />
      </div>

      {/* Form body */}
      <ConnectorForm type={type} values={values} onChange={updateField} />

      {/* Stored secrets (reveal) */}
      {revealable.length > 0 && (
        <div className="mt-5 space-y-2">
          <Label className="text-xs font-semibold tracking-widest uppercase text-muted-foreground">
            Stored Secrets
          </Label>
          <div className="flex flex-wrap gap-2">
            {revealable.map(([key, v]) => (
              <Button
                key={key}
                variant="outline"
                size="sm"
                className="gap-1.5 font-mono text-xs"
                onClick={() => handleReveal(key, v.secretId!)}
              >
                <Eye className="h-3 w-3" />
                Reveal {key}
              </Button>
            ))}
          </div>
        </div>
      )}

      {/* Send a real test message — notification channels, saved sources only */}
      {isNotification && source && (
        <div className="mt-6 rounded-lg border border-border/60 bg-muted/20 px-4 py-4 space-y-3">
          <div>
            <p className="text-sm font-semibold">Send test message</p>
            <p className="text-xs text-muted-foreground mt-0.5">
              Delivers a real message through the stored credentials.
            </p>
          </div>
          <div className="flex items-center gap-2 flex-wrap">
            {(type === "email_smtp" || type === "resend") && (
              <Input
                value={sendTo}
                onChange={(e) => setSendTo(e.target.value)}
                placeholder="override recipients (comma-separated, optional)"
                className="flex-1 min-w-[220px] font-mono text-sm bg-muted/40 border-border/60 focus-visible:border-[var(--conn-accent)] focus-visible:ring-[var(--conn-accent)]/20"
              />
            )}
            <Button variant="outline" onClick={handleSendTest} disabled={sending} className="gap-2 border-border/60">
              {sending ? <Loader2 className="h-4 w-4 animate-spin" /> : <Send className="h-4 w-4" />}
              Send Test
            </Button>
          </div>
        </div>
      )}

      {/* Actions */}
      <div className="mt-8 pt-6 border-t border-border/60 flex items-center gap-3 flex-wrap">
        {canTest && (
        <Button
          variant="outline"
          onClick={handleTest}
          disabled={test === "testing"}
          className="gap-2 border-border/60 hover:border-[var(--conn-accent)] hover:text-[var(--conn-accent)] transition-colors"
        >
          {test === "testing" ? (
            <Loader2 className="h-4 w-4 animate-spin" />
          ) : test === "success" ? (
            <CheckCircle2 className="h-4 w-4 text-emerald-500" />
          ) : test === "error" ? (
            <XCircle className="h-4 w-4 text-destructive" />
          ) : (
            <Zap className="h-4 w-4" />
          )}
          {test === "testing"
            ? "Testing..."
            : test === "success"
            ? "Connection OK"
            : test === "error"
            ? "Test Failed"
            : "Test Connection"}
        </Button>
        )}

        <Button
          onClick={handleSave}
          disabled={!canSave}
          className="gap-2 text-white"
          style={{ backgroundColor: meta.accent, borderColor: meta.accent }}
        >
          {saving ? <Loader2 className="h-4 w-4 animate-spin" /> : <Save className="h-4 w-4" />}
          {source ? "Save Changes" : isNotification ? "Create Channel" : "Create Data Source"}
        </Button>

        {onCancel && (
          <Button variant="ghost" onClick={onCancel} className="text-muted-foreground hover:text-foreground">
            Cancel
          </Button>
        )}

        {onDelete && (
          <Button
            variant="ghost"
            size="icon"
            onClick={onDelete}
            disabled={deleting}
            className="ml-auto text-muted-foreground hover:text-destructive"
            title="Delete data source"
          >
            {deleting ? <Loader2 className="h-4 w-4 animate-spin" /> : <Trash2 className="h-4 w-4" />}
          </Button>
        )}
      </div>

      {/* Test status feedback */}
      {test === "success" && (
        <div className="mt-4 flex items-center gap-2.5 text-sm text-emerald-500 bg-emerald-500/8 border border-emerald-500/20 rounded-lg px-4 py-3">
          <CheckCircle2 className="h-4 w-4 shrink-0" />
          <span>{testMsg ?? "Connection established successfully. Your credentials are valid."}</span>
        </div>
      )}
      {test === "error" && (
        <div className="mt-4 flex items-center gap-2.5 text-sm text-destructive bg-destructive/8 border border-destructive/20 rounded-lg px-4 py-3">
          <XCircle className="h-4 w-4 shrink-0" />
          <span>{testMsg ?? "Could not connect. Verify your credentials and network access."}</span>
        </div>
      )}
    </div>
  );
}

// ─── Connector Picker (add new source) ────────────────────────────────────────

function ConnectorPicker({
  category,
  onPick,
}: {
  category: ConnectorCategory;
  onPick: (type: ConnectorType) => void;
}) {
  const options = CONNECTORS.filter((c) => c.category === category);
  return (
    <div className="max-w-2xl mx-auto px-8 py-7">
      <h2 className="text-lg font-bold mb-1">
        {category === "data" ? "Add Data Source" : "Add Notification Channel"}
      </h2>
      <p className="text-sm text-muted-foreground mb-6">
        {category === "data"
          ? "Pick a connector type. You can add as many connections of the same type as you need."
          : "Pick a provider. Each integration keeps its own credentials and can be tested independently."}
      </p>
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        {options.map((conn) => (
          <button
            key={conn.id}
            onClick={() => onPick(conn.id)}
            className="text-left flex items-center gap-3 px-4 py-4 rounded-lg border border-border/50 hover:border-border bg-transparent hover:bg-muted/30 transition-all group"
          >
            <span className="shrink-0">{conn.icon}</span>
            <span className="flex-1 min-w-0">
              <span className="block text-sm font-semibold text-muted-foreground group-hover:text-foreground truncate">
                {conn.name}
              </span>
              <span className="block text-[11px] text-muted-foreground truncate mt-0.5">{conn.tagline}</span>
            </span>
            <ChevronRight className="h-3.5 w-3.5 text-muted-foreground shrink-0" />
          </button>
        ))}
      </div>
    </div>
  );
}

// ─── Main Page ────────────────────────────────────────────────────────────────

type Mode =
  | { kind: "pick" }
  | { kind: "add"; type: ConnectorType }
  | { kind: "edit"; id: string };

/** Connection list + editor for one integration category (data / notification). */
function ConnectionsPanel({ category }: { category: ConnectorCategory }) {
  const query = useDataSources();
  const create = useCreateDataSource();
  const update = useUpdateDataSource();
  const del = useDeleteDataSource();

  // Only sources with a settings form in this category are editable here.
  const dataSources = (query.data?.items ?? []).filter(
    (s) => isFormConnector(s.type) && CONNECTOR_CATEGORY[s.type] === category,
  );

  const [mode, setMode] = useState<Mode>({ kind: "pick" });
  const [initialized, setInitialized] = useState(false);

  // Default to the first source once the list resolves (once only, so an
  // explicit "add new" pick isn't clobbered by a refetch).
  useEffect(() => {
    if (initialized || !query.isSuccess) return;
    if (dataSources[0]) setMode({ kind: "edit", id: dataSources[0].id });
    setInitialized(true);
  }, [initialized, query.isSuccess, dataSources]);

  const activeSource =
    mode.kind === "edit" ? dataSources.find((ds) => ds.id === mode.id) ?? null : null;
  // Source got deleted (or bad id) — fall back to picker
  const effectiveMode: Mode = mode.kind === "edit" && !activeSource ? { kind: "pick" } : mode;
  const activeType: ConnectorType | null =
    effectiveMode.kind === "add"
      ? effectiveMode.type
      : activeSource && isFormConnector(activeSource.type)
        ? activeSource.type
        : null;
  const activeMeta = activeType ? META[activeType] : null;

  const saving = create.isPending || update.isPending;

  const handleSave = async (name: string, values: FormValues) => {
    if (effectiveMode.kind === "add") {
      try {
        const created = await create.mutateAsync(toCreateInput(name, effectiveMode.type, values));
        toast.success(`Created ${created.name}.`);
        setMode({ kind: "edit", id: created.id });
      } catch (err) {
        toast.error(isApiError(err) ? err.message : "Could not create data source.");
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
    if (!window.confirm(`Delete data source "${activeSource.name}"? This cannot be undone.`)) return;
    const id = activeSource.id;
    const remaining = dataSources.filter((ds) => ds.id !== id);
    try {
      await del.mutateAsync(id);
      toast.success("Deleted.");
      setMode(remaining[0] ? { kind: "edit", id: remaining[0].id } : { kind: "pick" });
    } catch (err) {
      toast.error(isApiError(err) ? err.message : "Could not delete data source.");
    }
  };

  return (
    <div
      className="flex flex-col flex-1 min-h-0"
      style={
        {
          "--conn-accent": activeMeta?.accent ?? "var(--primary)",
          "--conn-accent-dim": activeMeta?.accentDim ?? "transparent",
        } as React.CSSProperties
      }
    >
      <QueryState
        isLoading={query.isLoading}
        isError={query.isError}
        error={query.error}
        onRetry={() => query.refetch()}
        className="flex-1"
      >
      <div className="flex flex-1 min-h-0">
        {/* ── Source list ── */}
        <aside className="w-72 shrink-0 border-r border-border/60 overflow-y-auto py-5 px-4 space-y-2">
          <div className="flex items-center justify-between px-2 mb-3">
            <p className="text-[10px] font-bold tracking-[0.18em] uppercase text-muted-foreground">
              Connections
            </p>
            <Button
              variant="ghost"
              size="icon"
              className="h-6 w-6 text-muted-foreground hover:text-foreground"
              title={category === "data" ? "Add data source" : "Add notification channel"}
              onClick={() => setMode({ kind: "pick" })}
            >
              <Plus className="h-3.5 w-3.5" />
            </Button>
          </div>

          {dataSources.length === 0 && (
            <p className="px-2 text-xs text-muted-foreground">
              {category === "data"
                ? "No connections yet. Add your first data source."
                : "No channels yet. Add SMTP, Telegram, or Resend."}
            </p>
          )}

          {dataSources.map((ds) => {
            const meta = META[ds.type as ConnectorType];
            const isActive = effectiveMode.kind === "edit" && effectiveMode.id === ds.id;
            return (
              <button
                key={ds.id}
                onClick={() => setMode({ kind: "edit", id: ds.id })}
                className={cn(
                  "w-full text-left flex items-center gap-3 px-3 py-3 rounded-lg border transition-all duration-200 group relative overflow-hidden",
                  isActive
                    ? "border-[var(--conn-active-accent)] bg-[var(--conn-active-dim)]"
                    : "border-border/50 hover:border-border bg-transparent hover:bg-muted/30"
                )}
                style={
                  isActive
                    ? ({
                        "--conn-active-accent": meta.accent,
                        "--conn-active-dim": meta.accentDim,
                        boxShadow: `inset 0 0 0 1px ${meta.accent}40`,
                      } as React.CSSProperties)
                    : {}
                }
              >
                {isActive && (
                  <span
                    className="absolute left-0 top-0 bottom-0 w-0.5 rounded-l-full"
                    style={{ backgroundColor: meta.accent }}
                  />
                )}
                <span className="shrink-0">{meta.icon}</span>
                <span className="flex-1 min-w-0">
                  <span className={cn("block text-sm font-semibold truncate", isActive ? "text-foreground" : "text-muted-foreground group-hover:text-foreground")}>
                    {ds.name}
                  </span>
                  <span className="block text-[11px] text-muted-foreground truncate mt-0.5">
                    {meta.name}
                  </span>
                </span>
                <span className="shrink-0 flex items-center gap-1.5">
                  <span
                    className={cn(
                      "h-1.5 w-1.5 rounded-full",
                      ds.status === "connected"
                        ? "bg-emerald-500 shadow-[0_0_4px_1px_rgba(16,185,129,0.6)]"
                        : "bg-destructive"
                    )}
                  />
                  {isActive && <ChevronRight className="h-3 w-3" style={{ color: meta.accent }} />}
                </span>
              </button>
            );
          })}
        </aside>

        {/* ── Editor / picker ── */}
        <main className="flex-1 overflow-y-auto">
          {effectiveMode.kind === "pick" && (
            <ConnectorPicker category={category} onPick={(type) => setMode({ kind: "add", type })} />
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
        </main>
      </div>
      </QueryState>
    </div>
  );
}

// ─── Main Page (tab shell) ────────────────────────────────────────────────────

const TABS = [
  { id: "sources", label: "Data Sources", title: "Data Sources" },
  { id: "notifications", label: "Integrations", title: "Notification Integrations" },
  { id: "cloud", label: "Cloud", title: "Cloud Accounts" },
  // PLAN_13 S2 — deploy targets, shared secrets and the raw deploy services.
  // Workspace furniture, configured once, so it belongs beside the other
  // credentials rather than on a top-level page beside My Apps.
  { id: "infrastructure", label: "Infrastructure", title: "Deploy Infrastructure" },
  { id: "git", label: "Git", title: "Git Connections" },
  // PLAN_11 R2 §42 — the workspace cosign key builds sign pushed images with
  { id: "signing", label: "Signing", title: "Image Signing" },
  // The platform's own edge rules — NOT Cloudflare's. See CLOUDFLARE.md §8.1.
  { id: "firewall", label: "Edge Firewall", title: "Edge Firewall Rules (platform)" },
  // §22.4 — which private hosts the SERVER may fetch. Inbound rules live on the
  // Edge Firewall tab; this is the outbound side, and they are not the same object.
  { id: "egress", label: "Server Egress", title: "Server Egress Allow-list" },
  // DATADOG_IMPLT_2 O2 — telemetry usage against limits, metric cardinality, drop rules
  { id: "telemetry", label: "Telemetry", title: "Telemetry Usage & Limits" },
  { id: "tokens", label: "API Tokens", title: "API Tokens" },
  { id: "members", label: "Members", title: "Members" },
] as const;

type TabId = (typeof TABS)[number]["id"];

export default function SettingsPage() {
  const [view, setView] = useState<TabId>("sources");
  const active = TABS.find((t) => t.id === view)!;

  // `?tab=cloud` — Cloudflare no longer has its own tab (the credential is a
  // cloud account), so every "connect in Settings" pointer needs to land on the
  // tab that owns it. Read after mount rather than through `useSearchParams`,
  // which would force this page behind a Suspense boundary.
  useEffect(() => {
    const wanted = new URLSearchParams(window.location.search).get("tab") as TabId | null;
    if (wanted && TABS.some((t) => t.id === wanted)) setView(wanted);
  }, []);

  return (
    <div className="flex flex-col h-full">
      {/* ── Header ── */}
      <div className="shrink-0 px-8 pt-8 pb-6 border-b border-border/60">
        <div className="flex items-end justify-between gap-4 flex-wrap">
          <div>
            <p className="text-xs font-bold tracking-[0.2em] uppercase text-muted-foreground mb-1">
              System Configuration
            </p>
            <h1 className="text-2xl font-bold tracking-tight">{active.title}</h1>
          </div>
          <div className="flex items-center gap-1 rounded-lg border border-border/60 p-0.5">
            {TABS.map((tab) => (
              <Button
                key={tab.id}
                variant={view === tab.id ? "secondary" : "ghost"}
                size="sm"
                onClick={() => setView(tab.id)}
              >
                {tab.label}
              </Button>
            ))}
          </div>
        </div>
      </div>

      {view === "sources" && <ConnectionsPanel key="data" category="data" />}
      {view === "notifications" && <ConnectionsPanel key="notification" category="notification" />}
      {view === "cloud" && <CloudAccountsPanel />}
      {view === "infrastructure" && <InfrastructurePanel />}
      {view === "git" && (
        <div className="flex-1 overflow-y-auto">
          <GitConnectionsPanel />
        </div>
      )}
      {view === "egress" && (
        <div className="flex-1 overflow-y-auto">
          <EgressPanel />
        </div>
      )}
      {view === "telemetry" && (
        <div className="flex-1 overflow-y-auto">
          <TelemetryLimitsPanel />
        </div>
      )}
      {view === "signing" && (
        <div className="flex-1 overflow-y-auto">
          <SigningKeyPanel />
        </div>
      )}
      {view === "firewall" && (
        <div className="flex-1 overflow-y-auto">
          <FirewallPanel />
        </div>
      )}
      {view === "tokens" && (
        <div className="flex-1 overflow-y-auto">
          <ApiTokensPanel />
        </div>
      )}
      {view === "members" && (
        <div className="flex-1 overflow-y-auto">
          <MembersPanel />
        </div>
      )}
    </div>
  );
}
