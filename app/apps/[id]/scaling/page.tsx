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
import Link from "next/link";
import {
  ArrowLeft,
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
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { QueryState } from "@/components/api/QueryState";
import { toast } from "@/components/api/toast";
import { AppTabs } from "@/components/apps/AppTabs";
import { ConfirmEnvironmentDialog, needsConfirmation } from "@/components/apps/ConfirmEnvironmentDialog";
import { useAppScaling, useApplication, usePutAppScaling } from "@/hooks/api/useApplications";
import { isApiError } from "@/lib/api";
import type { DrainConfig, ScalingIntent } from "@/lib/api/endpoints/applications";
import { cn } from "@/lib/utils";

export default function ApplicationScalingPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  const appQuery = useApplication(id);
  const [envId, setEnvId] = useState<string | undefined>(undefined);
  const environments = appQuery.data?.environments ?? [];
  const scalingQuery = useAppScaling(id, envId);
  const save = usePutAppScaling();

  const [intent, setIntent] = useState<ScalingIntent | null>(null);
  // PLAN_11 R3 §29 — edited beside scaling, stored on the deployable service
  const [drain, setDrain] = useState<DrainConfig | null>(null);
  const [advanced, setAdvanced] = useState(false);
  const [confirming, setConfirming] = useState(false);

  const server = scalingQuery.data;
  const environment = server?.environment ?? null;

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
  }, [server?.environment.id, server?.appliedAt, server?.instances, server?.autoscale]); // eslint-disable-line react-hooks/exhaustive-deps

  const dirty =
    !!server &&
    !!intent &&
    (intent.instances !== server.instances ||
      intent.autoscale !== server.autoscale ||
      intent.minInstances !== server.minInstances ||
      intent.maxInstances !== server.maxInstances ||
      intent.cpuTargetPct !== server.cpuTargetPct ||
      intent.memoryTargetPct !== server.memoryTargetPct ||
      JSON.stringify(drain) !== JSON.stringify(server.drain));

  const apply = (confirmEnvironment?: string) => {
    if (!intent || !environment) return;
    save.mutate(
      { id, body: { ...intent, drain, environmentId: environment.id, confirmEnvironment } },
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

  const submit = () => {
    if (!environment) return;
    if (needsConfirmation(environment)) setConfirming(true);
    else apply();
  };

  const live = server?.live ?? null;

  return (
    <div className="space-y-6 p-6">
      <Link
        href={`/apps/${id}`}
        className="inline-flex items-center gap-1.5 text-xs text-muted-foreground hover:text-foreground"
      >
        <ArrowLeft className="h-3.5 w-3.5" />
        {appQuery.data?.name ?? "Application"}
      </Link>

      <AppTabs appId={id} />

      <div className="flex flex-wrap items-center gap-2">
        {environments.map((env) => (
          <Button
            key={env.id}
            variant={env.id === (envId ?? environment?.id) ? "default" : "outline"}
            size="sm"
            onClick={() => setEnvId(env.id)}
          >
            {env.name}
          </Button>
        ))}
      </div>

      <QueryState
        isLoading={scalingQuery.isLoading}
        isError={scalingQuery.isError}
        error={scalingQuery.error}
        onRetry={() => scalingQuery.refetch()}
      >
        {intent && environment && (
          <div className="space-y-6">
            <Card>
              <CardHeader>
                <CardTitle className="text-sm">How many copies run</CardTitle>
                <CardDescription>
                  More copies handle more traffic and survive one dying. {environment.name} decides its own.
                </CardDescription>
              </CardHeader>
              <CardContent className="space-y-5">
                <div className="flex flex-wrap items-center gap-6">
                  <div className="space-y-2">
                    <Label className="text-xs">Instances</Label>
                    <div className="flex items-center gap-2">
                      <Button
                        variant="outline"
                        size="icon"
                        disabled={intent.autoscale || intent.instances <= 0}
                        onClick={() => setIntent({ ...intent, instances: Math.max(0, intent.instances - 1) })}
                      >
                        <Minus className="h-3.5 w-3.5" />
                      </Button>
                      <span className="w-12 text-center text-2xl font-semibold tabular-nums">
                        {intent.autoscale ? `${intent.minInstances}–${intent.maxInstances}` : intent.instances}
                      </span>
                      <Button
                        variant="outline"
                        size="icon"
                        disabled={intent.autoscale || intent.instances >= 100}
                        onClick={() => setIntent({ ...intent, instances: Math.min(100, intent.instances + 1) })}
                      >
                        <Plus className="h-3.5 w-3.5" />
                      </Button>
                    </div>
                  </div>

                  <div className="space-y-2">
                    <Label className="text-xs">Running now</Label>
                    <p className="text-sm">
                      {live ? (
                        <span className="tabular-nums">
                          <span className="text-lg font-semibold">{live.readyReplicas ?? 0}</span>
                          <span className="text-muted-foreground"> of {live.replicas ?? 0} ready</span>
                        </span>
                      ) : (
                        <span className="text-xs text-muted-foreground">Not readable from this target</span>
                      )}
                    </p>
                  </div>
                </div>

                <div className="flex flex-wrap items-start justify-between gap-3 rounded-lg border border-border/60 p-3">
                  <div className="space-y-0.5">
                    <p className="text-sm">Add and remove copies automatically</p>
                    <p className="text-xs text-muted-foreground">
                      Traffic decides the count, between a floor and a ceiling you set.
                    </p>
                  </div>
                  <Button
                    variant="outline"
                    size="sm"
                    className={cn(intent.autoscale && "border-emerald-500 text-emerald-500")}
                    onClick={() => setIntent({ ...intent, autoscale: !intent.autoscale })}
                  >
                    {intent.autoscale ? "on" : "off"}
                  </Button>
                </div>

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

                <div className="flex flex-wrap items-center gap-3">
                  <Button disabled={!dirty || save.isPending} onClick={submit}>
                    {save.isPending ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Save className="h-3.5 w-3.5" />}
                    Apply
                  </Button>
                  {server?.appliedAt && (
                    <span className="text-xs text-muted-foreground">
                      last applied {new Date(server.appliedAt).toLocaleString()}
                    </span>
                  )}
                </div>

                {server?.lastError && (
                  <p className="flex items-start gap-1.5 text-xs text-destructive">
                    <TriangleAlert className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                    {server.lastError}
                  </p>
                )}
              </CardContent>
            </Card>

            {/* §3 — the same row, the operator's rendering of it */}
            <Card>
              <CardHeader className="flex-row items-center justify-between gap-3 space-y-0">
                <div>
                  <CardTitle className="text-sm">Advanced</CardTitle>
                  <CardDescription>The same settings, in cluster terms</CardDescription>
                </div>
                <Button variant="ghost" size="sm" onClick={() => setAdvanced(!advanced)}>
                  {advanced ? <ChevronUp className="h-3.5 w-3.5" /> : <ChevronDown className="h-3.5 w-3.5" />}
                  {advanced ? "Hide" : "Show"}
                </Button>
              </CardHeader>
              {advanced && (
                <CardContent className="space-y-4">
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

                  <div className="space-y-1 rounded-lg border border-border/60 bg-muted/30 p-3 text-xs">
                    <p className="text-muted-foreground">
                      {intent.autoscale
                        ? "Rendered as a HorizontalPodAutoscaler on the app's Deployment."
                        : "Rendered as a replica count on the app's Deployment. Any autoscaler we created is removed first."}
                    </p>
                    {live?.hpa && (
                      <p className="font-mono">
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
                  <div className="space-y-3 rounded-lg border border-border/60 p-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <p className="text-xs font-medium">Finish in-flight requests before shutting down</p>
                        <p className="text-[11px] text-muted-foreground">
                          Applies to every environment of this application, from the next deploy on.
                        </p>
                      </div>
                      <Button
                        variant="outline"
                        size="xs"
                        className={cn(drain && "border-emerald-500 text-emerald-500")}
                        onClick={() =>
                          setDrain(drain ? null : { gracePeriodSeconds: 30, preStopSleepSeconds: 5 })
                        }
                      >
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
                        <p className="text-[11px] text-muted-foreground">
                          Rendered as <span className="font-mono">terminationGracePeriodSeconds</span> and a{" "}
                          <span className="font-mono">preStop</span> hook on the app&apos;s Deployment.
                        </p>
                      </>
                    )}
                    {!drain && (
                      <p className="text-[11px] text-muted-foreground">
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
                </CardContent>
              )}
            </Card>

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
      <Label className="text-xs">{label}</Label>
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
      {hint && <p className="text-[10px] text-muted-foreground">{hint}</p>}
    </div>
  );
}
