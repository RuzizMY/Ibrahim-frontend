"use client";

// PLAN_6 A3 §15 — application logs: Runtime (what the live app prints) or
// Build & deploy (what the pipeline and the deploy printed; `?mode=technical`).
// The Simple summary was retired from this page — the failure card above the
// console already says what went wrong in sentences.
//
// The page defaults to Runtime. Deep links from the failure card arrive with
// `?mode=technical`, so the build/deploy reading is one URL, not a second page.
//
// Runtime is the PLAN_7 seam: the same telemetry explorer `/logs` runs, pinned to
// this application. Nothing here filters by hand — the deploy path stamps the app
// identity onto the workload (pod label + OTLP resource attributes), so every line
// the process printed already carries `appId`.

import { Suspense, use, useState } from "react";
import { useAppScope } from "@/lib/app-context";
import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { ScrollText } from "lucide-react";
import { StatusPill, statusTone } from "@/components/ops";
import { QueryState } from "@/components/api/QueryState";
import { AppTabs } from "@/components/apps/AppTabs";
import { FailureCard } from "@/components/apps/FailureCard";
import {
  LiveBadge,
  LogModeToggle,
  TechnicalLogView,
  type BuildLogMode,
  type LogMode,
} from "@/components/apps/LogView";
import { AppLogSources, appLogScope, useLinkedLogServices } from "@/components/apps/AppLogSources";
import { LogsExplorer } from "@/components/telemetry/LogsExplorer";
import { InstanceLogs } from "@/components/apps/InstanceLogs";
import {
  useAppFailure,
  useAppLogStream,
  useAppLogs,
  useApplication,
} from "@/hooks/api/useApplications";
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
  const router = useRouter();
  const pathname = usePathname();
  // The URL owns the mode, so a deep link (`?mode=technical` from the failure
  // card) and the toggle are one source. Runtime is the default; the retired
  // `simple` reading lands on build & deploy, which is where its sentences came from.
  const requested = search.get("mode");
  const mode: LogMode = requested === "technical" || requested === "simple" ? "technical" : "runtime";
  const setMode = (next: LogMode) => {
    const q = new URLSearchParams(search.toString());
    q.set("mode", next);
    router.replace(`${pathname}?${q.toString()}`, { scroll: false });
  };

  // Runtime is served by telemetry, not by the build-log API — but the attempt is
  // still resolved underneath it, because the failure card belongs on every reading
  const buildMode: BuildLogMode = "technical";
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

  const statusRight = (
    <>
      <LiveBadge live={!!logs?.live} />
      {logs?.status && (
        <StatusPill status={statusTone(logs.status)} className="w-[74px] justify-center">
          {logs.status}
        </StatusPill>
      )}
    </>
  );

  return (
    <div className="p-3 pt-2 sm:p-4 sm:pt-2 space-y-4">
      <AppTabs appId={id} />

      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">Logs</h1>
          <p className="mt-1 text-[13px] text-muted-foreground">
            {mode === "runtime"
              ? "What the running application has printed"
              : logs?.origin === "pipeline"
                ? "What the build printed"
                : logs?.origin === "deployment"
                  ? "What the deploy printed"
                  : "Nothing has been built or deployed yet"}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-3">
          {mode === "technical" && statusRight}
          <LogModeToggle mode={mode} onChange={setMode} />
        </div>
      </div>

      {failure && (
        <FailureCard appId={id} failure={failure} environments={appQuery.data?.environments} />
      )}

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
          {/* the console sits on the page — no tray around it */}
          {logs && <TechnicalLogView logs={logs} live={!!logs.live} />}
        </QueryState>
      )}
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
  // this app's id, OR a service linked to it (AppLogSources) — one pinned scope
  const { links } = useLinkedLogServices(appId, env?.id);
  const pinned = appLogScope(appId, envValue, links);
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
          <AppLogSources appId={appId} environment={env ?? null} links={links} />
          <div className="h-[calc(100vh-14rem)] min-h-[560px] overflow-hidden rounded-xl border border-border">
            <LogsExplorer
              key={envValue ?? "all"}
              scope={pinned.scope}
              scopeAnyOf={pinned.anyOf}
              scopeLabel={env ? `this application · ${env.name}` : "this application"}
            />
          </div>
          <p className="text-[11px] text-fg-subtle">
            Still empty after linking? Then no collector is shipping this application&apos;s output — not that
            it printed nothing. Install the agent on the cluster or host it runs on from{" "}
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
