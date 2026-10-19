"use client";

// Remediation policy builder (PLAN_2 P4, P8) — the body of /remediation/policies/*.
//
// A policy is trigger → target → steps → escalation, plus the guards that bound it.
// Two things this form deliberately makes hard to get wrong:
//
//   1. Shadow mode is the default and leaving it costs a confirmation. Section 6.5
//      of the plan says new policies should run in shadow for weeks; a checkbox you
//      tick without reading does not deliver that.
//   2. The blast radius is shown as node names, not as a selector. "roleTag: web"
//      reads as harmless right up until it matches forty hosts.

import { useMemo, useState, type ReactNode } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { AlertTriangle, ArrowDown, Loader2, Plus, Trash2 } from "lucide-react";
import { toast } from "@/components/api/toast";

import { Frame, Panel, Pill, StatusPill } from "@/components/ops";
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
import { Textarea } from "@/components/ui/textarea";
import { useAlertRules } from "@/hooks/api/useAlerts";
import { useInfraNodes } from "@/hooks/api/useInfra";
import {
  useCreatePolicy,
  useTargetPreview,
  useUpdatePolicy,
} from "@/hooks/api/useRemediation";
import { isApiError } from "@/lib/api";
import {
  DUAL_CONTROL_ACTIONS,
  type CommandAction,
} from "@/lib/api/endpoints/infra";
import {
  VERIFY_ACTIONS,
  type CreatePolicyInput,
  type RemediationPolicy,
  type RemediationStep,
  type RemediationTarget,
  type RemediationTrigger,
  type StepFailureMode,
  type VerifyAction,
} from "@/lib/api/endpoints/remediation";
import { useWorkspaceSlug } from "@/lib/auth-store";
import { cn } from "@/lib/utils";

/** Field label: 11px subtle, plain case (STYLING_WEB.md §3.2). */
const lblCls = "text-[11px] font-normal text-fg-subtle";

/** One form section — a nested panel with a 13px title and an optional help line. */
function Section({
  title,
  help,
  className,
  children,
}: {
  title: string;
  help?: ReactNode;
  className?: string;
  children: ReactNode;
}) {
  return (
    <Panel>
      <p className="text-[13px] font-medium text-foreground">{title}</p>
      {help && <p className="mt-0.5 text-[11px] text-fg-subtle">{help}</p>}
      <div className={cn("mt-3", className)}>{children}</div>
    </Panel>
  );
}

/** `logs` streams and never posts a result, so a policy could not observe it. */
const STEP_ACTIONS: Exclude<CommandAction, "logs">[] = [
  "restart-service",
  "stop-service",
  "start-service",
  "service-status",
  "docker-restart",
  "docker-stop",
  "docker-start",
  "docker-prune",
  "docker-log-config",
  "pm2-restart",
  "pm2-stop",
  "run-script",
  "run-powershell",
  "file-list",
  "file-read",
  "file-write",
  "file-delete",
  "reboot",
  "collect",
];

const FAILURE_MODES: StepFailureMode[] = ["escalate", "stop", "continue"];

const newStep = (type: RemediationStep["type"]): RemediationStep => {
  switch (type) {
    case "command":
      return {
        type: "command",
        action: "restart-service",
        params: {},
        waitForSeconds: 60,
        onFailure: "escalate",
      };
    case "wait":
      return { type: "wait", seconds: 30 };
    case "verify":
      return {
        type: "verify",
        action: "service-status",
        params: {},
        // anchored, not `contains`: `systemctl is-active` prints "inactive" for a
        // dead unit, which a naive contains-"active" check happily matches
        expect: { stdoutMatches: "^active$" },
        retries: 3,
        intervalSeconds: 5,
        waitForSeconds: 30,
        onFailure: "escalate",
      };
    case "notify":
      return {
        type: "notify",
        sourceId: "",
        subject: "Ibrahim remediation",
        template: "{{policy.name}} ran on {{node.name}}",
        onFailure: "continue",
      };
  }
};

/** JSON textarea for a step's params — the shapes are per-action and validated server-side. */
function ParamsField({
  value,
  onChange,
  hint,
}: {
  value: Record<string, unknown> | undefined;
  onChange: (next: Record<string, unknown>) => void;
  hint: string;
}) {
  const [raw, setRaw] = useState(() => JSON.stringify(value ?? {}, null, 0));
  const [bad, setBad] = useState(false);

  return (
    <div className="space-y-1.5">
      <Label className={lblCls}>Params</Label>
      <Input
        value={raw}
        onChange={(e) => {
          setRaw(e.target.value);
          try {
            const parsed = JSON.parse(e.target.value || "{}");
            setBad(false);
            onChange(parsed as Record<string, unknown>);
          } catch {
            setBad(true);
          }
        }}
        placeholder={hint}
        className={cn("font-mono text-xs", bad && "border-error")}
      />
      <p className={cn("text-[11px]", bad ? "text-error" : "text-fg-subtle")}>
        {bad ? "Invalid JSON" : hint}
      </p>
    </div>
  );
}

