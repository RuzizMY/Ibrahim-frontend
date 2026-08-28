"use client";

// PLAN_6 A4 §16 — environment management for someone who does not run DevOps.
//
// One page per application, one tab per environment: the variables it runs with,
// the branch that deploys into it, and the promotion path from the environment
// before it. Everything destructive on production asks for its name first.

import { use, useEffect, useState } from "react";
import Link from "next/link";
import { ArrowLeft, ArrowRightLeft, GitBranch, Loader2, ShieldCheck } from "lucide-react";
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
import { DeployTargetPicker } from "@/components/apps/DeployTargetPicker";
import { EnvVarEditor } from "@/components/apps/EnvVarEditor";
import { PromoteVarsDialog } from "@/components/apps/PromoteVarsDialog";
import {
  useAppVars,
  useApplication,
  useDeployApplication,
  useUpdateAppEnvironment,
} from "@/hooks/api/useApplications";
import { isApiError } from "@/lib/api";
import type { AppEnvironment } from "@/lib/api/endpoints/applications";
import { cn } from "@/lib/utils";

export default function ApplicationEnvironmentPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  const appQuery = useApplication(id);
  const [envId, setEnvId] = useState<string | null>(null);
  const [promoting, setPromoting] = useState(false);
  const deployM = useDeployApplication();

  const environments = appQuery.data?.environments ?? [];
  // default to production: it is the environment people come here worried about
  useEffect(() => {
    if (envId || environments.length === 0) return;
    setEnvId((environments.find((e) => e.slot === "production") ?? environments[0])!.id);
  }, [envId, environments]);

  const environment = environments.find((e) => e.id === envId) ?? null;
  const varsQuery = useAppVars(id, envId);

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
              appId={id}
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
 */
function EnvironmentSettings({
  appId,
  environment,
  provisioned,
}: {
  appId: string;
  environment: AppEnvironment;
  provisioned: boolean;
}) {
  const [branch, setBranch] = useState(environment.branchPattern);
  const update = useUpdateAppEnvironment();

  useEffect(() => setBranch(environment.branchPattern), [environment.id, environment.branchPattern]);

  const patch = (body: Parameters<typeof update.mutate>[0]["body"]) =>
    update.mutate(
      { id: appId, envId: environment.id, body },
      {
        onSuccess: () => toast.success(`${environment.name} updated`),
        onError: (err) => toast.error(isApiError(err) ? err.message : "Could not update the environment"),
      },
    );

  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-sm">Deploy rules</CardTitle>
        <CardDescription>What reaches {environment.name}, and how</CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        <div className="flex flex-wrap items-end gap-3">
          <div className="space-y-1.5">
            <Label className="text-xs">Branch</Label>
            <div className="flex items-center gap-2">
              <GitBranch className="h-3.5 w-3.5 text-muted-foreground" />
              <Input
                value={branch}
                className="w-48 font-mono text-xs"
                onChange={(e) => setBranch(e.target.value)}
              />
              <Button
                variant="outline"
                size="sm"
                disabled={branch === environment.branchPattern || update.isPending}
                onClick={() => patch({ branchPattern: branch })}
              >
                {update.isPending ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : "Save"}
              </Button>
            </div>
          </div>
        </div>

        {/* Where this environment runs. Until the app is provisioned this is the
            answer the first Deploy needs — with no target it fails outright. Once
            provisioned the deploy service holds the target, so the note says so
            rather than letting the picker imply it can move a running app. */}
        <div className="space-y-1.5 rounded-lg border border-border/60 p-3">
          <Label className="text-xs">Where it runs</Label>
          <DeployTargetPicker
            value={environment.targetId}
            onChange={(targetId) => patch({ targetId })}
            disabled={update.isPending}
          />
          {!environment.targetId && (
            <p className="text-xs text-amber-500">
              {environment.name} has no deploy target. Deploying will fail with
              &ldquo;target_required&rdquo; until one is picked.
            </p>
          )}
          {provisioned && (
            <p className="text-xs text-muted-foreground">
              This application is already provisioned, so its deploys keep running on the target its deploy
              service was created with. Changing this moves environment-scoped operations (scaling, domains,
              shell), not a live deployment.
            </p>
          )}
        </div>

        <Toggle
          label="Deploy automatically on push"
          hint={`Every push to ${environment.branchPattern} builds and deploys into ${environment.name}.`}
          value={environment.autoDeploy}
          onChange={(v) => patch({ autoDeploy: v })}
        />
        <Toggle
          label="Require approval before deploying"
          hint="A deploy waits until someone approves it. Use this on the environment your users see."
          value={environment.requiresApproval}
          onChange={(v) => patch({ requiresApproval: v })}
        />
      </CardContent>
    </Card>
  );
}

function Toggle({
  label,
  hint,
  value,
  onChange,
}: {
  label: string;
  hint: string;
  value: boolean;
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
