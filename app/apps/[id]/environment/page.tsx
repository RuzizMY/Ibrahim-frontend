"use client";

// PLAN_6 A4 §16 — environment management for someone who does not run DevOps.
//
// One page per application, one tab per environment: the variables it runs with,
// the branch that deploys into it, and the promotion path from the environment
// before it. Everything destructive on production asks for its name first.

import { use, useEffect, useMemo, useState } from "react";
import { ArrowRightLeft, Layers, Loader2, Plus, Save, ShieldCheck, Trash2 } from "lucide-react";
import { EmptyState, FilterChips, Frame, StatusDot, confirmEnvironmentAction } from "@/components/ops";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { QueryState } from "@/components/api/QueryState";
import { toast } from "@/components/api/toast";
import { AppTabs } from "@/components/apps/AppTabs";
import { BranchPatternInput } from "@/components/apps/BranchPicker";
import { useOpenAttempt } from "@/components/apps/useOpenAttempt";
import { RunPlacement } from "@/components/apps/RunPlacement";
import { TrafficRouterSettings, awsRouterReady } from "@/components/apps/TrafficRouterSettings";
import { EnvVarEditor } from "@/components/apps/EnvVarEditor";
import { PromoteVarsDialog } from "@/components/apps/PromoteVarsDialog";
import { NewEnvironmentWizard } from "@/components/apps/NewEnvironmentWizard";
import { ConfirmEnvironmentDialog } from "@/components/apps/ConfirmEnvironmentDialog";
import {
  useAppVars,
  useApplication,
  useDeleteAppEnvironment,
  useDeployApplication,
  useUpdateAppEnvironment,
  useUpdateApplication,
} from "@/hooks/api/useApplications";
import { useDeployService, useDeployTargets } from "@/hooks/api/useDeployments";
import { useProjectSecrets } from "@/hooks/api/usePipelines";
import { AgentScriptApproval } from "@/components/deployments/panels";
import { isApiError } from "@/lib/api";
import type {
  AppConfig,
  AppEnvironment,
  Application,
  TrafficRouterConfig,
  UpdateEnvironmentInput,
} from "@/lib/api/endpoints/applications";
import { useAppContextStore, useAppScope } from "@/lib/app-context";
import { cn } from "@/lib/utils";