function StepCard({
  step,
  index,
  onChange,
  onRemove,
}: {
  step: RemediationStep;
  index: number;
  onChange: (next: RemediationStep) => void;
  onRemove: () => void;
}) {
  const rce =
    step.type === "command" &&
    DUAL_CONTROL_ACTIONS.includes(step.action as CommandAction);

  return (
    <div className="space-y-3 rounded-lg border border-border bg-card p-3.5">
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <span className="inline-flex size-5 items-center justify-center rounded-md bg-elev-3 tabular-nums text-[11px] text-muted-foreground">
            {index + 1}
          </span>
          <Pill className="px-2 py-0 text-[11px]">{step.type}</Pill>
          {rce && <StatusPill status="error">dual control</StatusPill>}
        </div>
        <Button
          variant="ghost"
          size="icon-sm"
          className="hover:bg-error/12 hover:text-error"
          onClick={onRemove}
          aria-label="Remove step"
        >
          <Trash2 className="size-3.5" />
        </Button>
      </div>

      {step.type === "command" && (
        <div className="grid gap-3 md:grid-cols-2">
          <div className="space-y-1.5">
            <Label className={lblCls}>Action</Label>
            <Select
              value={step.action}
              onValueChange={(v) =>
                onChange({
                  ...step,
                  action: (v ?? step.action) as typeof step.action,
                })
              }
            >
              <SelectTrigger>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {STEP_ACTIONS.map((a) => (
                  <SelectItem key={a} value={a}>
                    {a}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <ParamsField
            value={step.params}
            onChange={(params) => onChange({ ...step, params })}
            hint='e.g. {"service":"nginx"}'
          />
          <div className="space-y-1.5">
            <Label className={lblCls}>
              Wait for result (s)
            </Label>
            <Input
              type="number"
              min={1}
              max={600}
              value={step.waitForSeconds}
              onChange={(e) =>
                onChange({
                  ...step,
                  waitForSeconds: Number(e.target.value) || 1,
                })
              }
            />
          </div>
          <div className="space-y-1.5">
            <Label className={lblCls}>On failure</Label>
            <Select
              value={step.onFailure}
              onValueChange={(v) =>
                onChange({
                  ...step,
                  onFailure: (v ?? "escalate") as StepFailureMode,
                })
              }
            >
              <SelectTrigger>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {FAILURE_MODES.map((m) => (
                  <SelectItem key={m} value={m}>
                    {m}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          {rce && (
            <p className="text-[11px] text-error md:col-span-2">
              This action needs a second approver on the node policy. A policy
              has no approver to name, so the step will fail closed unless dual
              control is disabled for it on the node.
            </p>
          )}
        </div>
      )}

      {step.type === "wait" && (
        <div className="space-y-1.5 md:w-48">
          <Label className={lblCls}>Seconds</Label>
          <Input
            type="number"
            min={1}
            max={3600}
            value={step.seconds}
            onChange={(e) =>
              onChange({ ...step, seconds: Number(e.target.value) || 1 })
            }
          />
        </div>
      )}

      {step.type === "verify" && (
        <div className="grid gap-3 md:grid-cols-2">
          <div className="space-y-1.5">
            <Label className={lblCls}>Check</Label>
            <Select
              value={step.action}
              onValueChange={(v) =>
                onChange({
                  ...step,
                  action: (v ?? step.action) as VerifyAction,
                })
              }
            >
              <SelectTrigger>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {VERIFY_ACTIONS.map((a) => (
                  <SelectItem key={a} value={a}>
                    {a}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <ParamsField
            value={step.params}
            onChange={(params) => onChange({ ...step, params })}
            hint='e.g. {"service":"nginx"}'
          />
          <div className="space-y-1.5">
            <Label className={lblCls}>
              stdout matches (regex)
            </Label>
            <Input
              value={step.expect.stdoutMatches ?? ""}
              onChange={(e) =>
                onChange({
                  ...step,
                  expect: {
                    ...step.expect,
                    stdoutMatches: e.target.value || undefined,
                  },
                })
              }
              placeholder="^active$"
              className="font-mono text-xs"
            />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1.5">
              <Label className={lblCls}>Retries</Label>
              <Input
                type="number"
                min={0}
                max={10}
                value={step.retries}
                onChange={(e) =>
                  onChange({ ...step, retries: Number(e.target.value) || 0 })
                }
              />
            </div>
            <div className="space-y-1.5">
              <Label className={lblCls}>
                Interval (s)
              </Label>
              <Input
                type="number"
                min={1}
                max={300}
                value={step.intervalSeconds}
                onChange={(e) =>
                  onChange({
                    ...step,
                    intervalSeconds: Number(e.target.value) || 1,
                  })
                }
              />
            </div>
          </div>
          <div className="space-y-1.5">
            <Label className={lblCls}>On failure</Label>
            <Select
              value={step.onFailure}
              onValueChange={(v) =>
                onChange({
                  ...step,
                  onFailure: (v ?? "escalate") as StepFailureMode,
                })
              }
            >
              <SelectTrigger>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {FAILURE_MODES.map((m) => (
                  <SelectItem key={m} value={m}>
                    {m}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
        </div>
      )}

      {step.type === "notify" && (
        <div className="grid gap-3 md:grid-cols-2">
          <div className="space-y-1.5">
            <Label className={lblCls}>
              Connector source id
            </Label>
            <Input
              value={step.sourceId}
              onChange={(e) => onChange({ ...step, sourceId: e.target.value })}
              placeholder="email_smtp / resend / telegram data source"
              className="text-xs"
            />
          </div>
          <div className="space-y-1.5">
            <Label className={lblCls}>Subject</Label>
            <Input
              value={step.subject}
              onChange={(e) => onChange({ ...step, subject: e.target.value })}
            />
          </div>
          <div className="space-y-1.5 md:col-span-2">
            <Label className={lblCls}>
              Message —{" "}
              {
                "{{policy.name}} {{node.name}} {{trigger.kind}} {{execution.id}}"
              }
            </Label>
            <Textarea
              value={step.template}
              onChange={(e) => onChange({ ...step, template: e.target.value })}
              rows={2}
            />
          </div>
        </div>
      )}
    </div>
  );
}

function StepList({
  title,
  steps,
  onChange,
  emptyHint,
}: {
  title: string;
  steps: RemediationStep[];
  onChange: (next: RemediationStep[]) => void;
  emptyHint: string;
}) {
  const add = (type: RemediationStep["type"]) =>
    onChange([...steps, newStep(type)]);
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <Label className={lblCls}>{title}</Label>
        <div className="flex flex-wrap gap-1">
          {(["command", "wait", "verify", "notify"] as const).map((t) => (
            <Button key={t} variant="outline" size="sm" onClick={() => add(t)}>
              <Plus className="mr-1 size-3" />
              {t}
            </Button>
          ))}
        </div>
      </div>
      {steps.length === 0 ? (
        <p className="rounded-lg border border-dashed border-border p-4 text-center text-xs text-fg-subtle">
          {emptyHint}
        </p>
      ) : (
        <div className="space-y-2">
          {steps.map((step, i) => (
            <div key={i}>
              <StepCard
                step={step}
                index={i}
                onChange={(next) =>
                  onChange(steps.map((s, j) => (j === i ? next : s)))
                }
                onRemove={() => onChange(steps.filter((_, j) => j !== i))}
              />
              {i < steps.length - 1 && (
                <div className="flex justify-center py-1">
                  <ArrowDown className="size-3 text-fg-subtle" />
                </div>
              )}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

export function PolicyForm({ policy }: { policy?: RemediationPolicy | null }) {
  const router = useRouter();
  const create = useCreatePolicy();
  const update = useUpdatePolicy();
  const nodes = useInfraNodes();
  const rules = useAlertRules();
  const workspaceSlug = useWorkspaceSlug();

  // seeded from the loaded policy — the page only mounts this once the query has
  // resolved, and keys it by id, so there is no effect to re-sync
  const [name, setName] = useState(policy?.name ?? "");
  const [description, setDescription] = useState(policy?.description ?? "");
  const [enabled, setEnabled] = useState(policy?.enabled ?? true);
  const [dryRun, setDryRun] = useState(policy?.dryRun ?? true);
  const [trigger, setTrigger] = useState<RemediationTrigger>(
    policy?.trigger ?? { kind: "manual" },
  );
  const [target, setTarget] = useState<RemediationTarget>(
    policy?.target ?? { kind: "all" },
  );
  const [steps, setSteps] = useState<RemediationStep[]>(
    policy?.steps ?? [newStep("command")],
  );
  const [escalation, setEscalation] = useState<RemediationStep[]>(
    policy?.escalation ?? [],
  );
  const [cooldownSeconds, setCooldown] = useState(policy?.cooldownSeconds ?? 300);
  const [maxPerWindow, setMaxPerWindow] = useState(policy?.maxPerWindow ?? 3);
  const [windowSeconds, setWindowSeconds] = useState(policy?.windowSeconds ?? 3600);
  const [maxNodes, setMaxNodes] = useState(policy?.maxNodes ?? 1);
  const [liveConfirm, setLiveConfirm] = useState(false);

  const preview = useTargetPreview(target);
  const matched = preview.data?.items ?? [];
  const overCap = matched.length > maxNodes;

  const wentLive = policy?.dryRun === true && !dryRun;
  const goingLiveFresh = !policy && !dryRun;
  const needsLiveConfirm = (wentLive || goingLiveFresh) && !liveConfirm;

  const body: CreatePolicyInput = useMemo(
    () => ({
      name: name.trim(),
      description,
      enabled,
      dryRun,
      trigger,
      target,
      steps,
      escalation: escalation.length > 0 ? escalation : null,
      cooldownSeconds,
      maxPerWindow,
      windowSeconds,
      maxNodes,
    }),
    [
      name,
      description,
      enabled,
      dryRun,
      trigger,
      target,
      steps,
      escalation,
      cooldownSeconds,
      maxPerWindow,
      windowSeconds,
      maxNodes,
    ],
  );

  async function save() {
    if (!body.name) {
      toast.error("Name is required");
      return;
    }
    if (steps.length === 0) {
      toast.error("A policy needs at least one step");
      return;
    }
    try {
      if (policy) {
        await update.mutateAsync({ id: policy.id, body });
        toast.success("Policy saved");
      } else {
        const created = await create.mutateAsync(body);
        toast.success("Policy created");
        router.push(`/remediation/policies/${created.id}`);
      }
    } catch (err) {
      toast.error(isApiError(err) ? err.message : "Failed to save the policy");
    }
  }

  const pending = create.isPending || update.isPending;

  return (
    <Frame
      crumbs={[workspaceSlug, "auto-fix", policy ? policy.name : "new policy"]}
      right={
        <StatusPill status={!enabled ? "neutral" : dryRun ? "info" : "warn"}>
          {!enabled ? "disabled" : dryRun ? "shadow" : "live"}
        </StatusPill>
      }
    >
      {/* identity */}
      <Section title="Identity" className="grid gap-3 md:grid-cols-2">
          <div className="space-y-1.5">
            <Label className={lblCls}>Name</Label>
            <Input
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="Restart nginx when it dies"
            />
          </div>
          <div className="space-y-1.5">
            <Label className={lblCls}>Description</Label>
            <Input
              value={description}
              onChange={(e) => setDescription(e.target.value)}
            />
          </div>
      </Section>

      {/* trigger */}
      <Section
        title="Trigger"
        help={
          <>
            What starts a run. `schedule` runs on every cron tick, no condition;
            `manual` policies only run from the Run button.
          </>
        }
        className="grid gap-3 md:grid-cols-3"
      >
          <div className="space-y-1.5">
            <Label className={lblCls}>Trigger</Label>
            <Select
              value={trigger.kind}
              onValueChange={(v) => {
                if (v === "alert")
                  setTrigger({ kind: "alert", alertRuleId: "", on: "fired" });
                else if (v === "metric")
                  setTrigger({ kind: "metric", condition: {} });
                else if (v === "schedule")
                  setTrigger({ kind: "schedule", cron: "0 3 * * *", timezone: "UTC" });
                else setTrigger({ kind: "manual" });
              }}
            >
              <SelectTrigger>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="alert">When an alert rule fires</SelectItem>
                <SelectItem value="schedule">On a schedule (cron)</SelectItem>
                <SelectItem value="manual">Manual only</SelectItem>
              </SelectContent>
            </Select>
          </div>
          {trigger.kind === "alert" && (
            <>
              <div className="space-y-1.5">
                <Label className={lblCls}>Alert rule</Label>
                <Select
                  value={trigger.alertRuleId || null}
                  onValueChange={(v) =>
                    setTrigger({ ...trigger, alertRuleId: v ?? "" })
                  }
                >
                  <SelectTrigger>
                    <SelectValue placeholder="Select a rule" />
                  </SelectTrigger>
                  <SelectContent>
                    {(rules.data?.items ?? []).map((r) => (
                      <SelectItem key={r.id} value={r.id}>
                        {r.name}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-1.5">
                <Label className={lblCls}>On</Label>
                <Select
                  value={trigger.on}
                  onValueChange={(v) =>
                    setTrigger({
                      ...trigger,
                      on: (v ?? "fired") as "fired" | "resolved",
                    })
                  }
                >
                  <SelectTrigger>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="fired">fired</SelectItem>
                    <SelectItem value="resolved">resolved</SelectItem>
                  </SelectContent>
                </Select>
              </div>
            </>
          )}
          {trigger.kind === "schedule" && (
            <>
              <div className="space-y-1.5">
                <Label className={lblCls}>Cron</Label>
                <Input
                  className="font-mono"
                  value={trigger.cron}
                  onChange={(e) => setTrigger({ ...trigger, cron: e.target.value })}
                  placeholder="0 3 * * *"
                />
              </div>
              <div className="space-y-1.5">
                <Label className={lblCls}>Timezone</Label>
                <Input
                  value={trigger.timezone}
                  onChange={(e) => setTrigger({ ...trigger, timezone: e.target.value })}
                  placeholder="Asia/Kuala_Lumpur"
                />
              </div>
            </>
          )}
      </Section>

      {/* target + blast radius */}
      <Section
        title="Target"
        help={
          <>
            Resolved at trigger time — a node enrolled tomorrow is covered by a
            role-tag target without editing this policy.
          </>
        }
        className="space-y-3"
      >
          <div className="grid gap-3 md:grid-cols-3">
            <div className="space-y-1.5">
              <Label className={lblCls}>Target</Label>
              <Select
                value={target.kind}
                onValueChange={(v) => {
                  if (v === "node") setTarget({ kind: "node", nodeIds: [] });
                  else if (v === "roleTag")
                    setTarget({ kind: "roleTag", tags: [] });
                  else setTarget({ kind: "all" });
                }}
              >
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="node">Specific nodes</SelectItem>
                  <SelectItem value="roleTag">By role tag</SelectItem>
                  <SelectItem value="all">Every enrolled node</SelectItem>
                </SelectContent>
              </Select>
            </div>
            {target.kind === "roleTag" && (
              <div className="space-y-1.5">
                <Label className={lblCls}>Role tags (comma separated)</Label>
                <Input
                  value={target.tags.join(", ")}
                  onChange={(e) =>
                    setTarget({
                      kind: "roleTag",
                      tags: e.target.value
                        .split(",")
                        .map((s) => s.trim())
                        .filter(Boolean),
                    })
                  }
                  placeholder="web, edge"
                />
              </div>
            )}
            <div className="space-y-1.5">
              <Label className={lblCls}>Max nodes per trigger</Label>
              <Input
                type="number"
                min={1}
                max={200}
                value={maxNodes}
                onChange={(e) => setMaxNodes(Number(e.target.value) || 1)}
              />
            </div>
          </div>

          {target.kind === "node" && (
            <div className="flex flex-wrap gap-1.5">
              {(nodes.data?.items ?? []).map((n) => {
                const picked = target.nodeIds.includes(n.id);
                return (
                  <button
                    key={n.id}
                    type="button"
                    onClick={() =>
                      setTarget({
                        kind: "node",
                        nodeIds: picked
                          ? target.nodeIds.filter((i) => i !== n.id)
                          : [...target.nodeIds, n.id],
                      })
                    }
                    className={cn(
                      "rounded-full border px-2.5 py-1 text-xs transition-colors duration-200",
                      picked
                        ? "border-primary/60 bg-primary/12 text-primary"
                        : "border-border bg-elev-3 text-muted-foreground hover:border-border-strong hover:text-foreground",
                    )}
                  >
                    {n.name}
                  </button>
                );
              })}
            </div>
          )}

          {/* the number that matters: what this actually touches right now */}
          <div className="rounded-lg border border-border bg-card p-3.5 text-xs">
            {preview.isLoading ? (
              <span className="flex items-center gap-2 text-muted-foreground">
                <Loader2 className="size-3 animate-spin" /> Resolving target…
              </span>
            ) : (
              <>
                <p className="flex flex-wrap items-center gap-2 font-medium text-foreground">
                  <StatusPill status={overCap ? "warn" : matched.length > 0 ? "ok" : "neutral"}>
                    {overCap ? "over cap" : "blast radius"}
                  </StatusPill>
                  Matches {matched.length} online node
                  {matched.length === 1 ? "" : "s"}
                  {overCap
                    ? ` — only the first ${maxNodes} will run per trigger`
                    : ""}
                </p>
                {matched.length > 0 && (
                  <p className="mt-1.5 text-muted-foreground">
                    {matched
                      .slice(0, 12)
                      .map((n) => n.name)
                      .join(", ")}
                    {matched.length > 12 ? ` +${matched.length - 12} more` : ""}
                  </p>
                )}
              </>
            )}
          </div>
      </Section>

      {/* steps */}
      <Section
        title="Steps"
        help={
          <>
            Run in order against every targeted node. A failing step follows its
            own on-failure mode; `escalate` runs the escalation branch.
          </>
        }
        className="space-y-6"
      >
          <StepList
            title="Steps"
            steps={steps}
            onChange={setSteps}
            emptyHint="Add at least one step."
          />
          <div className="border-t border-border" />
          <StepList
            title="Escalation"
            steps={escalation}
            onChange={setEscalation}
            emptyHint="Runs when a step set to `escalate` fails. Without it, such a failure ends the run as failed."
          />
      </Section>

      {/* guards */}
      <Section
        title="Guards"
        help={
          <>
            What stops a restart loop from becoming an outage of its own.
          </>
        }
        className="grid gap-3 md:grid-cols-3"
      >
          <div className="space-y-1.5">
            <Label className={lblCls}>Cooldown (s)</Label>
            <Input
              type="number"
              min={0}
              value={cooldownSeconds}
              onChange={(e) => setCooldown(Number(e.target.value) || 0)}
            />
          </div>
          <div className="space-y-1.5">
            <Label className={lblCls}>Max runs per window</Label>
            <Input
              type="number"
              min={1}
              value={maxPerWindow}
              onChange={(e) => setMaxPerWindow(Number(e.target.value) || 1)}
            />
          </div>
          <div className="space-y-1.5">
            <Label className={lblCls}>Window (s)</Label>
            <Input
              type="number"
              min={60}
              value={windowSeconds}
              onChange={(e) => setWindowSeconds(Number(e.target.value) || 60)}
            />
          </div>
      </Section>

      {/* mode */}
      <Section title="Mode" className="space-y-3">
          <div className="flex items-center gap-6">
            <label className="flex items-center gap-2 text-[13px] text-foreground">
              <input
                type="checkbox"
                checked={enabled}
                onChange={(e) => setEnabled(e.target.checked)}
              />
              Enabled
            </label>
            <label className="flex items-center gap-2 text-[13px] text-foreground">
              <input
                type="checkbox"
                checked={dryRun}
                onChange={(e) => setDryRun(e.target.checked)}
              />
              Shadow mode (dry run)
            </label>
          </div>
          {dryRun ? (
            <p className="text-xs text-muted-foreground">
              Runs are logged in full and issue nothing. Leave this on until the
              execution log reads the way you expect.
            </p>
          ) : (
            <div className="space-y-2 rounded-lg border border-border bg-card p-3.5">
              <p className="flex items-center gap-2 text-xs font-medium text-foreground">
                <AlertTriangle className="size-3.5 shrink-0 text-warn" />
                This policy will run commands as root on{" "}
                {Math.min(matched.length, maxNodes)} host
                {Math.min(matched.length, maxNodes) === 1 ? "" : "s"} without a
                human in the loop.
              </p>
              <label className="flex items-center gap-2 text-xs text-muted-foreground">
                <input
                  type="checkbox"
                  checked={liveConfirm}
                  onChange={(e) => setLiveConfirm(e.target.checked)}
                />
                I have reviewed the steps and the blast radius.
              </label>
            </div>
          )}
      </Section>

      {/* actions — sticky so a long step list never hides Save */}
      <div className="sticky bottom-0 -mx-3 -mb-3 flex justify-end gap-2 border-t border-border bg-card/95 px-3 py-3 backdrop-blur sm:-mx-4 sm:-mb-4 sm:px-4">
        <Button variant="outline" render={<Link href="/remediation" />}>
          Cancel
        </Button>
        {/* the one brand CTA on this screen */}
        <Button className="cta" onClick={save} disabled={pending || needsLiveConfirm}>
          {pending ? <Loader2 className="mr-2 size-4 animate-spin" /> : null}
          {policy ? "Save" : "Create"}
        </Button>
      </div>
    </Frame>
  );
}
