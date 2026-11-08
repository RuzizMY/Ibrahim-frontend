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

import { useEffect, useMemo, useRef, useState } from "react";
import { Loader2, RefreshCw, ScrollText } from "lucide-react";
import { EmptyState, Notice, Pill, StatusDot, StatusPill } from "@/components/ops";
import { Button } from "@/components/ui/button";
import { useAppInstanceLogs } from "@/hooks/api/useApplications";
import { useAppContextStore, useAppScope } from "@/lib/app-context";
import { isApiError } from "@/lib/api";
import type { AppEnvironment } from "@/lib/api/endpoints/applications";
import { cn } from "@/lib/utils";

const TAILS = [100, 300, 1000] as const;

export function InstanceLogs({ appId, environments }: { appId: string; environments: AppEnvironment[] }) {
  const production = environments.find((e) => e.slot === "production") ?? environments[0];
  // docs/APPS.md — the environment is the context bar's, both ways
  const environmentId = useAppScope(appId).environmentId ?? production?.id;
  const setEnvironmentId = (v: string) => useAppContextStore.getState().setEnvironment(appId, v);
  const [tailLines, setTailLines] = useState<number>(300);
  const [previous, setPrevious] = useState(false);
  const [follow, setFollow] = useState(true);
  const [pod, setPod] = useState<string | null>(null);

  const query = useAppInstanceLogs(
    appId,
    { environmentId: environmentId ?? production?.id, tailLines, previous },
    // a previous run is finished — there is nothing new to poll for
    { refetchMs: follow && !previous ? 5000 : false },
  );
  const data = query.data;
  const pods = useMemo(() => (data?.available ? data.pods : []), [data]);
  const active = pods.find((p) => p.pod === pod) ?? pods[0] ?? null;

  // keep the newest line in view while following, the way a terminal does
  const pane = useRef<HTMLPreElement>(null);
  useEffect(() => {
    if (follow && pane.current) pane.current.scrollTop = pane.current.scrollHeight;
  }, [active?.logs, follow]);

  return (
    <div className="space-y-2">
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
          <label className="flex cursor-pointer items-center gap-1.5 text-xs text-muted-foreground">
            <input
              type="checkbox"
              className="accent-primary"
              checked={follow}
              disabled={previous}
              onChange={(e) => setFollow(e.target.checked)}
            />
            Follow
          </label>
          <div className="flex overflow-hidden rounded-md border border-border">
            {TAILS.map((n) => (
              <button
                key={n}
                type="button"
                onClick={() => setTailLines(n)}
                className={cn(
                  "px-2 py-1 text-[11px] tabular-nums transition-colors",
                  tailLines === n ? "bg-elev-3 text-foreground" : "text-fg-subtle hover:text-foreground",
                )}
              >
                {n}
              </button>
            ))}
          </div>
          <Button variant="outline" size="xs" disabled={query.isFetching} onClick={() => query.refetch()}>
            {query.isFetching ? <Loader2 className="size-3.5 animate-spin" /> : <RefreshCw className="size-3.5" />}
            Refresh
          </Button>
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

      {data?.available && active && (
        <>
          <div className="flex flex-wrap items-center gap-1.5">
            {pods.map((p) => (
              <button
                key={p.pod}
                type="button"
                onClick={() => setPod(p.pod)}
                title={`${p.phase} · ${p.restarts} restart${p.restarts === 1 ? "" : "s"}`}
                className={cn(
                  "inline-flex items-center gap-1.5 rounded-md border px-2 py-1 text-[11px] transition-colors",
                  p.pod === active.pod
                    ? "border-border-strong bg-elev-3 text-foreground"
                    : "border-border text-fg-subtle hover:text-foreground",
                )}
              >
                <StatusDot status={p.ready ? "ok" : p.restarts > 0 ? "error" : "warn"} />
                {p.pod}
              </button>
            ))}
            {data.truncatedPods > 0 && (
              <span className="text-[11px] text-fg-subtle">+{data.truncatedPods} more not shown</span>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2 text-[11px] text-fg-subtle">
            <StatusPill status={active.ready ? "ok" : "warn"}>{active.ready ? "ready" : active.phase.toLowerCase()}</StatusPill>
            {active.restarts > 0 && (
              <Pill className="px-2 py-0 text-[11px]">
                {active.restarts} restart{active.restarts === 1 ? "" : "s"}
              </Pill>
            )}
            <span>
              {data.namespace} · {active.container ?? "no container"}
            </span>
            {active.restarts > 0 && !previous && (
              <span>— it restarted; tick &quot;Before last restart&quot; to read what it printed before that</span>
            )}
          </div>

          {active.error ? (
            <Notice>
              {previous
                ? active.restarts === 0
                  ? "This instance has not restarted, so there is no earlier run to read. Untick \"Before last restart\"."
                  : `The earlier run is no longer on the node: ${active.error}`
                : `This instance could not be read: ${active.error}`}
            </Notice>
          ) : active.logs.trim().length === 0 ? (
            <EmptyState
              icon={<ScrollText />}
              title="This instance has printed nothing"
              description="The read worked and the output is empty — the application has not written to stdout or stderr."
              className="py-10"
            />
          ) : (
            <pre
              ref={pane}
              className="h-[60vh] overflow-auto rounded-lg border border-border bg-elev-2 p-3 font-mono text-[11px] leading-relaxed whitespace-pre-wrap break-words text-muted-foreground"
            >
              {active.logs}
            </pre>
          )}
        </>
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
