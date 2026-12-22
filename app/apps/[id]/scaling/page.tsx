"use client";

// PLAN_6 A5 §18 + §19 — scaling, in the two renderings of ONE row.
//
// Simple: a stepper for instances and a switch for autoscaling. Advanced: the
// same row's CPU/memory targets, plus a link into the Kubernetes surface that
// already exists. There is no second endpoint and no second stored intent — the
// Advanced fields edit the row the stepper edits.
//
// The card always shows what the CLUSTER is running next to what was ASKED for.
// A stepper reading "3" over a cluster running 1 is worse than no stepper.

import { use, useEffect, useState } from "react";
import { useAppContextStore, useAppScope } from "@/lib/app-context";
import Link from "next/link";
import {
  Boxes,
  ChevronDown,
  ChevronUp,
  Loader2,
  Minus,
  Plus,
  Save,
  Scale,
  TriangleAlert,
} from "lucide-react";
import { FilterChips, Frame, KpiTile, StatusDot, confirmAction } from "@/components/ops";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { QueryState } from "@/components/api/QueryState";
import { toast } from "@/components/api/toast";
import { AppTabs } from "@/components/apps/AppTabs";
import { ConfirmEnvironmentDialog, needsConfirmation } from "@/components/apps/ConfirmEnvironmentDialog";
import { StorageCard, singleNodeDisk } from "@/components/apps/StorageCard";
import { ResilienceCard } from "@/components/apps/ResilienceCard";
import { useAppScaling, useAppStorage, useApplication, usePutAppScaling } from "@/hooks/api/useApplications";
import { isApiError } from "@/lib/api";
import type { DrainConfig, InstanceResources, ScalingIntent } from "@/lib/api/endpoints/applications";
import { cn } from "@/lib/utils";

