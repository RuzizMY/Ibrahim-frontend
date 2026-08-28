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

import { useMemo, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { AlertTriangle, ArrowDown, Loader2, Plus, Trash2 } from "lucide-react";
import { toast } from "@/components/api/toast";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Separator } from "@/components/ui/separator";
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
import { cn } from "@/lib/utils";

/** `logs` streams and never posts a result, so a policy could not observe it. */
const STEP_ACTIONS: Exclude<CommandAction, "logs">[] = [
  "restart-service",
  "stop-service",
  "start-service",
  "service-status",
  "docker-restart",
  "docker-stop",
  "docker-start",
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
    <div className="space-y-1">
      <Label className="text-xs text-muted-foreground">Params</Label>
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
        className={cn("font-mono text-xs", bad && "border-destructive")}
      />
      <p className="text-[11px] text-muted-foreground">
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
    <div className="rounded-lg border border-border/60 bg-muted/30 p-3 space-y-3">
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <span className="rounded bg-muted px-1.5 py-0.5 font-mono text-[11px] text-muted-foreground">
            {index + 1}
          </span>
          <Badge variant="outline">{step.type}</Badge>
          {rce && (
            <Badge
              variant="outline"
              className="border-destructive text-destructive"
            >
              dual control
            </Badge>
          )}
        </div>
        <Button
          variant="ghost"
          size="icon"
          onClick={onRemove}
          aria-label="Remove step"
        >
          <Trash2 className="h-4 w-4" />
        </Button>
      </div>

      {step.type === "command" && (
        <div className="grid gap-3 md:grid-cols-2">
          <div className="space-y-1">
            <Label className="text-xs text-muted-foreground">Action</Label>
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
          <div className="space-y-1">
            <Label className="text-xs text-muted-foreground">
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
          <div className="space-y-1">
            <Label className="text-xs text-muted-foreground">On failure</Label>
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
            <p className="md:col-span-2 text-[11px] text-destructive">
              This action needs a second approver on the node policy. A policy
              has no approver to name, so the step will fail closed unless dual
              control is disabled for it on the node.
            </p>
          )}
        </div>
      )}

      {step.type === "wait" && (
        <div className="space-y-1 md:w-48">
          <Label className="text-xs text-muted-foreground">Seconds</Label>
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
          <div className="space-y-1">
            <Label className="text-xs text-muted-foreground">Check</Label>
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
          <div className="space-y-1">
            <Label className="text-xs text-muted-foreground">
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
            <div className="space-y-1">
              <Label className="text-xs text-muted-foreground">Retries</Label>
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
            <div className="space-y-1">
              <Label className="text-xs text-muted-foreground">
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
          <div className="space-y-1">
            <Label className="text-xs text-muted-foreground">On failure</Label>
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
          <div className="space-y-1">
            <Label className="text-xs text-muted-foreground">
              Connector source id
            </Label>
            <Input
              value={step.sourceId}
              onChange={(e) => onChange({ ...step, sourceId: e.target.value })}
              placeholder="email_smtp / resend / telegram data source"
              className="font-mono text-xs"
            />
          </div>
          <div className="space-y-1">
            <Label className="text-xs text-muted-foreground">Subject</Label>
            <Input
              value={step.subject}
              onChange={(e) => onChange({ ...step, subject: e.target.value })}
            />
          </div>
          <div className="md:col-span-2 space-y-1">
            <Label className="text-xs text-muted-foreground">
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
      <div className="flex items-center justify-between">
        <Label>{title}</Label>
        <div className="flex gap-1">
          {(["command", "wait", "verify", "notify"] as const).map((t) => (
            <Button key={t} variant="outline" size="sm" onClick={() => add(t)}>
              <Plus className="mr-1 h-3 w-3" />
              {t}
            </Button>
          ))}
        </div>
      </div>
      {steps.length === 0 ? (
        <p className="rounded-lg border border-dashed border-border/60 p-4 text-center text-xs text-muted-foreground">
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
                  <ArrowDown className="h-3 w-3 text-muted-foreground" />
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
    <div className="space-y-6">
      {/* identity */}
      <Card>
        <CardHeader>
          <CardTitle className="text-base">Identity</CardTitle>
        </CardHeader>
        <CardContent className="grid gap-3 md:grid-cols-2">
          <div className="space-y-1">
            <Label>Name</Label>
            <Input
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="Restart nginx when it dies"
            />
          </div>
          <div className="space-y-1">
            <Label>Description</Label>
            <Input
              value={description}
              onChange={(e) => setDescription(e.target.value)}
            />
          </div>
        </CardContent>
      </Card>

      {/* trigger */}
      <Card>
        <CardHeader>
          <CardTitle className="text-base">Trigger</CardTitle>
          <CardDescription>
            What starts a run. `manual` policies only run from the Run button.
          </CardDescription>
        </CardHeader>
        <CardContent className="grid gap-3 md:grid-cols-3">
          <div className="space-y-1">
            <Label>Trigger</Label>
            <Select
              value={trigger.kind}
              onValueChange={(v) => {
                if (v === "alert")
                  setTrigger({ kind: "alert", alertRuleId: "", on: "fired" });
                else if (v === "metric")
                  setTrigger({ kind: "metric", condition: {} });
                else setTrigger({ kind: "manual" });
              }}
            >
              <SelectTrigger>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="alert">When an alert rule fires</SelectItem>
                <SelectItem value="manual">Manual only</SelectItem>
              </SelectContent>
            </Select>
          </div>
          {trigger.kind === "alert" && (
            <>
              <div className="space-y-1">
                <Label>Alert rule</Label>
                <Select
                  value={trigger.alertRuleId || undefined}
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
              <div className="space-y-1">
                <Label>On</Label>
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
        </CardContent>
      </Card>

      {/* target + blast radius */}
      <Card>
        <CardHeader>
          <CardTitle className="text-base">Target</CardTitle>
          <CardDescription>
            Resolved at trigger time — a node enrolled tomorrow is covered by a
            role-tag target without editing this policy.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-3">
          <div className="grid gap-3 md:grid-cols-3">
            <div className="space-y-1">
              <Label>Target</Label>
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
              <div className="space-y-1">
                <Label>Role tags (comma separated)</Label>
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
            <div className="space-y-1">
              <Label>Max nodes per trigger</Label>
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
                      "rounded-full border px-2.5 py-1 text-xs transition-colors",
                      picked
                        ? "border-primary bg-primary/10 text-primary"
                        : "border-border/60 text-muted-foreground",
                    )}
                  >
                    {n.name}
                  </button>
                );
              })}
            </div>
          )}

          {/* the number that matters: what this actually touches right now */}
          <div className="rounded-lg border border-border/60 bg-muted/30 p-3 text-xs">
            {preview.isLoading ? (
              <span className="flex items-center gap-2 text-muted-foreground">
                <Loader2 className="h-3 w-3 animate-spin" /> Resolving target…
              </span>
            ) : (
              <>
                <p
                  className={cn(
                    "font-medium",
                    overCap ? "text-amber-500" : "text-foreground",
                  )}
                >
                  Matches {matched.length} online node
                  {matched.length === 1 ? "" : "s"}
                  {overCap
                    ? ` — only the first ${maxNodes} will run per trigger`
                    : ""}
                </p>
                {matched.length > 0 && (
                  <p className="mt-1 text-muted-foreground">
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
        </CardContent>
      </Card>

      {/* steps */}
      <Card>
        <CardHeader>
          <CardTitle className="text-base">Steps</CardTitle>
          <CardDescription>
            Run in order against every targeted node. A failing step follows its
            own on-failure mode; `escalate` runs the escalation branch.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-6">
          <StepList
            title="Steps"
            steps={steps}
            onChange={setSteps}
            emptyHint="Add at least one step."
          />
          <Separator />
          <StepList
            title="Escalation"
            steps={escalation}
            onChange={setEscalation}
            emptyHint="Runs when a step set to `escalate` fails. Without it, such a failure ends the run as failed."
          />
        </CardContent>
      </Card>

      {/* guards */}
      <Card>
        <CardHeader>
          <CardTitle className="text-base">Guards</CardTitle>
          <CardDescription>
            What stops a restart loop from becoming an outage of its own.
          </CardDescription>
        </CardHeader>
        <CardContent className="grid gap-3 md:grid-cols-3">
          <div className="space-y-1">
            <Label>Cooldown (s)</Label>
            <Input
              type="number"
              min={0}
              value={cooldownSeconds}
              onChange={(e) => setCooldown(Number(e.target.value) || 0)}
            />
          </div>
          <div className="space-y-1">
            <Label>Max runs per window</Label>
            <Input
              type="number"
              min={1}
              value={maxPerWindow}
              onChange={(e) => setMaxPerWindow(Number(e.target.value) || 1)}
            />
          </div>
          <div className="space-y-1">
            <Label>Window (s)</Label>
            <Input
              type="number"
              min={60}
              value={windowSeconds}
              onChange={(e) => setWindowSeconds(Number(e.target.value) || 60)}
            />
          </div>
        </CardContent>
      </Card>

      {/* mode */}
      <Card>
        <CardHeader>
          <CardTitle className="text-base">Mode</CardTitle>
        </CardHeader>
        <CardContent className="space-y-3">
          <div className="flex items-center gap-6">
            <label className="flex items-center gap-2 text-sm">
              <input
                type="checkbox"
                checked={enabled}
                onChange={(e) => setEnabled(e.target.checked)}
              />
              Enabled
            </label>
            <label className="flex items-center gap-2 text-sm">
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
            <div className="space-y-2 rounded-md border border-amber-500/50 bg-amber-500/10 p-3">
              <p className="flex items-center gap-2 text-xs font-medium text-amber-500">
                <AlertTriangle className="h-3.5 w-3.5" />
                This policy will run commands as root on{" "}
                {Math.min(matched.length, maxNodes)} host
                {Math.min(matched.length, maxNodes) === 1 ? "" : "s"} without a
                human in the loop.
              </p>
              <label className="flex items-center gap-2 text-xs">
                <input
                  type="checkbox"
                  checked={liveConfirm}
                  onChange={(e) => setLiveConfirm(e.target.checked)}
                />
                I have reviewed the steps and the blast radius.
              </label>
            </div>
          )}
        </CardContent>
      </Card>

      {/* actions — sticky so a long step list never hides Save */}
      <div className="sticky bottom-0 flex justify-end gap-2 border-t border-border/60 bg-background/95 py-3 backdrop-blur">
        <Button variant="outline" render={<Link href="/remediation" />}>
          Cancel
        </Button>
        <Button onClick={save} disabled={pending || needsLiveConfirm}>
          {pending ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : null}
          {policy ? "Save" : "Create"}
        </Button>
      </div>
    </div>
  );
}
