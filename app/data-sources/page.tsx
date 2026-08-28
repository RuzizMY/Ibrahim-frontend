"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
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
import { QueryState } from "@/components/api/QueryState";
import { ExplainWithAssistant } from "@/components/assistant/ExplainWithAssistant";
import { toast } from "@/components/api/toast";
import {
  useDataSources,
  useDeleteDataSource,
  useTestDataSource,
} from "@/hooks/api/useDataSources";
import type { Source } from "@/lib/api/endpoints/data-sources";
import type { ConnectorType, SourceStatus } from "@/lib/api/types";
import { isApiError } from "@/lib/api";
import { cn } from "@/lib/utils";

const TYPE_ICON: Partial<Record<ConnectorType, { icon: React.ElementType; color: string }>> = {
  elasticsearch: { icon: Database, color: "text-amber-500" },
  postgresql: { icon: Server, color: "text-blue-500" },
  mysql: { icon: Server, color: "text-orange-500" },
  mongodb: { icon: Database, color: "text-emerald-500" },
  bearer: { icon: Globe, color: "text-violet-500" },
  telegram: { icon: Bell, color: "text-sky-500" },
};

const STATUS_STYLE: Record<SourceStatus, string> = {
  connected: "border-emerald-500 text-emerald-500",
  error: "border-destructive text-destructive",
  unknown: "border-amber-500 text-amber-500",
};

/** Human-readable endpoint pulled from the source config. */
function endpointOf(source: Source): string {
  const c = source.config ?? {};
  const s = (k: string) => (c[k] == null ? "" : String(c[k]));
  switch (source.type) {
    case "elasticsearch":
      return s("url");
    case "postgresql":
    case "mysql":
      return [s("host"), s("port")].filter(Boolean).join(":") + (s("database") ? `/${s("database")}` : "");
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
  const meta = TYPE_ICON[source.type] ?? { icon: Globe, color: "text-muted-foreground" };
  const Icon = meta.icon;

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
    <Card className="flex flex-col">
      <CardHeader className="pb-4">
        <div className="flex items-start justify-between">
          <div className="flex items-center gap-2">
            <div className="p-2 bg-muted rounded-md">
              <Icon className={cn("h-5 w-5", meta.color)} />
            </div>
            <div>
              <CardTitle className="text-base">{source.name}</CardTitle>
              <CardDescription className="capitalize">{source.type}</CardDescription>
            </div>
          </div>
          <Badge variant="outline" className={STATUS_STYLE[source.status]}>
            {source.status}
          </Badge>
        </div>
      </CardHeader>
      <CardContent className="flex-1 flex flex-col justify-end">
        <div className="text-xs font-mono text-muted-foreground bg-muted/50 p-2 rounded border border-border truncate">
          {endpointOf(source) || "—"}
        </div>
        {source.statusMessage && source.status !== "connected" && (
          <p className="mt-2 text-xs text-muted-foreground truncate">{source.statusMessage}</p>
        )}
        <div className="flex gap-2 mt-4">
          <Button
            variant="outline"
            size="sm"
            className="flex-1"
            onClick={handleTest}
            disabled={test.isPending}
          >
            {test.isPending ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : testResult === "ok" ? (
              <CheckCircle2 className="h-3.5 w-3.5 text-emerald-500" />
            ) : testResult === "fail" ? (
              <XCircle className="h-3.5 w-3.5 text-destructive" />
            ) : (
              <Zap className="h-3.5 w-3.5" />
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
            className="text-muted-foreground hover:text-destructive"
            onClick={handleDelete}
            disabled={del.isPending}
            title="Delete"
          >
            <Trash2 className="h-4 w-4" />
          </Button>
        </div>
      </CardContent>
    </Card>
  );
}

export default function DataSourcesPage() {
  const router = useRouter();
  const query = useDataSources();
  const sources = query.data?.items ?? [];

  return (
    <div className="p-6 space-y-6">
      <div className="flex items-center justify-between">
        <div className="flex flex-col gap-2">
          <h1 className="text-3xl font-bold tracking-tight">Data Sources</h1>
          <p className="text-muted-foreground">Manage connections to your databases and APIs.</p>
        </div>
        <Button onClick={() => router.push("/settings")}>
          <Plus className="mr-2 h-4 w-4" />
          Add Data Source
        </Button>
      </div>

      <QueryState
        isLoading={query.isLoading}
        isError={query.isError}
        error={query.error}
        isEmpty={sources.length === 0}
        emptyIcon={Database}
        emptyTitle="No data sources yet"
        emptyText="Connect a database, search cluster, or API to get started."
        onRetry={() => query.refetch()}
      >
        <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
          {sources.map((source) => (
            <SourceCard key={source.id} source={source} />
          ))}
        </div>
      </QueryState>
    </div>
  );
}
