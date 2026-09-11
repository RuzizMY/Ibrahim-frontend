"use client";

// PLAN_6 A4 §16 — environment management for someone who does not run DevOps.
//
// One page per application, one tab per environment: the variables it runs with,
// the branch that deploys into it, and the promotion path from the environment
// before it. Everything destructive on production asks for its name first.

import { use, useEffect, useState } from "react";
import Link from "next/link";
import { ArrowLeft, ArrowRightLeft, GitBranch, Loader2, Save, ShieldCheck } from "lucide-react";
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
import { RunPlacement } from "@/components/apps/RunPlacement";
import { TrafficRouterSettings, awsRouterReady } from "@/components/apps/TrafficRouterSettings";
import { EnvVarEditor } from "@/components/apps/EnvVarEditor";
import { PromoteVarsDialog } from "@/components/apps/PromoteVarsDialog";
import {
  useAppVars,
  useApplication,
  useDeployApplication,
  useUpdateAppEnvironment,
  useUpdateApplication,
} from "@/hooks/api/useApplications";
import { useDeployTargets } from "@/hooks/api/useDeployments";
import { isApiError } from "@/lib/api";
import type {
  AppConfig,
  AppEnvironment,
  Application,
  TrafficRouterConfig,
  UpdateEnvironmentInput,
} from "@/lib/api/endpoints/applications";
import { cn } from "@/lib/utils";

export default function ApplicationEnvironmentPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  const appQuery = useApplication(id);
  const [envId, setEnvId] = useState<string | null>(null);
  const [promoting, setPromoting] = useState(false);
  const deployM = useDeployApplication();

  const environments = appQuery.data?.environments ?? [];
  // default to production: it is the environment people come here worried about
  const selectedEnvId = envId ?? (environments.find((e) => e.slot === "production") ?? environments[0])?.id ?? null;
  const environment = environments.find((e) => e.id === selectedEnvId) ?? null;
  const varsQuery = useAppVars(id, selectedEnvId);

  const deploy = () => {
    if (!environment) return;
    deployM.mutate(
      { id, body: { environmentId: environment.id } },
      {
        onSuccess: () => toast.success(`Deploying to ${environment.name}`),
        onError: (err) => toast.error(isApiError(err) ? err.message : "Deploy failed to start"),
      },
    );
  };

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

      <QueryState
        isLoading={appQuery.isLoading}
        isError={appQuery.isError}
        error={appQuery.error}
        onRetry={() => appQuery.refetch()}
      >
        {environments.length > 0 && environment && (
          <div className="space-y-6">
            <div className="flex flex-wrap items-center gap-2">
              {environments.map((env) => (
                <Button
                  key={env.id}
                  variant={env.id === envId ? "default" : "outline"}
                  size="sm"
                  onClick={() => setEnvId(env.id)}
                >
                  {env.name}
                  {env.slot === "production" && <ShieldCheck className="h-3.5 w-3.5" />}
                </Button>
              ))}
            </div>

            <Card>
              <CardHeader className="flex-row items-start justify-between gap-3 space-y-0">
                <div>
                  <CardTitle className="text-sm">Variables and secrets</CardTitle>
                  <CardDescription>
                    Configuration {environment.name} runs with. Secrets are stored in the vault and never shown again.
                  </CardDescription>
                </div>
                <Button
                  variant="outline"
                  size="sm"
                  disabled={environments.length < 2}
                  onClick={() => setPromoting(true)}
                >
                  <ArrowRightLeft className="h-3.5 w-3.5" />
                  Copy from…
                </Button>
              </CardHeader>
              <CardContent>
                <QueryState
                  isLoading={varsQuery.isLoading}
                  isError={varsQuery.isError}
                  error={varsQuery.error}
                  onRetry={() => varsQuery.refetch()}
                  className="py-8"
                >
                  <EnvVarEditor
                    appId={id}
                    environment={environment}
                    vars={varsQuery.data?.items ?? []}
                    pendingRestart={varsQuery.data?.pendingRestart ?? false}
                    onDeploy={deploy}
                    deploying={deployM.isPending}
                  />
                </QueryState>
              </CardContent>
            </Card>

            <EnvironmentSettings
              key={environment.id}
              appId={id}
              application={appQuery.data ?? null}
              environment={environment}
              provisioned={!!appQuery.data?.serviceId}
            />

            <PromoteVarsDialog
              appId={id}
              target={environment}
              environments={environments}
              open={promoting}
              onOpenChange={setPromoting}
            />
          </div>
        )}

        {environments.length === 0 && (
          <p className="py-12 text-center text-sm text-muted-foreground">
            This application has no environments yet.
          </p>
        )}
      </QueryState>
    </div>
  );
}

