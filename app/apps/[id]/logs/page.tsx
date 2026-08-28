"use client";

// PLAN_6 A3 §15 — application logs: Simple, Technical or Runtime.
//
// The page defaults to Simple: the whole point of A3 is that a beginner reads
// sentences first and a stack trace only when they ask for one. Deep links from
// the failure card arrive with `?mode=technical`, so the operator path is one
// URL, not a second page.
//
// Runtime is the PLAN_7 seam: the same telemetry explorer `/logs` runs, pinned to
// this application. Nothing here filters by hand — the deploy path stamps the app
// identity onto the workload (pod label + OTLP resource attributes), so every line
// the process printed already carries `appId`.

import { Suspense, use, useEffect, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { ArrowLeft, ScrollText } from "lucide-react";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { QueryState } from "@/components/api/QueryState";
import { AppTabs } from "@/components/apps/AppTabs";
import { FailureCard } from "@/components/apps/FailureCard";
import {
  LiveBadge,
  LogModeToggle,
  SimpleLogView,
  TechnicalLogView,
  type BuildLogMode,
  type LogMode,
} from "@/components/apps/LogView";
import { LogsExplorer } from "@/components/telemetry/LogsExplorer";
import {
  useAppFailure,
  useAppLogStream,
  useAppLogs,
  useApplication,
} from "@/hooks/api/useApplications";

export default function ApplicationLogsPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  return (
    <Suspense fallback={null}>
      <LogsContent id={id} />
    </Suspense>
  );
}

function LogsContent({ id }: { id: string }) {
  const search = useSearchParams();
  const deploymentId = search.get("deploymentId") ?? undefined;
  const runId = search.get("runId") ?? undefined;
  const initialMode = search.get("mode");
  const [mode, setMode] = useState<LogMode>(
    initialMode === "technical" || initialMode === "runtime" ? initialMode : "simple",
  );

  // the URL owns the initial mode; deep links from the failure card land in
  // Technical without the user toggling
  useEffect(() => {
    const requested = search.get("mode");
    if (requested === "technical" || requested === "simple" || requested === "runtime") setMode(requested);
  }, [search]);

  // Runtime is served by telemetry, not by the build-log API — but the attempt is
  // still resolved underneath it, because the failure card belongs on every reading
  const buildMode: BuildLogMode = mode === "runtime" ? "technical" : mode;
  const query = { mode: buildMode, deploymentId, runId, limit: 2000 };
  const appQuery = useApplication(id);
  const logsQuery = useAppLogs(id, query);
  const logs = logsQuery.data;
  // the failure for the attempt being read — "why did this fail" belongs next to
  // the logs, not only on the overview
  const failureRef = deploymentId ?? runId ?? logs?.deploymentId ?? logs?.runId ?? null;
  const failureQuery = useAppFailure(id, failureRef);
  const failure = failureQuery.data?.failure ?? null;

  useAppLogStream(id, logs?.channel ?? null, query, mode === "technical" && !!logs?.live);

  return (
    <div className="p-6 space-y-6">
      <Link
        href={`/apps/${id}`}
        className="inline-flex items-center gap-1.5 text-xs text-muted-foreground hover:text-foreground"
      >
        <ArrowLeft className="h-3.5 w-3.5" />
        {appQuery.data?.name ?? "Application"}
      </Link>

      <AppTabs appId={id} />

      {failure && (
        <FailureCard appId={id} failure={failure} environments={appQuery.data?.environments} />
      )}

      <Card>
        <CardHeader className="flex-row flex-wrap items-center justify-between gap-3 space-y-0">
          <div className="space-y-1">
            <CardTitle className="text-sm">Logs</CardTitle>
            <CardDescription>
              {mode === "runtime"
                ? "What the running application has printed"
                : logs?.origin === "pipeline"
                  ? "Build output"
                  : logs?.origin === "deployment"
                    ? "Deployment output"
                    : "Nothing has run yet"}
            </CardDescription>
          </div>
          <div className="flex flex-wrap items-center gap-3">
            {mode !== "runtime" && <LiveBadge live={!!logs?.live} />}
            {mode !== "runtime" && logs?.status && (
              <Badge variant="outline" className="capitalize">
                {logs.status}
              </Badge>
            )}
            <LogModeToggle mode={mode} onChange={setMode} />
          </div>
        </CardHeader>
        <CardContent>
          {mode === "runtime" ? (
            <RuntimeLogs appId={id} />
          ) : (
          <QueryState
            isLoading={logsQuery.isLoading}
            isError={logsQuery.isError}
            error={logsQuery.error}
            onRetry={() => logsQuery.refetch()}
            isEmpty={!logsQuery.isLoading && !logs?.sourceId}
            emptyIcon={ScrollText}
            emptyTitle="No logs yet"
            emptyText="Deploy this application and its output shows up here."
            className="py-10"
          >
            {logs &&
              (logs.mode === "technical" ? (
                <TechnicalLogView logs={logs} live={!!logs.live} />
              ) : (
                <SimpleLogView logs={logs} />
              ))}
          </QueryState>
          )}
        </CardContent>
      </Card>
    </div>
  );
}

/**
 * The `/logs` explorer, pinned to this application. Query bar, field list, facets,
 * histogram and live tail are inherited — this is the driver seam being used as
 * intended (PLAN_7 decision D7), not a second log screen.
 */
function RuntimeLogs({ appId }: { appId: string }) {
  return (
    <div className="space-y-2">
      <div className="h-[65vh] overflow-hidden rounded-lg border border-border/60">
        <LogsExplorer scope={[{ field: "appId", op: "eq", value: appId }]} scopeLabel="this application" />
      </div>
      <p className="text-xs text-muted-foreground">
        Every deploy stamps this application&apos;s id onto the workload, so these lines arrive
        attributed with nothing to configure. Nothing here yet?{" "}
        <Link href="/infrastructure" className="underline">
          Check the collector on the host
        </Link>{" "}
        it runs on.
      </p>
    </div>
  );
}
