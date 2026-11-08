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
import { useAppScope } from "@/lib/app-context";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { ArrowLeft, ScrollText } from "lucide-react";
import { Eyebrow, Frame, StatusPill, statusTone } from "@/components/ops";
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
import { InstanceLogs } from "@/components/apps/InstanceLogs";
import {
  useAppFailure,
  useAppLogStream,
  useAppLogs,
  useApplication,
} from "@/hooks/api/useApplications";
import { useAuthStore } from "@/lib/auth-store";
import type { AppEnvironment } from "@/lib/api/endpoints/applications";
import { cn } from "@/lib/utils";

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
  const workspace = useAuthStore((st) => st.workspaces.find((w) => w.id === st.activeWorkspaceId) ?? null);
  const logsQuery = useAppLogs(id, query);
  const logs = logsQuery.data;
  // the failure for the attempt being read — "why did this fail" belongs next to
  // the logs, not only on the overview
  const failureRef = deploymentId ?? runId ?? logs?.deploymentId ?? logs?.runId ?? null;
  const failureQuery = useAppFailure(id, failureRef);
  const failure = failureQuery.data?.failure ?? null;

  useAppLogStream(id, logs?.channel ?? null, query, mode === "technical" && !!logs?.live);

  return (
    <div className="p-3 sm:p-4 space-y-4">
      <Link
        href={`/apps/${id}`}
        className="inline-flex items-center gap-1.5 text-xs text-fg-subtle transition-colors hover:text-foreground"
      >
        <ArrowLeft className="size-3.5" />
        {appQuery.data?.name ?? "Application"}
      </Link>

      <AppTabs appId={id} />

      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <Eyebrow>{appQuery.data?.name ?? "application"} · logs</Eyebrow>
          <h1 className="mt-1.5 text-2xl font-semibold tracking-tight">Logs</h1>
          <p className="mt-1 text-[13px] text-muted-foreground">
            {mode === "runtime"
              ? "What the running application has printed"
              : logs?.origin === "pipeline"
                ? "Build output"
                : logs?.origin === "deployment"
                  ? "Deployment output"
                  : "Nothing has run yet"}
          </p>
        </div>
        <LogModeToggle mode={mode} onChange={setMode} />
      </div>

      {failure && (
        <FailureCard appId={id} failure={failure} environments={appQuery.data?.environments} />
      )}

      <Frame
        crumbs={[workspace?.slug ?? "workspace", "apps", appQuery.data?.name ?? "application", `logs · ${mode}`]}
        right={
          mode !== "runtime" ? (
            <>
              <LiveBadge live={!!logs?.live} />
              {logs?.status && (
                <StatusPill status={statusTone(logs.status)} className="w-[74px] justify-center">
                  {logs.status}
                </StatusPill>
              )}
            </>
          ) : undefined
        }
      >
        {mode === "runtime" ? (
          <RuntimeLogs appId={id} environments={appQuery.data?.environments ?? []} />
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
      </Frame>
    </div>
  );
}

/**
 * The `/logs` explorer, pinned to this application. Query bar, field list, facets,
 * histogram and live tail are inherited — this is the driver seam being used as
 * intended (PLAN_7 decision D7), not a second log screen.
 */
function RuntimeLogs({ appId, environments }: { appId: string; environments: AppEnvironment[] }) {
  // Live first: it needs nothing installed. Collected is the searchable one, and
  // it is empty until a collector ships this application's output.
  const [view, setView] = useState<"live" | "collected">("live");
  // docs/APPS.md — collected logs follow the context bar's environment too
  const scoped = useAppScope(appId).environmentId;
  const env = environments.find((e) => e.id === scoped) ?? environments.find((e) => e.slot === "production");
  const envValue = env ? (env.slot === "dev" ? "development" : env.slot) : null;
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-3">
        <div className="flex overflow-hidden rounded-md border border-border">
          {(
            [
              ["live", "Live from instances"],
              ["collected", "Collected · searchable"],
            ] as const
          ).map(([id, label]) => (
            <button
              key={id}
              type="button"
              onClick={() => setView(id)}
              className={cn(
                "px-3 py-1.5 text-xs transition-colors",
                view === id ? "bg-elev-3 text-foreground" : "text-fg-subtle hover:text-foreground",
              )}
            >
              {label}
            </button>
          ))}
        </div>
        <p className="text-[11px] text-fg-subtle">
          {view === "live"
            ? "Read from the cluster right now. A tail, not a history."
            : "Search, facets and history — over what a collector has shipped."}
        </p>
      </div>

      {view === "live" ? (
        <InstanceLogs appId={appId} environments={environments} />
      ) : (
        <div className="space-y-2">
          <div className="h-[65vh] overflow-hidden rounded-lg border border-border">
            <LogsExplorer
              key={envValue ?? "all"}
              scope={[
                { field: "appId", op: "eq", value: appId },
                ...(envValue ? [{ field: "environment", op: "eq" as const, value: envValue }] : []),
              ]}
              scopeLabel={env ? `this application · ${env.name}` : "this application"}
            />
          </div>
          <p className="text-[11px] text-fg-subtle">
            Empty here means no collector is shipping this application&apos;s output — not that it printed
            nothing. Install the agent on the cluster or host it runs on from{" "}
            <Link href="/infrastructure" className="text-primary hover:underline">
              Fleet Agents → Add data
            </Link>
            ; every deploy already stamps this application&apos;s id on the workload, so lines arrive attributed.
          </p>
        </div>
      )}
    </div>
  );
}
