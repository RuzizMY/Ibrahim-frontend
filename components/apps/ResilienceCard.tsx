"use client";

// R2 — would this environment survive losing a server?
//
// Read live from the cluster on every open. Three protections, each a line with
// a dot: copies on separate servers, a dead server's copy replaced in 60s
// instead of 5 minutes, and a disruption budget while two or more copies run.
// Then what is wrong, in sentences, and the one fix that matters — a second
// copy — offered only once the cluster says there is room for it. The fix is
// the ordinary Scaling save; this card scales nothing by itself.

import { useState } from "react";
import { Loader2, ShieldCheck } from "lucide-react";
import { Frame, Notice, StatusDot, confirmAction, confirmEnvironmentAction, type Status } from "@/components/ops";
import { Button } from "@/components/ui/button";
import { toast } from "@/components/api/toast";
import { useAppResilience, usePutAppResilience, usePutAppScaling } from "@/hooks/api/useApplications";
import { isApiError } from "@/lib/api";
import type { AppEnvironment, AppResilience, AppScaling } from "@/lib/api/endpoints/applications";

const findingTone = (s: "error" | "warn" | "info"): Status => (s === "error" ? "error" : s === "warn" ? "warn" : "info");

export function ResilienceCard({
  appId,
  appName,
  environment,
  scaling,
}: {
  appId: string;
  appName: string;
  environment: AppEnvironment;
  /** the stored intent — the fix is that intent with one more copy */
  scaling: AppScaling;
}) {
  const query = useAppResilience(appId, environment.id);
  const putResilience = usePutAppResilience();
  const putScaling = usePutAppScaling();
  const [busy, setBusy] = useState<"fix" | "enabled" | "single" | null>(null);
  const view = query.data;

  const fix = async (r: AppResilience) => {
    if (!r.fix) return;
    const to = r.fix.to;
    const sameNode = r.fix.fits === "same_node";
    const confirmEnvironment = await confirmEnvironmentAction(environment, {
      title: `Run ${to} copies of ${appName} in ${environment.name}?`,
      description: sameNode
        ? `${r.fix.reason}. One more copy also uses its CPU and memory from the cluster.`
        : `One more copy starts${r.fix.fits === "other_node" ? " on another server" : ""} and uses its own CPU and memory. ${
            r.enabled ? "A disruption budget keeps one copy running during node maintenance." : ""
          }`,
      confirmLabel: `Run ${to} copies`,
    });
    if (confirmEnvironment === null) return;
    setBusy("fix");
    putScaling.mutate(
      {
        id: appId,
        body: {
          instances: r.fix.field === "instances" ? to : scaling.instances,
          autoscale: scaling.autoscale,
          minInstances: r.fix.field === "minInstances" ? to : scaling.minInstances,
          maxInstances: r.fix.field === "minInstances" ? Math.max(scaling.maxInstances, to) : scaling.maxInstances,
          cpuTargetPct: scaling.cpuTargetPct,
          memoryTargetPct: scaling.memoryTargetPct,
          environmentId: environment.id,
          confirmEnvironment,
        },
      },
      {
        onSuccess: (res) => (res.applied ? toast.success(res.message) : toast.info(res.message)),
        onError: (err) => toast.error(isApiError(err) ? err.message : "Could not add a copy"),
        onSettled: () => setBusy(null),
      },
    );
  };

  const setEnabled = async (r: AppResilience, enabled: boolean) => {
    const description = enabled
      ? "Copies are spread across servers and a copy on a server that stops answering is replaced after 60 seconds. Every instance is replaced, one at a time."
      : "Copies may all land on one server, and a copy on a dead server waits 5 minutes before it is replaced. Every instance is replaced, one at a time.";
    const title = enabled
      ? `Turn on resilience defaults for ${environment.name}?`
      : `Turn off resilience defaults for ${environment.name}?`;
    const confirmEnvironment =
      r.supported && r.managed
        ? await confirmEnvironmentAction(environment, { title, description, confirmLabel: enabled ? "Turn on" : "Turn off" })
        : undefined;
    if (confirmEnvironment === null) return;
    setBusy("enabled");
    putResilience.mutate(
      { id: appId, body: { environmentId: environment.id, enabled, confirmEnvironment } },
      {
        onSuccess: (res) => toast.success(res.message),
        onError: (err) => toast.error(isApiError(err) ? err.message : "Could not save"),
        onSettled: () => setBusy(null),
      },
    );
  };

  const setSingle = async (singleInstance: boolean) => {
    if (
      singleInstance &&
      !(await confirmAction({
        title: `Mark ${appName} as one copy only?`,
        description: "Ibrahim stops suggesting a second copy. Use this for a scheduler or a migrator that must never run twice.",
        confirmLabel: "Mark one copy only",
      }))
    )
      return;
    setBusy("single");
    putResilience.mutate(
      { id: appId, body: { environmentId: environment.id, singleInstance } },
      {
        onError: (err) => toast.error(isApiError(err) ? err.message : "Could not save"),
        onSettled: () => setBusy(null),
      },
    );
  };

  const checks = (r: AppResilience): Array<{ label: string; on: boolean | null; note: string }> => {
    const copies = r.copies?.floor ?? 0;
    return [
      {
        label: "Copies on separate servers",
        on: copies < 2 ? null : r.nodes.length >= 2,
        note:
          copies < 2
            ? "one copy"
            : r.nodes.length >= 2
              ? `${r.nodes.length} servers`
              : r.nodes.length === 1
                ? `all on ${r.nodes[0]}`
                : "not running",
      },
      {
        label: "Replaced fast when a server dies",
        on: r.template?.fastEviction ?? false,
        note: r.template?.fastEviction ? "after 60s" : "after 5 min",
      },
      {
        label: "Kept running during node maintenance",
        on: copies < 2 ? null : !!r.budget,
        note: copies < 2 ? "needs 2 copies" : r.budget ? (r.budget.ours ? "budget set" : `budget ${r.budget.name}`) : "no budget",
      },
    ];
  };

  return (
    <Frame
      crumbs={[appName, environment.name, "Survives a server failure"]}
      description="Whether this environment keeps answering when one server stops: copies spread across servers, fast replacement, and a disruption budget. Read live from the cluster."
      detail={view?.copies ? `${view.copies.ready} of ${view.copies.desired} ready` : undefined}
      bodyClassName="space-y-3"
    >
      {query.isLoading ? (
        <p className="flex items-center gap-1.5 text-xs text-muted-foreground">
          <Loader2 className="h-3.5 w-3.5 animate-spin" /> Reading the cluster…
        </p>
      ) : query.isError ? (
        <Notice tone="error">
          {isApiError(query.error) ? query.error.message : "The cluster could not be read."}{" "}
          <button className="underline" onClick={() => query.refetch()}>
            Try again
          </button>
        </Notice>
      ) : view && !view.supported ? (
        <p className="text-[13px] text-muted-foreground">{view.reason}</p>
      ) : view ? (
        <>
          <div className="grid gap-2 sm:grid-cols-3">
            {checks(view).map((c) => (
              <div key={c.label} className="flex items-center gap-2 rounded-lg border border-border bg-elev-2 px-3 py-2">
                <StatusDot status={c.on === null ? "info" : c.on ? "ok" : "warn"} />
                <div className="min-w-0">
                  <p className="truncate text-xs text-foreground">{c.label}</p>
                  <p className="text-[11px] text-muted-foreground tabular-nums">{c.note}</p>
                </div>
              </div>
            ))}
          </div>

          {view.findings.map((f) => (
            <Notice key={f.id} tone={findingTone(f.severity)}>
              <p className="font-medium">{f.title}</p>
              <p className="mt-0.5 opacity-90">{f.detail}</p>
            </Notice>
          ))}

          {view.fix && (
            <div className="flex flex-wrap items-center gap-3 rounded-lg border border-border bg-card px-3 py-2.5">
              <ShieldCheck className="h-4 w-4 shrink-0 text-muted-foreground" />
              <p className="min-w-0 flex-1 text-xs text-muted-foreground">{view.fix.reason}.</p>
              <Button
                size="sm"
                className={view.fix.fits === "other_node" ? "cta" : undefined}
                variant={view.fix.fits === "other_node" ? "default" : "outline"}
                disabled={view.fix.fits === "none" || busy !== null}
                onClick={() => fix(view)}
              >
                {busy === "fix" && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                Run {view.fix.to} copies
              </Button>
            </div>
          )}

          <div className="space-y-1.5 border-t border-border pt-3">
            <label className="flex items-start gap-2 text-xs text-foreground">
              <input
                type="checkbox"
                className="mt-0.5"
                checked={view.enabled}
                disabled={busy !== null}
                onChange={(e) => setEnabled(view, e.target.checked)}
              />
              <span>
                Spread copies across servers and replace them fast
                <span className="block text-[11px] text-muted-foreground">
                  Recommended. Written on the next deploy, or now when you change it here.
                </span>
              </span>
            </label>
            <label className="flex items-start gap-2 text-xs text-foreground">
              <input
                type="checkbox"
                className="mt-0.5"
                checked={view.singleInstance}
                disabled={busy !== null}
                onChange={(e) => setSingle(e.target.checked)}
              />
              <span>
                This app must run as exactly one copy
                <span className="block text-[11px] text-muted-foreground">
                  A scheduler or a migrator that would do its work twice. Ibrahim stops suggesting a second copy.
                </span>
              </span>
            </label>
          </div>
        </>
      ) : null}
    </Frame>
  );
}
