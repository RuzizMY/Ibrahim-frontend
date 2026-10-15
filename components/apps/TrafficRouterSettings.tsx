"use client";

// Traffic routing is a property of an environment, not a deploy-time question.
// The deploy target answers "where does the release run"; this answers "how do
// users move from the old release to the new one".
//
// Controlled: the parent owns the draft and decides when it is written. Nothing
// here talks to the API — a click changes `value`, and the Deploy rules card's
// Save button is what persists it.

import { Activity, Cloud, GitBranch, Loader2, Route, ShieldCheck } from "lucide-react";
import { useMemo } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { useCloudAccounts, useCloudResources } from "@/hooks/api/useCloudAccounts";
import type {
  AppEnvironment,
  RolloutPreset,
  RolloutStrategy,
  TrafficRouterConfig,
  TrafficRouterType,
} from "@/lib/api/endpoints/applications";
import type { CloudResource } from "@/lib/api/endpoints/cloud-accounts";
import type { TargetType } from "@/lib/api/endpoints/deployments";
import { cn } from "@/lib/utils";

interface Option {
  strategy: RolloutStrategy;
  type: TrafficRouterType;
  title: string;
  detail: string;
  icon: typeof Activity;
}

const OPTIONS: Option[] = [
  {
    strategy: "instant",
    type: "none",
    title: "Instant deploy",
    detail: "Replace the running version as soon as the deploy is healthy enough to start.",
    icon: Activity,
  },
  {
    strategy: "rolling",
    type: "none",
    title: "Zero-downtime update",
    detail: "Use the runtime's own rolling behavior when it has one.",
    icon: GitBranch,
  },
  {
    strategy: "gradual",
    type: "aws_alb",
    title: "Gradual rollout",
    detail: "Send a small share of traffic to the new version first, then promote it.",
    icon: Route,
  },
];

const PRESETS: { id: RolloutPreset; label: string; detail: string }[] = [
  { id: "5-25-50-100", label: "Careful", detail: "5%, then 25%, 50%, 100%" },
  { id: "10-50-100", label: "Balanced", detail: "10%, then 50%, 100%" },
  { id: "manual", label: "Manual", detail: "Pause until someone approves each shift" },
];

const selectTriggerClass = "h-8 w-full min-w-0 text-sm";
const selectValueClass = "min-w-0 truncate";
const selectContentClass = "max-w-[min(var(--anchor-width),calc(100vw-2rem))]";
const selectItemTextClass = "block max-w-[min(70vw,32rem)] truncate";

export function defaultRouter(targetType?: TargetType | null): TrafficRouterConfig {
  if (targetType === "kubernetes") {
    return {
      type: "kubernetes_ingress",
      strategy: "gradual",
      preset: "5-25-50-100",
      autoRollback: true,
      healthCheckPath: "/",
    };
  }
  if (targetType === "docker_swarm") {
    return {
      type: "none",
      strategy: "rolling",
      healthCheckPath: "/",
    };
  }
  return {
    type: "none",
    strategy: "instant",
    healthCheckPath: "/",
  };
}

/** A gradual rollout on an ALB cannot be saved until every AWS reference is filled in. */
export function awsRouterReady(router: TrafficRouterConfig): boolean {
  const aws = router.aws;
  return Boolean(
    router.type === "aws_alb"
      && router.strategy === "gradual"
      && aws?.cloudAccountId
      && aws.region
      && aws.ruleArn
      && aws.stableTargetGroupArn
      && aws.canaryTargetGroupArn,
  );
}

function records(value: unknown): Record<string, unknown>[] {
  return Array.isArray(value) ? value.filter((item): item is Record<string, unknown> => item !== null && typeof item === "object") : [];
}

function text(...values: unknown[]): string | null {
  for (const value of values) {
    if (typeof value === "string" && value.trim()) return value.trim();
    if (typeof value === "number" && Number.isFinite(value)) return String(value);
  }
  return null;
}