/**
 * §16 — the deploy rules of one environment: which branch lands here, whether it
 * lands on its own, and whether a human has to say yes first. `requiresApproval`
 * is the gate the A7 "Safe" template consumes; it is set here.
 *
 * One draft, one Save. Nothing on this card writes when it is clicked: a toggle,
 * the target picker and the rollout options all edit a local copy, and the
 * footer's Save sends whatever differs from the server — the environment fields
 * to the environment row, the runtime config to the application row. Discard
 * throws the draft away.
 */
interface RulesDraft {
  branchPattern: string;
  targetId: string | null;
  trafficRouter: TrafficRouterConfig | null;
  autoDeploy: boolean;
  requiresApproval: boolean;
}

const rulesOf = (env: AppEnvironment): RulesDraft => ({
  branchPattern: env.branchPattern,
  targetId: env.targetId,
  trafficRouter: env.trafficRouter ?? null,
  autoDeploy: env.autoDeploy,
  requiresApproval: env.requiresApproval,
});

const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

function EnvironmentSettings({
  appId,
  application,
  environment,
  provisioned,
}: {
  appId: string;
  application: Application | null;
  environment: AppEnvironment;
  provisioned: boolean;
}) {
  const update = useUpdateAppEnvironment();
  const updateApp = useUpdateApplication();
  const targetsQuery = useDeployTargets({ limit: 100 });

  const storedRules = rulesOf(environment);
  const storedConfig = (application?.config ?? {}) as AppConfig;
  const [rules, setRules] = useState<RulesDraft>(storedRules);
  const [config, setConfig] = useState<AppConfig>(storedConfig);
  const saving = update.isPending || updateApp.isPending;

  // re-seed when the server's answer changes under us (a save landed, another
  // tab, a deploy that reconciled the config) — but never while a save is in flight
  useEffect(() => {
    if (!saving) {
      setRules(storedRules);
      setConfig(storedConfig);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [environment.id, application?.id, JSON.stringify(storedRules), JSON.stringify(storedConfig)]);

  // the target the DRAFT names, so the rollout options follow the picker before Save
  const target = (targetsQuery.data?.items ?? []).find((t) => t.id === rules.targetId) ?? null;

  const envBody: UpdateEnvironmentInput = {};
  if (rules.branchPattern !== storedRules.branchPattern) envBody.branchPattern = rules.branchPattern;
  if (rules.targetId !== storedRules.targetId) envBody.targetId = rules.targetId;
  if (!same(rules.trafficRouter, storedRules.trafficRouter)) envBody.trafficRouter = rules.trafficRouter;
  if (rules.autoDeploy !== storedRules.autoDeploy) envBody.autoDeploy = rules.autoDeploy;
  if (rules.requiresApproval !== storedRules.requiresApproval) envBody.requiresApproval = rules.requiresApproval;
  const envDirty = Object.keys(envBody).length > 0;
  const configDirty = !same(config, storedConfig);
  const dirty = envDirty || configDirty;

  const branchEmpty = rules.branchPattern.trim().length === 0;
  const routerIncomplete = rules.trafficRouter?.type === "aws_alb" && !awsRouterReady(rules.trafficRouter);
  const blocked = branchEmpty || routerIncomplete;

  const discard = () => {
    setRules(storedRules);
    setConfig(storedConfig);
  };

  const save = async () => {
    if (!dirty || blocked) return;
    try {
      if (envDirty) {
        await update.mutateAsync({ id: appId, envId: environment.id, body: envBody });
      }
      if (configDirty) {
        await updateApp.mutateAsync({ id: appId, body: { config } });
      }
      toast.success(
        configDirty
          ? `${environment.name} updated — how it runs takes effect on the next deploy`
          : `${environment.name} updated`,
      );
    } catch (err) {
      toast.error(isApiError(err) ? err.message : "Could not save the deploy rules");
    }
  };

  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-sm">Deploy rules</CardTitle>
        <CardDescription>What reaches {environment.name}, and how. Nothing changes until you press Save.</CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        <div className="flex flex-wrap items-end gap-3">
          <div className="space-y-1.5">
            <Label className="text-xs">Branch</Label>
            <div className="flex items-center gap-2">
              <GitBranch className="h-3.5 w-3.5 text-muted-foreground" />
              <Input
                value={rules.branchPattern}
                className="w-48 font-mono text-xs"
                disabled={saving}
                onChange={(e) => setRules({ ...rules, branchPattern: e.target.value })}
              />
            </div>
            {branchEmpty && <p className="text-xs text-destructive">A branch pattern is required.</p>}
          </div>
        </div>

        {/* PLAN_13 S1 — where it runs AND what runs there, the two halves of one
            question. Until the app is provisioned this is the answer the first
            Deploy needs; with no target it fails outright. Once provisioned the
            deploy service holds the target, so the note says so rather than
            letting the picker imply it can move a live deployment. */}
        <Placement
          application={application}
          environment={environment}
          provisioned={provisioned}
          value={{ targetId: rules.targetId, config }}
          onChange={(next) => {
            if (next.targetId !== rules.targetId) setRules({ ...rules, targetId: next.targetId });
            setConfig(next.config);
          }}
          busy={saving}
        />

        <TrafficRouterSettings
          environment={environment}
          targetType={target?.type ?? null}
          busy={saving}
          value={rules.trafficRouter}
          onChange={(trafficRouter) => setRules({ ...rules, trafficRouter })}
        />

        <Toggle
          label="Deploy automatically on push"
          hint={`Every push to ${rules.branchPattern || "the branch"} builds and deploys into ${environment.name}.`}
          value={rules.autoDeploy}
          disabled={saving}
          onChange={(v) => setRules({ ...rules, autoDeploy: v })}
        />
        <Toggle
          label="Require approval before deploying"
          hint="A deploy waits until someone approves it. Use this on the environment your users see."
          value={rules.requiresApproval}
          disabled={saving}
          onChange={(v) => setRules({ ...rules, requiresApproval: v })}
        />

        <div className="flex flex-wrap items-center gap-2 border-t border-border/60 pt-4">
          <Button size="sm" disabled={!dirty || blocked || saving} onClick={save}>
            {saving ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Save className="h-3.5 w-3.5" />}
            Save changes
          </Button>
          <Button size="sm" variant="ghost" disabled={!dirty || saving} onClick={discard}>
            Discard
          </Button>
          {dirty && !blocked && (
            <span className="text-xs text-muted-foreground">Unsaved changes</span>
          )}
          {routerIncomplete && (
            <span className="text-xs text-amber-500">
              Finish the AWS load balancer fields before saving.
            </span>
          )}
        </div>
      </CardContent>
    </Card>
  );
}

/**
 * The two questions, and the two rows they write to.
 *
 * `targetId` lives on the ENVIRONMENT (this app may be on a cluster in
 * production and a single host in dev) and the runtime lives on the
 * APPLICATION (what it IS does not change between environments). Both halves
 * are edited here as one draft and written by the card's Save — this component
 * never calls the API itself.
 */
function Placement({
  application,
  environment,
  provisioned,
  value,
  onChange,
  busy,
}: {
  application: Application | null;
  environment: AppEnvironment;
  provisioned: boolean;
  value: { targetId: string | null; config: AppConfig };
  onChange: (next: { targetId: string | null; config: AppConfig }) => void;
  busy?: boolean;
}) {
  return (
    <div className="space-y-3 rounded-lg border border-border/60 p-3">
      <RunPlacement
        slug={application?.slug ?? "app"}
        value={value}
        onChange={onChange}
        disabled={busy}
      />
      {!value.targetId && (
        <p className="text-xs text-amber-500">
          {environment.name} has no deploy target. Deploying will fail with
          &ldquo;target_required&rdquo; until one is picked.
        </p>
      )}
      {provisioned && (
        <p className="text-xs text-muted-foreground">
          This application is already provisioned, so its deploys keep running on the target its deploy service
          was created with. Changing where it runs moves environment-scoped operations (scaling, domains,
          shell), not a live deployment.
        </p>
      )}
    </div>
  );
}

function Toggle({
  label,
  hint,
  value,
  disabled,
  onChange,
}: {
  label: string;
  hint: string;
  value: boolean;
  disabled?: boolean;
  onChange: (value: boolean) => void;
}) {
  return (
    <div className="flex flex-wrap items-start justify-between gap-3 rounded-lg border border-border/60 p-3">
      <div className="space-y-0.5">
        <p className="text-sm">{label}</p>
        <p className="text-xs text-muted-foreground">{hint}</p>
      </div>
      <Button
        variant="outline"
        size="sm"
        disabled={disabled}
        className={cn(value && "border-emerald-500 text-emerald-500")}
        onClick={() => onChange(!value)}
      >
        <Badge variant="outline" className={cn("border-none px-0", value ? "text-emerald-500" : "text-muted-foreground")}>
          {value ? "on" : "off"}
        </Badge>
      </Button>
    </div>
  );
}