export default function ApplicationEnvironmentPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  const appQuery = useApplication(id);
  // the topbar's environment IS this page's tab: one choice, read and written in
  // the shared app scope, so switching either moves the other
  const scope = useAppScope(id);
  const setScopeEnvironment = useAppContextStore((s) => s.setEnvironment);
  const setEnvId = (envId: string | undefined) => setScopeEnvironment(id, envId);
  const [promoting, setPromoting] = useState(false);
  const [adding, setAdding] = useState(false);
  const deployM = useDeployApplication();
  const openAttempt = useOpenAttempt(id);

  const environments = appQuery.data?.environments ?? [];
  // `?env=<slot>` deep-links from "change" links elsewhere; otherwise production,
  // the environment people come here worried about
  // read after mount rather than through `useSearchParams`, which would force
  // this page behind a Suspense boundary
  const [linkedSlot, setLinkedSlot] = useState<string | null>(null);
  useEffect(() => setLinkedSlot(new URLSearchParams(window.location.search).get("env")), []);
  // a `?env=<slot>` link names the environment once: write it into the shared
  // scope so the topbar shows the same one, then let either control move it
  const linkedEnvId = environments.find((e) => e.slot === linkedSlot)?.id;
  useEffect(() => {
    if (linkedEnvId) {
      setScopeEnvironment(id, linkedEnvId);
      setLinkedSlot(null);
    }
  }, [id, linkedEnvId, setScopeEnvironment]);
  const scoped = environments.find((e) => e.id === scope.environmentId);
  const selectedEnvId =
    scoped?.id ??
    (environments.find((e) => e.slot === linkedSlot) ??
      environments.find((e) => e.slot === "production") ??
      environments[0])?.id ??
    null;
  const environment = environments.find((e) => e.id === selectedEnvId) ?? null;
  const varsQuery = useAppVars(id, selectedEnvId);
  // build secrets belong to the pipeline, so an image-only app has none
  const projectId = appQuery.data?.projectId ?? null;
  const secretsQuery = useProjectSecrets(projectId);
  const buildKeys = useMemo(() => (secretsQuery.data?.items ?? []).map((s) => s.key), [secretsQuery.data]);

  const deploy = async (onStarted?: () => void, unsaved = false) => {
    if (!environment) return;
    const confirmEnvironment = await confirmEnvironmentAction(environment, {
      title: `Deploy to ${environment.name}?`,
      description: `Builds the latest commit with the settings you just changed and replaces what ${environment.name} is running now.`,
      confirmLabel: "Deploy",
    });
    if (confirmEnvironment === null) return;
    deployM.mutate(
      { id, body: { environmentId: environment.id, ...(confirmEnvironment ? { confirmEnvironment } : {}) } },
      {
        onSuccess: (result) => {
          onStarted?.();
          if (result.phase === "awaiting_approval") {
            toast.info(`Sent for approval — ${environment.name} deploys once it is approved`);
            return;
          }
          toast.success(`Deploying to ${environment.name}${unsaved ? " — follow it under Deployments" : ""}`);
          // leaving would throw away rows still being edited
          if (!unsaved) openAttempt(result);
        },
        onError: (err) => toast.error(isApiError(err) ? err.message : "Deploy failed to start"),
      },
    );
  };

  return (
    <div className="@container w-full space-y-5 p-3 pt-2 sm:p-4 sm:pt-2">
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
            <FilterChips
              className="flex-1 flex-wrap rounded-lg border border-border bg-card px-2 sm:px-2"
              value={selectedEnvId ?? ""}
              onChange={(v) => setEnvId(v)}
              options={environments.map((env) => ({
                value: env.id,
                label: (
                  <>
                    {env.name}
                    {env.slot === "production" && <ShieldCheck className="size-3 text-fg-subtle" />}
                  </>
                ),
              }))}
            />
              <Button variant="outline" size="sm" onClick={() => setAdding(true)}>
                <Plus className="h-3.5 w-3.5" />
                Add environment
              </Button>
            </div>

            <Frame
              crumbs={[appQuery.data?.name ?? "application", environment.name, "Variables"]}
              right={
                <Button
                  variant="outline"
                  size="xs"
                  disabled={environments.length < 2}
                  onClick={() => setPromoting(true)}
                >
                  <ArrowRightLeft className="h-3.5 w-3.5" />
                  Copy from…
                </Button>
              }
            >
              <div>
                <p className="text-xs font-medium text-foreground">Variables and secrets</p>
                <p className="mt-0.5 text-[13px] text-muted-foreground">
                  Configuration {environment.name} runs with and builds with. Secrets are stored in the vault and
                  never shown again.
                </p>
                <p className="mt-1 text-xs text-fg-subtle">
                  {!appQuery.data?.serviceId && "Not deployed yet — what you save here is applied on the first deploy. "}
                  {projectId
                    ? `Runtime values reach ${environment.name}'s running app. Build values (an npm token, anything inlined like NEXT_PUBLIC_*) are build secrets, shared by every environment. Both does each.`
                    : "This application deploys an image, so there is no build — every value here is for the running app."}
                </p>
              </div>
              <QueryState
                isLoading={varsQuery.isLoading || secretsQuery.isLoading}
                isError={varsQuery.isError || secretsQuery.isError}
                error={varsQuery.error ?? secretsQuery.error}
                onRetry={() => {
                  void varsQuery.refetch();
                  if (projectId) void secretsQuery.refetch();
                }}
                className="py-8"
              >
                <EnvVarEditor
                  key={environment.id}
                  appId={id}
                  environment={environment}
                  vars={varsQuery.data?.items ?? []}
                  projectId={projectId}
                  buildKeys={buildKeys}
                  pendingRestart={varsQuery.data?.pendingRestart ?? false}
                  onDeploy={deploy}
                  deploying={deployM.isPending}
                />
              </QueryState>
            </Frame>

            <EnvironmentSettings
              key={environment.id}
              appId={id}
              application={appQuery.data ?? null}
              environment={environment}
              environments={environments}
              provisioned={!!appQuery.data?.serviceId}
              onDeleted={() => setEnvId(undefined)}
            />

            <ScriptApproval serviceId={appQuery.data?.serviceId ?? null} />

            <PromoteVarsDialog
              appId={id}
              target={environment}
              environments={environments}
              open={promoting}
              onOpenChange={setPromoting}
            />
          </div>
        )}

        <NewEnvironmentWizard
          appId={id}
          projectId={appQuery.data?.projectId}
          environments={environments}
          open={adding}
          onOpenChange={setAdding}
          onCreated={(env) => setEnvId(env.id)}
        />

        {environments.length === 0 && (
          <EmptyState icon={<Layers />} title="This application has no environments yet." />
        )}
      </QueryState>
    </div>
  );
}

