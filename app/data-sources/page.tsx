"use client";

import { useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import {
  Plus,
  Database,
  Server,
  Globe,
  Bell,
  Loader2,
  CheckCircle2,
  XCircle,
  Trash2,
  Zap,
} from "lucide-react";
import {
  Eyebrow,
  FilterChips,
  Frame,
  GlowCard,
  KpiRow,
  KpiTile,
  Meta,
  StatusPill,
  statusTone,
} from "@/components/ops";
import { QueryState } from "@/components/api/QueryState";
import { ExplainWithAssistant } from "@/components/assistant/ExplainWithAssistant";
import { QueryHelpButton } from "@/components/query-help/QueryHelpButton";
import { toast } from "@/components/api/toast";
import {
  useDataSources,
  useDeleteDataSource,
  useTestDataSource,
} from "@/hooks/api/useDataSources";
import { useAuthStore } from "@/lib/auth-store";
import type { Source } from "@/lib/api/endpoints/data-sources";
import type { ConnectorType, SourceStatus } from "@/lib/api/types";
import { isApiError } from "@/lib/api";

// Colour means state only (STYLING.md §1) — the connector type is told by
// its icon and name, not by a hue.
const TYPE_ICON: Partial<Record<ConnectorType, React.ElementType>> = {
  elasticsearch: Database,
  postgresql: Server,
  mysql: Server,
  mariadb: Server,
  cockroachdb: Server,
  timescaledb: Server,
  mssql: Server,
  oracle: Server,
  firebird: Server,
  sql_account: Server,
  mongodb: Database,
  bearer: Globe,
  telegram: Bell,
};

type StatusFilter = "all" | SourceStatus;

const STATUS_FILTERS: { value: StatusFilter; label: string }[] = [
  { value: "all", label: "All" },
  { value: "connected", label: "Connected" },
  { value: "error", label: "Error" },
  { value: "unknown", label: "Untested" },
];

/** Human-readable endpoint pulled from the source config. */
function endpointOf(source: Source): string {
  const c = source.config ?? {};
  const s = (k: string) => (c[k] == null ? "" : String(c[k]));
  switch (source.type) {
    case "elasticsearch":
      return s("url");
    case "postgresql":
    case "mysql":
    case "mariadb":
    case "cockroachdb":
    case "timescaledb":
    case "mssql":
      return [s("host"), s("port")].filter(Boolean).join(":") + (s("database") ? `/${s("database")}` : "");
    case "oracle":
      return [s("host"), s("port")].filter(Boolean).join(":") + (s("serviceName") ? `/${s("serviceName")}` : "");
    // the database is a file path on the server; its name is the part worth showing
    case "firebird":
    case "sql_account":
      return [s("host"), s("port")].filter(Boolean).join(":") + (s("database") ? ` · ${s("database").split(/[\\/]/).pop()}` : "");
    // the host may be blank (derived from the project ref) or a pooler in another region
    case "supabase":
      return s("host") ? [s("host"), s("port")].filter(Boolean).join(":") : s("projectUrl");
    case "mongodb":
      return s("uri") || s("host") || s("database");
    case "bearer":
      return s("baseUrl");
    case "telegram":
      return s("chatId") ? `chat ${s("chatId")}` : "telegram bot";
    default:
      return source.slug;
  }
}

function SourceCard({ source }: { source: Source }) {
  const router = useRouter();
  const test = useTestDataSource();
  const del = useDeleteDataSource();
  const Icon = TYPE_ICON[source.type] ?? Globe;

  const [testResult, setTestResult] = useState<"ok" | "fail" | null>(null);

  const handleTest = async () => {
    setTestResult(null);
    try {
      const res = await test.mutateAsync(source.id);
      setTestResult(res.ok ? "ok" : "fail");
      if (res.ok) toast.success(`${source.name} is reachable.`);
      else toast.error(res.message ?? "Connection failed.", source.name);
    } catch (err) {
      setTestResult("fail");
      toast.error(isApiError(err) ? err.message : "Test failed.", source.name);
    }
  };

  const handleDelete = async () => {
    if (!window.confirm(`Delete data source "${source.name}"? This cannot be undone.`)) return;
    try {
      await del.mutateAsync(source.id);
      toast.success(`Deleted ${source.name}.`);
    } catch (err) {
      toast.error(isApiError(err) ? err.message : "Delete failed.", source.name);
    }
  };

  return (
    <GlowCard className="flex h-full flex-col p-4 [&>div.relative]:flex [&>div.relative]:flex-1 [&>div.relative]:flex-col">
      <div className="flex items-start justify-between gap-3">
        <div className="flex min-w-0 items-center gap-3">
          <div className="flex size-9 shrink-0 items-center justify-center rounded-md border border-border bg-elev-2">
            <Icon className="size-4 text-fg-subtle transition-colors duration-300 group-hover/glow:text-primary" />
          </div>
          <div className="min-w-0">
            <p className="truncate text-sm font-medium text-foreground">{source.name}</p>
            <p className="text-[11px] capitalize text-fg-subtle">{source.type}</p>
          </div>
        </div>
        <StatusPill status={statusTone(source.status)} className="w-[74px] justify-center">
          {source.status}
        </StatusPill>
      </div>

      <div className="mt-4 flex flex-1 flex-col justify-end">
        <div className="truncate rounded-md border border-border bg-elev-2 px-2.5 py-1.5 text-xs tabular-nums text-muted-foreground">
          {endpointOf(source) || "—"}
        </div>
        {source.statusMessage && source.status !== "connected" && (
          <p className="mt-2 truncate text-[11px] text-fg-subtle">{source.statusMessage}</p>
        )}
        <div className="mt-4 flex gap-2">
          <Button
            variant="outline"
            size="sm"
            className="flex-1"
            onClick={handleTest}
            disabled={test.isPending}
          >
            {test.isPending ? (
              <Loader2 className="size-3.5 animate-spin" />
            ) : testResult === "ok" ? (
              <CheckCircle2 className="size-3.5 text-ok" />
            ) : testResult === "fail" ? (
              <XCircle className="size-3.5 text-error" />
            ) : (
              <Zap className="size-3.5" />
            )}
            Test
          </Button>
          <Button
            variant="outline"
            size="sm"
            className="flex-1"
            onClick={() => router.push("/settings")}
          >
            Edit
          </Button>
          {/* How this kind of source is asked — nothing for a connector that takes no query. */}
          <QueryHelpButton type={source.type} context="dataset" iconOnly />
          {/* PLAN_9 N7 — most useful on a connector that is failing: the drawer reads
              its status and config (never its credentials) before answering */}
          <ExplainWithAssistant
            iconOnly
            variant="ghost"
            label="Ask the assistant about this connector"
            scope={{ kind: "datasource", id: source.id, label: source.name }}
            seed={source.status === "connected" ? undefined : "Why is this connector failing?"}
          />
          <Button
            variant="ghost"
            size="icon"
            className="text-fg-subtle hover:text-error"
            onClick={handleDelete}
            disabled={del.isPending}
            title="Delete"
          >
            <Trash2 className="size-4" />
          </Button>
        </div>
      </div>
    </GlowCard>
  );
}

export default function DataSourcesPage() {
  const router = useRouter();
  const query = useDataSources();
  const sources = useMemo(() => query.data?.items ?? [], [query.data]);
  const workspace = useAuthStore((st) => st.workspaces.find((w) => w.id === st.activeWorkspaceId) ?? null);
  const [statusFilter, setStatusFilter] = useState<StatusFilter>("all");

  const counts = useMemo(() => {
    const acc: Record<StatusFilter, number> = { all: sources.length, connected: 0, error: 0, unknown: 0 };
    for (const s of sources) acc[s.status] = (acc[s.status] ?? 0) + 1;
    return acc;
  }, [sources]);
  const types = useMemo(() => new Set(sources.map((s) => s.type)).size, [sources]);

  const visible = statusFilter === "all" ? sources : sources.filter((s) => s.status === statusFilter);

  return (
    <div className="@container mx-auto w-full max-w-7xl space-y-5 p-4 lg:p-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <Eyebrow>platform · connectors</Eyebrow>
          <h1 className="mt-1.5 text-2xl font-semibold tracking-tight">Data Sources</h1>
          <p className="mt-1 text-[13px] text-muted-foreground">
            Manage connections to your databases and APIs.
          </p>
        </div>
        {/* The one brand CTA on this screen. */}
        <Button size="sm" className="cta" onClick={() => router.push("/settings")}>
          <Plus className="size-3.5" />
          Add Data Source
        </Button>
      </div>

      {sources.length > 0 && (
        <KpiRow>
          <KpiTile label="Connections" value={counts.all} hint={`${types} ${types === 1 ? "type" : "types"}`} />
          <KpiTile label="Connected" status="ok" value={counts.connected} unit={`/ ${counts.all}`} />
          <KpiTile label="Failing" status={counts.error > 0 ? "error" : "neutral"} value={counts.error} />
          <KpiTile label="Untested" status="neutral" value={counts.unknown} />
        </KpiRow>
      )}

      <Frame
        crumbs={[workspace?.slug ?? "workspace", "data sources"]}
        right={
          <Meta
            parts={[
              visible.length === sources.length
                ? `${sources.length} connections`
                : `${visible.length} of ${sources.length} shown`,
            ]}
          />
        }
        bodyClassName="space-y-0 p-0 sm:p-0"
      >
        <FilterChips
          className="flex-wrap"
          value={statusFilter}
          onChange={setStatusFilter}
          options={STATUS_FILTERS.map((f) => ({ value: f.value, label: f.label, count: counts[f.value] }))}
        />
        <div className="p-3 sm:p-4">
          <QueryState
            isLoading={query.isLoading}
            isError={query.isError}
            error={query.error}
            isEmpty={visible.length === 0}
            emptyIcon={Database}
            emptyTitle={sources.length === 0 ? "No data sources yet" : "Nothing matches that filter"}
            emptyText={
              sources.length === 0 ? "Connect a database, search cluster, or API to get started." : undefined
            }
            onRetry={() => query.refetch()}
          >
            <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
              {visible.map((source) => (
                <SourceCard key={source.id} source={source} />
              ))}
            </div>
          </QueryState>
        </div>
      </Frame>
    </div>
  );
}