export default function ApplicationScalingPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  const appQuery = useApplication(id);
  // docs/APPS.md — the environment is the context bar's, both ways
  const envId = useAppScope(id).environmentId;
  const setEnvId = (v: string | undefined) => useAppContextStore.getState().setEnvironment(id, v);
  const environments = appQuery.data?.environments ?? [];
  const scalingQuery = useAppScaling(id, envId);
  const save = usePutAppScaling();

  const [intent, setIntent] = useState<ScalingIntent | null>(null);
  // PLAN_11 R3 §29 — edited beside scaling, stored on the deployable service
  const [drain, setDrain] = useState<DrainConfig | null>(null);
  // what one copy asks the scheduler for — null = not set from here
  const [resources, setResources] = useState<InstanceResources | null>(null);
  const [advanced, setAdvanced] = useState(false);
  const [confirming, setConfirming] = useState(false);

  const server = scalingQuery.data;
  const environment = server?.environment ?? null;
  // docs/APP_STORAGE.md §4 — a single-node disk pins this environment to one copy;
  // the backend refuses more either way, the controls just stop offering it
  const storageQuery = useAppStorage(id, environment?.id);
  const pinningDisk = singleNodeDisk(storageQuery.data);

  // seed the form from the server, and re-seed when the environment changes —
  // never merge, or a stale field from one environment leaks into another
  useEffect(() => {
    if (!server) return;
    setIntent({
      instances: server.instances,
      autoscale: server.autoscale,
      minInstances: server.minInstances,
      maxInstances: server.maxInstances,
      cpuTargetPct: server.cpuTargetPct,
      memoryTargetPct: server.memoryTargetPct,
    });
    setDrain(server.drain);
    setResources(server.resources ?? null);
  }, [server?.environment.id, server?.appliedAt, server?.instances, server?.autoscale, JSON.stringify(server?.resources)]); // eslint-disable-line react-hooks/exhaustive-deps

  const resourcesDirty = !!server && JSON.stringify(resources) !== JSON.stringify(server.resources ?? null);
  const resourcesInvalid =
    !!resources &&
    (resources.cpuMillis < 10 ||
      resources.memoryMb < 16 ||
      (resources.memoryLimitMb !== null && resources.memoryLimitMb < resources.memoryMb));

  const dirty =
    !!server &&
    !!intent &&
    (resourcesDirty ||
      intent.instances !== server.instances ||
      intent.autoscale !== server.autoscale ||
      intent.minInstances !== server.minInstances ||
      intent.maxInstances !== server.maxInstances ||
      intent.cpuTargetPct !== server.cpuTargetPct ||
      intent.memoryTargetPct !== server.memoryTargetPct ||
      JSON.stringify(drain) !== JSON.stringify(server.drain));

  const apply = (confirmEnvironment?: string) => {
    if (!intent || !environment) return;
    save.mutate(
      {
        id,
        body: {
          ...intent,
          drain,
          // sent only when changed: writing it replaces the instances
          ...(resourcesDirty ? { resources } : {}),
          environmentId: environment.id,
          confirmEnvironment,
        },
      },
      {
        onSuccess: (result) => {
          setConfirming(false);
          if (result.applied) toast.success(result.message);
          else toast.info(result.message);
        },
        onError: (err) => toast.error(isApiError(err) ? err.message : "Could not apply the scaling change"),
      },
    );
  };

  const submit = async () => {
    if (!environment || !intent) return;
    if (needsConfirmation(environment)) return setConfirming(true);
    const ok = await confirmAction({
      title: `Change scaling of ${environment.name}?`,
      description: intent.autoscale
        ? `${environment.name} will scale between ${intent.minInstances} and ${intent.maxInstances} instances.`
        : `${environment.name} will run ${intent.instances} instance${intent.instances === 1 ? "" : "s"}.`,
      confirmLabel: "Apply",
    });
    if (ok) apply();
  };

  const live = server?.live ?? null;

  return (
    <div className="@container w-full space-y-5 p-3 pt-2 sm:p-4 sm:pt-2">
      <AppTabs appId={id} />

      {environments.length > 0 && (
        <FilterChips
          className="flex-wrap rounded-lg border border-border bg-card px-2 sm:px-2"
          value={envId ?? environment?.id ?? ""}
          onChange={(v) => setEnvId(v)}
          options={environments.map((env) => ({ value: env.id, label: env.name }))}
        />
      )}

      <QueryState
        isLoading={scalingQuery.isLoading}
        isError={scalingQuery.isError}
        error={scalingQuery.error}
        onRetry={() => scalingQuery.refetch()}
      >
        {intent && environment && (
          <div className="space-y-6">
            <Frame
              crumbs={[appQuery.data?.name ?? "application", environment.name, "Scaling"]}
              bodyClassName="space-y-4"
            >
              <div>
                <p className="text-xs font-medium text-foreground">How many copies run</p>
                <p className="mt-0.5 text-[13px] text-muted-foreground">
                  More copies handle more traffic and survive one dying. {environment.name} decides its own.
                </p>
              </div>
              <div className="grid gap-3 sm:grid-cols-2">
                <div className="space-y-2 rounded-lg border border-border bg-elev-2 p-3.5">
                  <Label className="text-[11px] font-normal text-fg-subtle">Instances</Label>
                  <div className="flex items-center gap-2">
                    <Button
                      variant="outline"
                      size="icon"
                      disabled={intent.autoscale || intent.instances <= 0}
                      onClick={() => setIntent({ ...intent, instances: Math.max(0, intent.instances - 1) })}
                    >
                      <Minus className="h-3.5 w-3.5" />
                    </Button>
                    <span className="min-w-12 text-center text-2xl font-semibold tracking-tight tabular-nums text-foreground">
                      {intent.autoscale ? `${intent.minInstances}–${intent.maxInstances}` : intent.instances}
                    </span>
                    <Button
                      variant="outline"
                      size="icon"
                      disabled={intent.autoscale || intent.instances >= (pinningDisk ? 1 : 100)}
                      onClick={() => setIntent({ ...intent, instances: Math.min(100, intent.instances + 1) })}
                    >
                      <Plus className="h-3.5 w-3.5" />
                    </Button>
                  </div>
                </div>

                <KpiTile
                  label="Running now"
                  status={
                    live
                      ? (live.readyReplicas ?? 0) >= (live.replicas ?? 0) && (live.replicas ?? 0) > 0
                        ? "ok"
                        : "warn"
                      : "neutral"
                  }
                  value={live ? (live.readyReplicas ?? 0) : "—"}
                  unit={live ? `of ${live.replicas ?? 0} ready` : undefined}
                  hint={live ? undefined : "Not readable from this target"}
                />
              </div>

              <div className="flex flex-wrap items-start justify-between gap-3 rounded-lg border border-border bg-elev-2 p-3.5">
                <div className="space-y-0.5">
                  <p className="text-[13px] text-foreground">Add and remove copies automatically</p>
                  <p className="text-[11px] text-fg-subtle">
                    Traffic decides the count, between a floor and a ceiling you set.
                  </p>
                </div>
                <Button
                  variant="outline"
                  size="sm"
                  // turning it OFF stays possible, so a pinned environment can be fixed from here
                  disabled={!!pinningDisk && !intent.autoscale}
                  className={cn("w-16", intent.autoscale ? "text-ok" : "text-muted-foreground")}
                  onClick={() => setIntent({ ...intent, autoscale: !intent.autoscale })}
                >
                  <StatusDot status={intent.autoscale ? "ok" : "neutral"} />
                  {intent.autoscale ? "on" : "off"}
                </Button>
              </div>

              {pinningDisk && (
                <p className="flex items-start gap-1.5 text-[11px] text-fg-subtle">
                  <TriangleAlert className="mt-0.5 h-3 w-3 shrink-0 text-warn" />
                  Instances are fixed at 1 with autoscaling off, because the disk {pinningDisk.name} can only be attached
                  to one copy at a time. Make it a shared disk to run more.
                </p>
              )}

              {intent.autoscale && (
                <div className="flex flex-wrap items-end gap-3">
                  <NumberField
                    label="Minimum"
                    value={intent.minInstances}
                    min={1}
                    onChange={(v) => setIntent({ ...intent, minInstances: v })}
                  />
                  <NumberField
                    label="Maximum"
                    value={intent.maxInstances}
                    min={1}
                    onChange={(v) => setIntent({ ...intent, maxInstances: v })}
                  />
                  <NumberField
                    label="Target CPU %"
                    value={intent.cpuTargetPct}
                    min={1}
                    max={100}
                    onChange={(v) => setIntent({ ...intent, cpuTargetPct: v })}
                  />
                </div>
              )}

              {/* without a request the scheduler treats a copy as needing nothing,
                  so it cannot tell a small machine from a large one */}
              <div className="space-y-3 rounded-lg border border-border bg-elev-2 p-3.5">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="space-y-0.5">
                    <p className="text-[13px] text-foreground">How much machine each copy needs</p>
                    <p className="max-w-xl text-[11px] text-fg-subtle">
                      The cluster places a copy only on a machine with this much free, so small and large
                      machines are filled by size. Kubernetes targets only.
                    </p>
                  </div>
                  <Button
                    variant="outline"
                    size="sm"
                    className={cn("w-16", resources ? "text-ok" : "text-muted-foreground")}
                    onClick={() =>
                      setResources(resources ? null : { cpuMillis: 250, memoryMb: 256, memoryLimitMb: null })
                    }
                  >
                    <StatusDot status={resources ? "ok" : "neutral"} />
                    {resources ? "set" : "off"}
                  </Button>
                </div>
                {resources && (
                  <div className="flex flex-wrap items-start gap-3">
                    <NumberField
                      label="CPU (millicores)"
                      value={resources.cpuMillis}
                      min={10}
                      hint="1000 = one core"
                      onChange={(v) => setResources({ ...resources, cpuMillis: v })}
                    />
                    <NumberField
                      label="Memory (MB)"
                      value={resources.memoryMb}
                      min={16}
                      onChange={(v) => setResources({ ...resources, memoryMb: v })}
                    />
                    <NumberField
                      label="Memory limit (MB)"
                      value={resources.memoryLimitMb ?? 0}
                      min={0}
                      hint="0 = no limit. Above it the copy is restarted"
                      onChange={(v) => setResources({ ...resources, memoryLimitMb: v === 0 ? null : v })}
                    />
                  </div>
                )}
                {resources && resources.memoryLimitMb !== null && resources.memoryLimitMb < resources.memoryMb && (
                  <p className="text-[11px] text-error">The memory limit must be at least the memory request.</p>
                )}
                <p className="tabular-nums text-[11px] text-fg-subtle">
                  {live?.resources
                    ? live.resources.cpuRequest || live.resources.memoryRequest
                      ? `On the cluster now: ${live.resources.cpuRequest ?? "no"} CPU · ${live.resources.memoryRequest ?? "no"} memory${
                          live.resources.memoryLimit ? ` · limit ${live.resources.memoryLimit}` : ""
                        }`
                      : "On the cluster now: no request set"
                    : "Not readable from this target"}
                  {resourcesDirty && " · Applying replaces the copies one at a time."}
                </p>
                {intent.autoscale && !resources && !live?.resources?.cpuRequest && (
                  <p className="text-[11px] text-warn">
                    Autoscaling on CPU % needs a CPU request to measure against. Without one it does nothing.
                  </p>
                )}
              </div>

              <div className="flex flex-wrap items-center gap-3">
                <Button disabled={!dirty || resourcesInvalid || save.isPending} onClick={() => void submit()}>
                  {save.isPending ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Save className="h-3.5 w-3.5" />}
                  Apply
                </Button>
                {server?.appliedAt && (
                  <span className="tabular-nums text-[11px] text-fg-subtle">
                    last applied {new Date(server.appliedAt).toLocaleString()}
                  </span>
                )}
              </div>

              {server?.lastError && (
                <p className="flex items-start gap-1.5 rounded-md bg-error/12 px-2.5 py-2 text-xs text-error">
                  <TriangleAlert className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                  {server.lastError}
                </p>
              )}
            </Frame>

            {server && (
              <ResilienceCard
                appId={id}
                appName={appQuery.data?.name ?? "application"}
                environment={environment}
                scaling={server}
              />
            )}

            <StorageCard appId={id} appName={appQuery.data?.name ?? "application"} environment={environment} />

            {/* §3 — the same row, the operator's rendering of it */}
            <Frame
              crumbs={[appQuery.data?.name ?? "application", environment.name, "Advanced"]}
              right={
                <Button variant="ghost" size="xs" onClick={() => setAdvanced(!advanced)}>
                  {advanced ? <ChevronUp className="h-3.5 w-3.5" /> : <ChevronDown className="h-3.5 w-3.5" />}
                  {advanced ? "Hide" : "Show"}
                </Button>
              }
              bodyClassName="space-y-4"
            >
              <div>
                <p className="text-xs font-medium text-foreground">Advanced</p>
                <p className="mt-0.5 text-[13px] text-muted-foreground">The same settings, in cluster terms</p>
              </div>
              {advanced && (
                <>
                  <div className="flex flex-wrap items-end gap-3">
                    <NumberField
                      label="Target CPU %"
                      value={intent.cpuTargetPct}
                      min={1}
                      max={100}
                      onChange={(v) => setIntent({ ...intent, cpuTargetPct: v })}
                    />
                    <NumberField
                      label="Target memory %"
                      value={intent.memoryTargetPct ?? 0}
                      min={0}
                      max={100}
                      hint="0 removes the memory metric"
                      onChange={(v) => setIntent({ ...intent, memoryTargetPct: v === 0 ? null : v })}
                    />
                  </div>

                  <div className="space-y-1 rounded-lg border border-border bg-elev-2 p-3.5 text-xs">
                    <p className="text-muted-foreground">
                      {intent.autoscale
                        ? "Rendered as a HorizontalPodAutoscaler on the app's Deployment."
                        : "Rendered as a replica count on the app's Deployment. Any autoscaler we created is removed first."}
                    </p>
                    {live?.hpa && (
                      <p className="tabular-nums text-[11px] text-foreground">
                        hpa: min={live.hpa.min} max={live.hpa.max} current={live.hpa.current ?? "—"} desired=
                        {live.hpa.desired ?? "—"}
                        {live.hpa.cpuTargetPct !== null ? ` cpu=${live.hpa.cpuTargetPct}%` : ""}
                      </p>
                    )}
                  </div>

                  {/* PLAN_11 R3 §29 — the reason a rolling deploy drops requests
                      without it: Kubernetes removes the pod from the Service and
                      sends SIGTERM at the same moment, and those two propagate at
                      different speeds. */}
                  <div className="space-y-3 rounded-lg border border-border bg-elev-2 p-3.5">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <p className="text-xs font-medium text-foreground">Finish in-flight requests before shutting down</p>
                        <p className="text-[11px] text-fg-subtle">
                          Applies to every environment of this application, from the next deploy on.
                        </p>
                      </div>
                      <Button
                        variant="outline"
                        size="xs"
                        className={cn("w-14", drain ? "text-ok" : "text-muted-foreground")}
                        onClick={() =>
                          setDrain(drain ? null : { gracePeriodSeconds: 30, preStopSleepSeconds: 5 })
                        }
                      >
                        <StatusDot status={drain ? "ok" : "neutral"} />
                        {drain ? "on" : "off"}
                      </Button>
                    </div>
                    {drain && (
                      <>
                        <div className="flex flex-wrap items-end gap-3">
                          <NumberField
                            label="Wait before stopping (s)"
                            value={drain.preStopSleepSeconds}
                            min={0}
                            max={300}
                            hint="the pod does nothing while it leaves the load balancer"
                            onChange={(v) => setDrain({ ...drain, preStopSleepSeconds: v })}
                          />
                          <NumberField
                            label="Then allow (s)"
                            value={drain.gracePeriodSeconds}
                            min={0}
                            max={3600}
                            hint="before it is killed outright"
                            onChange={(v) => setDrain({ ...drain, gracePeriodSeconds: v })}
                          />
                        </div>
                        <p className="text-[11px] text-fg-subtle">
                          Rendered as <span>terminationGracePeriodSeconds</span> and a{" "}
                          <span>preStop</span> hook on the app&apos;s Deployment.
                        </p>
                      </>
                    )}
                    {!drain && (
                      <p className="text-[11px] text-fg-subtle">
                        Off means the cluster&apos;s own defaults, which cut requests off mid-response during a
                        rolling deploy.
                      </p>
                    )}
                  </div>

                  <div className="flex flex-wrap gap-2">
                    <Button variant="outline" size="sm" render={<Link href="/kubernetes" />}>
                      <Boxes className="h-3.5 w-3.5" />
                      Open in Kubernetes
                    </Button>
                    <Button variant="outline" size="sm" render={<Link href={`/apps/${id}/environment`} />}>
                      <Scale className="h-3.5 w-3.5" />
                      Where &amp; how it runs
                    </Button>
                  </div>
                </>
              )}
            </Frame>

            <ConfirmEnvironmentDialog
              environment={environment}
              open={confirming}
              pending={save.isPending}
              title={`Change ${environment.name}?`}
              description={
                intent.autoscale
                  ? `Production will scale between ${intent.minInstances} and ${intent.maxInstances} instances.`
                  : `Production will run ${intent.instances} instance${intent.instances === 1 ? "" : "s"}.`
              }
              confirmLabel="Apply to production"
              onConfirm={(typed) => apply(typed)}
              onOpenChange={setConfirming}
            />
          </div>
        )}
      </QueryState>
    </div>
  );
}

function NumberField({
  label,
  value,
  min,
  max,
  hint,
  onChange,
}: {
  label: string;
  value: number;
  min?: number;
  max?: number;
  hint?: string;
  onChange: (value: number) => void;
}) {
  return (
    <div className="space-y-1.5">
      <Label className="text-[11px] font-normal text-fg-subtle">{label}</Label>
      <Input
        type="number"
        value={value}
        min={min}
        max={max}
        className="w-28 text-xs tabular-nums"
        onChange={(e) => {
          const next = Number(e.target.value);
          if (Number.isFinite(next)) onChange(next);
        }}
      />
      {hint && <p className="max-w-40 text-[11px] text-fg-subtle">{hint}</p>}
    </div>
  );
}