/**
 * Dual control for an application on a Fleet Agent target: `run-script` needs a
 * second approver, so an admin who did not create the service approves the
 * deploy script ahead of time. Application-wide — the script belongs to the
 * deploy service, not to one environment. Renders nothing for any other target.
 */
function ScriptApproval({ serviceId }: { serviceId: string | null }) {
  const serviceQuery = useDeployService(serviceId);
  const targetsQuery = useDeployTargets({ limit: 100 });
  const service = serviceQuery.data;
  const target = (targetsQuery.data?.items ?? []).find((t) => t.id === service?.targetId);
  if (!service || target?.type !== "agent") return null;
  return <AgentScriptApproval service={service} target={target} />;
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
  name: string;
  branchPattern: string;
  targetId: string | null;
  trafficRouter: TrafficRouterConfig | null;
  autoDeploy: boolean;
  requiresApproval: boolean;
}

const rulesOf = (env: AppEnvironment): RulesDraft => ({
  name: env.name,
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
  environments,
  provisioned,
  onDeleted,
}: {
  appId: string;
  application: Application | null;
  environment: AppEnvironment;
  environments: AppEnvironment[];
  provisioned: boolean;
  onDeleted: () => void;
}) {
  const update = useUpdateAppEnvironment();
  const remove = useDeleteAppEnvironment();
  const [deleting, setDeleting] = useState(false);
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
  if (rules.name.trim() !== storedRules.name) envBody.name = rules.name.trim();
  if (rules.branchPattern !== storedRules.branchPattern) envBody.branchPattern = rules.branchPattern;
  if (rules.targetId !== storedRules.targetId) envBody.targetId = rules.targetId;
  if (!same(rules.trafficRouter, storedRules.trafficRouter)) envBody.trafficRouter = rules.trafficRouter;
  if (rules.autoDeploy !== storedRules.autoDeploy) envBody.autoDeploy = rules.autoDeploy;
  if (rules.requiresApproval !== storedRules.requiresApproval) envBody.requiresApproval = rules.requiresApproval;
  const envDirty = Object.keys(envBody).length > 0;
  const configDirty = !same(config, storedConfig);
  const dirty = envDirty || configDirty;

  const branchEmpty = rules.branchPattern.trim().length === 0;
  const nameEmpty = rules.name.trim().length === 0;
  const nameTaken = environments.some(
    (e) => e.id !== environment.id && e.name.trim().toLowerCase() === rules.name.trim().toLowerCase(),
  );
  // variables live on the slot, not the row — the last environment on a slot takes them out of view
  const lastOnSlot = !environments.some((e) => e.id !== environment.id && e.slot === environment.slot);
  const routerIncomplete = rules.trafficRouter?.type === "aws_alb" && !awsRouterReady(rules.trafficRouter);
  const blocked = branchEmpty || nameEmpty || nameTaken || routerIncomplete;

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

  const confirmDelete = () =>
    remove.mutate(
      { id: appId, envId: environment.id },
      {
        onSuccess: () => {
          setDeleting(false);
          toast.success(`${environment.name} removed`);
          onDeleted();
        },
        onError: (err) => toast.error(isApiError(err) ? err.message : "Could not remove the environment"),
      },
    );

  return (
    <Frame crumbs={[application?.name ?? "application", environment.name, "Deploy rules"]} bodyClassName="space-y-4">
      <div>
        <p className="text-xs font-medium text-foreground">Deploy rules</p>
        <p className="mt-0.5 text-[13px] text-muted-foreground">
          What reaches {environment.name}, and how. Nothing changes until you press Save.
        </p>
      </div>
      <div className="flex flex-wrap items-end gap-3">
        <div className="space-y-1.5">
          <Label htmlFor="env-rename" className="text-[11px] font-normal text-fg-subtle">
            Name
          </Label>
          <Input
            id="env-rename"
            className="h-8 w-48"
            value={rules.name}
            maxLength={80}
            disabled={saving}
            onChange={(e) => setRules({ ...rules, name: e.target.value })}
          />
          {nameEmpty && <p className="text-[11px] text-error">A name is required.</p>}
          {nameTaken && <p className="text-[11px] text-error">Another environment already has this name.</p>}
        </div>
        <div className="space-y-1.5">
          <Label className="text-[11px] font-normal text-fg-subtle">Branch</Label>
          {/* the provider's branches, with a pattern escape hatch for globs */}
          <BranchPatternInput
            key={environment.id}
            projectId={application?.projectId}
            value={rules.branchPattern}
            disabled={saving}
            onChange={(next) => setRules({ ...rules, branchPattern: next })}
          />
          {branchEmpty && <p className="text-[11px] text-error">A branch pattern is required.</p>}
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

      <div className="flex flex-wrap items-center gap-2 border-t border-border pt-4">
        <Button size="sm" disabled={!dirty || blocked || saving} onClick={save}>
          {saving ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Save className="h-3.5 w-3.5" />}
          Save changes
        </Button>
        <Button size="sm" variant="ghost" disabled={!dirty || saving} onClick={discard}>
          Discard
        </Button>
        {dirty && !blocked && (
          <span className="text-[11px] text-fg-subtle">Unsaved changes</span>
        )}
        {routerIncomplete && (
          <span className="text-[11px] text-warn">
            Finish the AWS load balancer fields before saving.
          </span>
        )}
        <Button
          size="sm"
          variant="ghost"
          className="ml-auto text-error"
          disabled={environments.length < 2 || saving || remove.isPending}
          title={environments.length < 2 ? "An application must keep at least one environment" : undefined}
          onClick={() => setDeleting(true)}
        >
          <Trash2 className="h-3.5 w-3.5" />
          Remove environment
        </Button>
      </div>

      <ConfirmEnvironmentDialog
        environment={environment}
        open={deleting}
        onOpenChange={setDeleting}
        title={`Remove ${environment.name}?`}
        description={
          lastOnSlot
            ? `${environment.name} is the last environment on its variable set. Those variables and deploy history stay stored but nothing will show them, and its branch stops deploying.`
            : `Its branch stops deploying. The variables it shares with ${environments
                .filter((e) => e.id !== environment.id && e.slot === environment.slot)
                .map((e) => e.name)
                .join(", ")} are kept.`
        }
        confirmLabel="Remove"
        pending={remove.isPending}
        onConfirm={confirmDelete}
      />
    </Frame>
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
    <div className="space-y-3 rounded-lg border border-border bg-elev-2 p-3.5">
      <RunPlacement
        slug={application?.slug ?? "app"}
        value={value}
        onChange={onChange}
        disabled={busy}
      />
      {!value.targetId && (
        <p className="rounded-md bg-warn/12 px-2.5 py-2 text-xs text-warn">
          {environment.name} has no deploy target. Deploying will fail with
          &ldquo;target_required&rdquo; until one is picked.
        </p>
      )}
      {provisioned && (
        <p className="text-[11px] text-fg-subtle">
          Each environment deploys onto its own target and its own workload — production as the app itself,
          every other environment under its own name. Changing where it runs takes effect on the next deploy;
          what is running on the old target now is left there.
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
    <div className="flex flex-wrap items-start justify-between gap-3 rounded-lg border border-border bg-elev-2 p-3.5">
      <div className="space-y-0.5">
        <p className="text-[13px] text-foreground">{label}</p>
        <p className="text-[11px] text-fg-subtle">{hint}</p>
      </div>
      <Button
        variant="outline"
        size="sm"
        disabled={disabled}
        className={cn("w-16", value ? "text-ok" : "text-muted-foreground")}
        onClick={() => onChange(!value)}
      >
        <StatusDot status={value ? "ok" : "neutral"} />
        {value ? "on" : "off"}
      </Button>
    </div>
  );
}
