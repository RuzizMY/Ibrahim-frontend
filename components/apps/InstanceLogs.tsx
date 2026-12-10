"use client";

// What the application's instances are printing right now, read straight from
// the cluster.
//
// The collected view next to this one reads the telemetry store, which only
// holds what a collector shipped — on a cluster with no agent it is empty and
// stays empty. This is the tail that works before anything is installed: one
// read per pod, through the deploy target's own credential. It is not a search
// and nothing here is kept; a restarted container's earlier output is behind
// "Before last restart".

import { useMemo, useState } from "react";
import { Loader2, ScrollText } from "lucide-react";
import { EmptyState, Notice, Pill, StatusDot, StatusPill } from "@/components/ops";
import { LogConsole, splitTimestamp } from "@/components/apps/LogConsole";
import { useAppInstanceLogs } from "@/hooks/api/useApplications";
import { useAppContextStore, useAppScope } from "@/lib/app-context";
import { isApiError } from "@/lib/api";
import type { AppEnvironment } from "@/lib/api/endpoints/applications";
import { cn } from "@/lib/utils";

export function InstanceLogs({ appId, environments }: { appId: string; environments: AppEnvironment[] }) {
  const production = environments.find((e) => e.slot === "production") ?? environments[0];
  // docs/APPS.md — the environment is the context bar's, both ways
  const environmentId = useAppScope(appId).environmentId ?? production?.id;
  const setEnvironmentId = (v: string) => useAppContextStore.getState().setEnvironment(appId, v);
  const [tailLines, setTailLines] = useState<number>(300);
  const [previous, setPrevious] = useState(false);
  const [follow, setFollow] = useState(true);

  const query = useAppInstanceLogs(
    appId,
    { environmentId: environmentId ?? production?.id, tailLines, previous },
    // a previous run is finished — there is nothing new to poll for
    { refetchMs: follow && !previous ? 5000 : false },
  );
  const data = query.data;
  const pods = useMemo(() => (data?.available ? data.pods : []), [data]);
  const linesByPod = useMemo(
    () => new Map(pods.map((p) => [p.pod, p.logs.split("\n").filter((l, i, all) => l || i < all.length - 1).map(splitTimestamp)])),
    [pods],
  );

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-2">
        {environments.length > 1 &&
          environments.map((env) => (
            <button
              key={env.id}
              type="button"
              onClick={() => setEnvironmentId(env.id)}
              className={cn(
                "rounded-full border px-2.5 py-0.5 text-xs transition-colors",
                (environmentId ?? production?.id) === env.id
                  ? "border-border-strong bg-elev-3 text-foreground"
                  : "border-border text-fg-subtle hover:text-foreground",
              )}
            >
              {env.name}
            </button>
          ))}
        <div className="ml-auto flex flex-wrap items-center gap-2">
          <label className="flex cursor-pointer items-center gap-1.5 text-xs text-muted-foreground">
            <input
              type="checkbox"
              className="accent-primary"
              checked={previous}
              onChange={(e) => setPrevious(e.target.checked)}
            />
            Before last restart
          </label>
        </div>
      </div>

      {query.isError && (
        <Notice>{isApiError(query.error) ? query.error.message : "Could not read the instances."}</Notice>
      )}

      {data && !data.available && (
        <EmptyState
          icon={<ScrollText />}
          title={
            data.reason === "not_deployed"
              ? "Nothing is running yet"
              : data.reason === "unsupported_target"
                ? "Not available on this target"
                : "The cluster did not answer"
          }
          description={data.message}
          className="py-10"
        />
      )}

      {data?.available && pods.length === 0 && (
        <EmptyState
          icon={<ScrollText />}
          title="No instances found"
          description={`No pod matches the workload ${data.workload} in namespace ${data.namespace}. It may have been scaled to zero, or deployed under another name.`}
          className="py-10"
        />
      )}

      {data?.available &&
        pods.map((p, i) => (
          <LogConsole
            key={p.pod}
            defaultOpen={i === 0}
            title={p.container ?? p.pod}
            meta={
              <>
                <StatusDot status={p.ready ? "ok" : p.restarts > 0 ? "error" : "warn"} />
                <span className="truncate">{p.pod}</span>
                <StatusPill status={p.ready ? "ok" : "warn"}>{p.ready ? "ready" : p.phase.toLowerCase()}</StatusPill>
                {p.restarts > 0 && (
                  <Pill className="px-2 py-0 text-[11px]">
                    {p.restarts} restart{p.restarts === 1 ? "" : "s"}
                  </Pill>
                )}
              </>
            }
            lines={p.error ? [] : (linesByPod.get(p.pod) ?? [])}
            follow={follow && !previous}
            onFollowChange={previous ? undefined : setFollow}
            lineLimit={tailLines}
            onLineLimitChange={setTailLines}
            onRefresh={() => query.refetch()}
            refreshing={query.isFetching}
            downloadName={p.pod}
            empty={
              p.error
                ? previous
                  ? p.restarts === 0
                    ? "This instance has not restarted, so there is no earlier run to read. Untick \"Before last restart\"."
                    : `The earlier run is no longer on the node: ${p.error}`
                  : `This instance could not be read: ${p.error}`
                : "This instance has printed nothing — the read worked and stdout/stderr are empty."
            }
          />
        ))}
      {data?.available && data.truncatedPods > 0 && (
        <p className="text-[11px] text-fg-subtle">+{data.truncatedPods} more instances not shown</p>
      )}

      {query.isLoading && (
        <div className="flex items-center gap-2 py-10 text-xs text-fg-subtle">
          <Loader2 className="size-3.5 animate-spin" />
          Reading the instances…
        </div>
      )}
    </div>
  );
}