function actionTargetGroupArns(actions: Record<string, unknown>[]): string[] {
  return actions.flatMap((action) => {
    const direct = text(action.targetGroupArn);
    const grouped = records(action.targetGroups).map((tg) => text(tg.targetGroupArn, tg.arn)).filter(Boolean) as string[];
    return direct ? [direct, ...grouped] : grouped;
  });
}

function targetGroupLabel(tg: Record<string, unknown>): string {
  const name = text(tg.name, tg.targetGroupName) ?? "Target group";
  const port = text(tg.port);
  const health = records(tg.health);
  const healthy = health.filter((row) => text(row.state) === "healthy").length;
  const suffix = health.length > 0 ? ` · ${healthy}/${health.length} healthy` : "";
  return `${name}${port ? `:${port}` : ""}${suffix}`;
}

export function TrafficRouterSettings({
  environment,
  targetType,
  busy,
  value,
  onChange,
}: {
  environment: AppEnvironment;
  targetType?: TargetType | null;
  busy?: boolean;
  /** the draft; null means "nothing chosen yet", rendered as the target's default */
  value: TrafficRouterConfig | null;
  onChange: (router: TrafficRouterConfig) => void;
}) {
  const cloudAccountsQuery = useCloudAccounts({ limit: 100 });
  const awsAccounts = (cloudAccountsQuery.data?.items ?? []).filter((account) => account.provider === "aws");
  const router = value ?? defaultRouter(targetType);
  // Who splits the traffic depends on the target: a Kubernetes cluster weights
  // its own ingress, anything else needs an AWS load balancer in front of it.
  const options = targetType === "kubernetes" ? OPTIONS.map((option) => option.strategy === "gradual"
    ? { ...option, type: "kubernetes_ingress" as const, detail: "Send a small share of traffic to the new version through the cluster's ingress, then promote it." }
    : option) : OPTIONS;
  const selected = options.find((option) => option.strategy === router.strategy && option.type === router.type)
    ?? (router.strategy === "gradual" ? options[2]! : options[0]!);

  const setRouter = (patch: Partial<TrafficRouterConfig>) => onChange({ ...router, ...patch });

  const choose = (option: Option) => {
    const next: TrafficRouterConfig = {
      ...router,
      type: option.type,
      strategy: option.strategy,
      healthCheckPath: router.healthCheckPath ?? "/",
    };
    if (option.strategy === "gradual") {
      next.preset = router.preset ?? "5-25-50-100";
      next.autoRollback = router.autoRollback ?? true;
      if (option.type === "aws_alb") next.aws = router.aws ?? {};
      else delete next.aws;
    }
    if (option.strategy !== "gradual") {
      delete next.preset;
      delete next.aws;
      delete next.hostProxy;
    }
    onChange(next);
  };

  const aws = router.aws ?? {};
  const selectedAccount = awsAccounts.find((account) => account.id === aws.cloudAccountId);
  const resourcesQuery = useCloudResources(aws.cloudAccountId ?? "", { type: "loadbalancer" });
  const albResources = useMemo(
    () => (resourcesQuery.data?.items ?? []).filter((resource) => (
      resource.type === "loadbalancer"
      && resource.metadata?.service === "elbv2"
      && resource.metadata?.lbType === "application"
    )),
    [resourcesQuery.data?.items],
  );
  const selectedAlb = useMemo(
    () => albResources.find((resource) => records(resource.metadata.listeners).some((listener) => (
      records(listener.rules).some((rule) => text(rule.ruleArn, rule.arn, rule.id) === aws.ruleArn)
    ))) ?? albResources[0] ?? null,
    [albResources, aws.ruleArn],
  );
  const targetGroups = useMemo(() => records(selectedAlb?.metadata.targetGroups), [selectedAlb]);
  const ruleChoices = useMemo(() => {
    if (!selectedAlb) return [];
    return records(selectedAlb.metadata.listeners).flatMap((listener) => {
      const listenerLabel = [text(listener.protocol), text(listener.port)].filter(Boolean).join(":") || "Listener";
      return records(listener.rules).map((rule) => {
        const ruleArn = text(rule.ruleArn, rule.arn, rule.id) ?? "";
        const priority = text(rule.priority) ?? "default";
        const conditions = records(rule.conditions).flatMap((condition) => records(condition.values).length ? [] : condition.values as string[] | undefined ?? []);
        return {
          ruleArn,
          listenerArn: text(listener.listenerArn, listener.arn, listener.id) ?? undefined,
          targetGroupArns: actionTargetGroupArns(records(rule.actions)),
          label: `${listenerLabel} · rule ${priority}${conditions.length ? ` · ${conditions.slice(0, 2).join(", ")}` : ""}`,
        };
      }).filter((rule) => rule.ruleArn);
    });
  }, [selectedAlb]);
  const selectedRule = ruleChoices.find((rule) => rule.ruleArn === aws.ruleArn);
  const targetGroupChoices = targetGroups
    .map((tg) => ({ arn: text(tg.targetGroupArn, tg.arn, tg.id), label: targetGroupLabel(tg) }))
    .filter((tg): tg is { arn: string; label: string } => Boolean(tg.arn));
  const hasInventoryChoices = Boolean(selectedAccount && albResources.length > 0);
  const updateAws = (patch: NonNullable<TrafficRouterConfig["aws"]>) =>
    onChange({ ...router, type: "aws_alb", strategy: "gradual", aws: { ...aws, ...patch } });

  return (
    <div className="space-y-4 rounded-lg border border-border bg-elev-2 p-3.5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <p className="text-xs font-medium text-foreground">Traffic rollout</p>
          <p className="mt-0.5 text-xs text-muted-foreground">
            Chosen once for {environment.name}. Every deploy reuses this unless the setup changes. Saved with
            the rest of the deploy rules.
          </p>
        </div>
        {busy && <Loader2 className="size-4 animate-spin text-fg-subtle" />}
      </div>

      <div className="grid gap-2 sm:grid-cols-3">
        {options.map((option) => {
          const Icon = option.icon;
          const active = selected.strategy === option.strategy && selected.type === option.type;
          return (
            <button
              key={`${option.strategy}-${option.type}`}
              type="button"
              disabled={busy}
              onClick={() => choose(option)}
              aria-pressed={active}
              className={cn(
                "rounded-lg border p-3 text-left transition-colors duration-200 disabled:opacity-50",
                active
                  ? "border-primary bg-elev-3"
                  : "border-border bg-card hover:border-border-strong hover:bg-elev-3",
              )}
            >
              <div className="flex items-center gap-2">
                <Icon className={cn("size-3.5", active ? "text-primary" : "text-fg-subtle")} />
                <span className="text-[13px] font-medium text-foreground">{option.title}</span>
              </div>
              <p className="mt-1 text-xs text-muted-foreground">{option.detail}</p>
            </button>
          );
        })}
      </div>

      {router.strategy === "gradual" && (
        <div className="space-y-4 rounded-lg border border-border bg-card p-3.5">
          <div className="grid gap-3 sm:grid-cols-3">
            <div className="space-y-1.5">
              <Label className="text-[11px] font-normal text-fg-subtle">Rollout pace</Label>
              <Select
                value={router.preset ?? "5-25-50-100"}
                disabled={busy}
                onValueChange={(v) => setRouter({ preset: (v ?? "5-25-50-100") as RolloutPreset })}
              >
                <SelectTrigger className={selectTriggerClass}>
                  <SelectValue className={selectValueClass} placeholder="Pick pace" />
                </SelectTrigger>
                <SelectContent className={selectContentClass}>
                  {PRESETS.map((preset) => (
                    <SelectItem key={preset.id} value={preset.id}>
                      <span className={selectItemTextClass}>{preset.label} · {preset.detail}</span>
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-1.5">
              <Label className="text-[11px] font-normal text-fg-subtle">Health path</Label>
              <Input
                className="h-8 text-xs"
                disabled={busy}
                placeholder="/"
                value={router.healthCheckPath ?? ""}
                onChange={(e) => setRouter({ healthCheckPath: e.target.value || "/" })}
              />
            </div>
            <div className="space-y-1.5">
              <Label className="text-[11px] font-normal text-fg-subtle">Rollback</Label>
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={busy}
                aria-pressed={!!router.autoRollback}
                className="w-full justify-start"
                onClick={() => setRouter({ autoRollback: !router.autoRollback })}
              >
                <ShieldCheck className={cn("size-3.5", router.autoRollback ? "text-ok" : "text-fg-subtle")} />
                {router.autoRollback ? "Automatic" : "Manual"}
              </Button>
            </div>
          </div>

          {router.type === "kubernetes_ingress" && (
            <p className="text-[11px] text-fg-subtle">
              The cluster&apos;s ingress (ingress-nginx or Traefik, detected when the target is tested) shifts the
              weight at each step. The service needs a canary Ingress or Traefik weighted service; without one the
              weight is approximated by replica count and the deploy log says so.
            </p>
          )}

          {router.type === "aws_alb" && (
          <div className="space-y-3">
            <div className="flex items-center gap-2 text-xs font-medium text-foreground">
              <Cloud className="size-3.5 text-fg-subtle" />
              AWS load balancer
            </div>
            <div className="grid gap-3 sm:grid-cols-2">
              <div className="min-w-0 space-y-1.5">
                <Label className="text-[11px] font-normal text-fg-subtle">AWS account</Label>
                <Select
                  value={aws.cloudAccountId ?? ""}
                  disabled={busy || cloudAccountsQuery.isLoading}
                  onValueChange={(cloudAccountId) => {
                    if (!cloudAccountId) return;
                    const account = awsAccounts.find((item) => item.id === cloudAccountId);
                    updateAws({
                      cloudAccountId,
                      region: aws.region || text(account?.config.region) || undefined,
                    });
                  }}
                >
                  <SelectTrigger className={selectTriggerClass}>
                    <SelectValue
                      className={selectValueClass}
                      placeholder={cloudAccountsQuery.isLoading ? "Loading accounts" : "Pick account"}
                    />
                  </SelectTrigger>
                  <SelectContent className={selectContentClass}>
                    {awsAccounts.map((account) => (
                      <SelectItem key={account.id} value={account.id}>
                        <span className={selectItemTextClass}>{account.name}</span>
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <ArnField
                label="Region"
                value={aws.region ?? ""}
                placeholder="ap-southeast-1"
                onChange={(region) => updateAws({ region })}
                disabled={busy}
              />
              {hasInventoryChoices && (
                <>
                  <div className="min-w-0 space-y-1.5">
                    <Label className="text-[11px] font-normal text-fg-subtle">Application load balancer</Label>
                    <Select
                      value={selectedAlb?.id ?? ""}
                      disabled={busy || resourcesQuery.isLoading}
                      onValueChange={(loadBalancerArn) => {
                        if (!loadBalancerArn) return;
                        const picked = albResources.find((resource) => resource.id === loadBalancerArn);
                        updateAws({
                          region: picked?.region ?? aws.region ?? undefined,
                          ruleArn: undefined,
                          listenerArn: undefined,
                          stableTargetGroupArn: undefined,
                          canaryTargetGroupArn: undefined,
                        });
                      }}
                    >
                      <SelectTrigger className={selectTriggerClass}>
                        <SelectValue className={selectValueClass} placeholder="Pick ALB" />
                      </SelectTrigger>
                      <SelectContent className={selectContentClass}>
                        {albResources.map((resource: CloudResource) => (
                          <SelectItem key={resource.id} value={resource.id}>
                            <span className={selectItemTextClass}>{resource.name || resource.id}</span>
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>
                  {ruleChoices.length > 0 && (
                    <div className="min-w-0 space-y-1.5">
                      <Label className="text-[11px] font-normal text-fg-subtle">Listener rule</Label>
                      <Select
                        value={aws.ruleArn ?? ""}
                        disabled={busy}
                        onValueChange={(ruleArn) => {
                          if (!ruleArn) return;
                          const rule = ruleChoices.find((item) => item.ruleArn === ruleArn);
                          updateAws({
                            ruleArn,
                            listenerArn: rule?.listenerArn,
                            stableTargetGroupArn: rule?.targetGroupArns[0] ?? aws.stableTargetGroupArn,
                          });
                        }}
                      >
                        <SelectTrigger className={selectTriggerClass}>
                          <SelectValue className={selectValueClass} placeholder="Pick listener rule" />
                        </SelectTrigger>
                        <SelectContent className={selectContentClass}>
                          {ruleChoices.map((rule) => (
                            <SelectItem key={rule.ruleArn} value={rule.ruleArn}>
                              <span className={selectItemTextClass}>{rule.label}</span>
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    </div>
                  )}
                </>
              )}
              {ruleChoices.length === 0 && (
                <ArnField
                  label="Listener rule ARN"
                  value={aws.ruleArn ?? ""}
                  placeholder="arn:aws:elasticloadbalancing:..."
                  onChange={(ruleArn) => updateAws({ ruleArn })}
                  disabled={busy}
                />
              )}
              {targetGroupChoices.length > 0 ? (
                <>
                  <TargetGroupSelect
                    label="Stable target group"
                    value={aws.stableTargetGroupArn ?? selectedRule?.targetGroupArns[0] ?? ""}
                    options={targetGroupChoices}
                    disabled={busy}
                    onChange={(stableTargetGroupArn) => updateAws({ stableTargetGroupArn })}
                  />
                  <TargetGroupSelect
                    label="Canary target group"
                    value={aws.canaryTargetGroupArn ?? ""}
                    options={targetGroupChoices}
                    disabled={busy}
                    onChange={(canaryTargetGroupArn) => updateAws({ canaryTargetGroupArn })}
                  />
                </>
              ) : (
                <>
                  <ArnField
                    label="Stable target group ARN"
                    value={aws.stableTargetGroupArn ?? ""}
                    placeholder="blue/current target group"
                    onChange={(stableTargetGroupArn) => updateAws({ stableTargetGroupArn })}
                    disabled={busy}
                  />
                  <ArnField
                    label="Canary target group ARN"
                    value={aws.canaryTargetGroupArn ?? ""}
                    placeholder="green/new target group"
                    onChange={(canaryTargetGroupArn) => updateAws({ canaryTargetGroupArn })}
                    disabled={busy}
                  />
                </>
              )}
            </div>
            <p className="text-[11px] text-fg-subtle">
              The deploy starts a new version beside the current one, waits for this target group to become
              healthy, shifts weights, then drains the old version.
            </p>
            {router.type === "aws_alb" && !awsRouterReady(router) && (
              <p className="text-xs text-warn">
                Fill the AWS account, region, listener rule, and both target groups before saving.
              </p>
            )}
          </div>
          )}
        </div>
      )}
    </div>
  );
}

function TargetGroupSelect({
  label,
  value,
  options,
  disabled,
  onChange,
}: {
  label: string;
  value: string;
  options: Array<{ arn: string; label: string }>;
  disabled?: boolean;
  onChange: (value: string) => void;
}) {
  return (
    <div className="min-w-0 space-y-1.5">
      <Label className="text-[11px] font-normal text-fg-subtle">{label}</Label>
      <Select value={value} disabled={disabled} onValueChange={(next) => next && onChange(next)}>
        <SelectTrigger className={selectTriggerClass}>
          <SelectValue className={selectValueClass} placeholder="Pick target group" />
        </SelectTrigger>
        <SelectContent className={selectContentClass}>
          {options.map((option) => (
            <SelectItem key={option.arn} value={option.arn}>
              <span className={selectItemTextClass}>{option.label}</span>
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    </div>
  );
}

function ArnField({
  label,
  value,
  placeholder,
  disabled,
  onChange,
}: {
  label: string;
  value: string;
  placeholder: string;
  disabled?: boolean;
  onChange: (value: string) => void;
}) {
  return (
    <div className="min-w-0 space-y-1.5">
      <Label className="text-[11px] font-normal text-fg-subtle">{label}</Label>
      <Input
        className="h-8 text-xs tabular-nums"
        disabled={disabled}
        value={value}
        placeholder={placeholder}
        onChange={(e) => onChange(e.target.value)}
      />
    </div>
  );
}
