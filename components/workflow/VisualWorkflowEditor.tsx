"use client";

// WORKFLOW_DAG W1 — the visual editor, rebuilt over `tasks[]`.
//
// Before W1 this file derived a trigger, a source, a transform and ONE action
// from the canvas and threw the rest away ("the canvas is a drawing, not a
// program"). Now the canvas nodes ARE the TaskSpecs: they round-trip through the
// API unchanged, and `graph` carries nothing but node positions.
//
// Opening a workflow authored before W1 loads its COMPILED tasks, so the legacy
// three-step line appears as the three-task graph the engine actually runs; the
// first save writes it back as a real DAG.

import { useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import {
  AlertTriangle,
  CalendarClock,
  CalendarRange,
  Code2,
  History,
  LayoutGrid,
  Loader2,
  Save,
  ShieldCheck,
} from "lucide-react";
import { DagCanvas, type Positions } from "@/components/workflow/DagCanvas";
import { BackfillDialog } from "@/components/workflow/BackfillDialog";
import { DslEditor } from "@/components/workflow/DslEditor";
import { WebhookUrlField } from "@/components/workflow/WebhookUrlField";
import { VersionHistory } from "@/components/workflow/VersionHistory";
import { validateTasks } from "@/components/workflow/dag-utils";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { toast } from "@/components/api/toast";
import { isApiError } from "@/lib/api";
import { useAlertRules } from "@/hooks/api/useAlerts";
import {
  useApproveExecutors,
  useCreateWorkflow,
  useUpdateWorkflow,
  useWorkflows,
} from "@/hooks/api/useWorkflows";
import type {
  CreateWorkflowInput,
  SupportTriggerEvent,
  TaskSpec,
  UpdateWorkflowInput,
  Workflow,
  WorkflowTrigger,
} from "@/lib/api/endpoints/workflows";

/** `graph` is presentation only — v2 stores node positions and nothing else. */
interface GraphV2 {
  version: 2;
  positions: Positions;
}

function positionsOf(graph: Record<string, unknown> | null): Positions {
  const g = graph as Partial<GraphV2> | null;
  if (g && g.version === 2 && g.positions && typeof g.positions === "object") return g.positions;
  return {}; // pre-W1 layouts describe nodes that no longer exist — auto-layout instead
}

const STARTER_TASK: TaskSpec = {
  id: "notify",
  name: "Notify",
  needs: [],
  run: { kind: "action", action: { type: "webhook", url: "", method: "POST", bodyTemplate: "" } },
  onFailure: "fail",
};

/** WORKFLOW_DAG W7 — a template hands the canvas a starting graph. */
export interface EditorSeed {
  name: string;
  trigger: WorkflowTrigger;
  tasks: TaskSpec[];
}

export function VisualWorkflowEditor({
  workflow,
  seed,
}: {
  workflow?: Workflow | null;
  seed?: EditorSeed;
}) {
  const router = useRouter();
  const createWorkflow = useCreateWorkflow();
  const updateWorkflow = useUpdateWorkflow();
  const alertRules = useAlertRules().data?.items ?? [];
  const otherWorkflows = useWorkflows().data?.items ?? [];

  const [current, setCurrent] = useState<Workflow | null>(workflow ?? null);
  const [name, setName] = useState(workflow?.name ?? seed?.name ?? "Untitled workflow");
  const [trigger, setTrigger] = useState<WorkflowTrigger>(
    workflow?.trigger ?? seed?.trigger ?? { type: "schedule", cron: "0 8 * * *" },
  );
  const [tasks, setTasks] = useState<TaskSpec[]>(
    () => workflow?.tasks ?? workflow?.compiledTasks ?? seed?.tasks ?? [STARTER_TASK],
  );
  const [positions, setPositions] = useState<Positions>(() => positionsOf(workflow?.graph ?? null));
  const [maxParallelTasks, setMaxParallelTasks] = useState(workflow?.maxParallelTasks ?? 4);
  const [maxActiveRuns, setMaxActiveRuns] = useState(workflow?.maxActiveRuns ?? 1);
  // W6 — time semantics live next to the trigger, because that is what they modify
  const [catchup, setCatchup] = useState(workflow?.catchup ?? false);
  const [expectedDurationMs, setExpectedDurationMs] = useState<number | null>(
    workflow?.expectedDurationMs ?? null,
  );
  const approveExecutors = useApproveExecutors();
  const [savedId, setSavedId] = useState<string | null>(workflow?.id ?? null);

  // W7 — the canvas and the code tab are two editors on ONE object; the panels
  // below are the lifecycle surfaces that only make sense once it is saved
  const [tab, setTab] = useState<"canvas" | "code">("canvas");
  const [backfillOpen, setBackfillOpen] = useState(false);
  const [historyOpen, setHistoryOpen] = useState(false);
  const [dirty, setDirty] = useState(false);

  // No sync-from-props effect: the edit page mounts this only once its workflow
  // resolved, and keys it by id — so seeding state at mount is the whole story.
  const issues = useMemo(() => validateTasks(tasks), [tasks]);
  const saving = createWorkflow.isPending || updateWorkflow.isPending;

  const markDirty = <T,>(setter: (v: T) => void) => (value: T) => {
    setDirty(true);
    setter(value);
  };

  /** Adopt a graph the API produced (code save, rollback, git sync). */
  const adopt = (next: Workflow) => {
    setCurrent(next);
    setName(next.name);
    setTrigger(next.trigger);
    setTasks(next.tasks ?? next.compiledTasks ?? []);
    setMaxParallelTasks(next.maxParallelTasks);
    setMaxActiveRuns(next.maxActiveRuns);
    setCatchup(next.catchup);
    setExpectedDurationMs(next.expectedDurationMs);
    setDirty(false);
  };

  const handleSave = async () => {
    if (!name.trim()) {
      toast.error("Give the workflow a name.");
      return;
    }
    if (issues.length > 0) {
      toast.error(issues[0]);
      return;
    }
    const graph: GraphV2 = { version: 2, positions };
    const body: CreateWorkflowInput = {
      name: name.trim(),
      trigger,
      tasks,
      maxParallelTasks,
      maxActiveRuns,
      catchup,
      expectedDurationMs,
      // the DAG owns every step now: the legacy single action must not linger and
      // silently run a second time
      action: null,
      graph: graph as unknown as Record<string, unknown>,
    };
    try {
      if (savedId) {
        const updated = await updateWorkflow.mutateAsync({ id: savedId, body: body as UpdateWorkflowInput });
        setCurrent(updated);
        setDirty(false);
        toast.success(`Workflow saved (v${updated.version})`);
      } else {
        const created = await createWorkflow.mutateAsync(body);
        setSavedId(created.id);
        setCurrent(created);
        setDirty(false);
        toast.success("Workflow created");
        router.push("/workflows");
      }
    } catch (e) {
      toast.error(isApiError(e) ? e.message : "Failed to save workflow");
    }
  };

  return (
    <div className="flex-1 flex flex-col h-full min-h-0 overflow-hidden bg-background">
      <div className="flex h-12 items-center justify-between gap-3 border-b border-border px-4 shrink-0">
        <div className="flex items-center gap-3 min-w-0">
          <Input
            value={name}
            onChange={(e) => setName(e.target.value)}
            className="h-7 w-56 text-sm font-semibold"
          />
          <TriggerPicker
            trigger={trigger}
            onChange={markDirty(setTrigger)}
            // only the SAVED trigger owns a token; a picker still set to webhook
            // from an unsaved edit has no URL to show yet
            webhookUrl={current?.trigger.type === "webhook" ? current.webhookUrl : null}
            alertRules={alertRules.map((a) => ({ id: a.id, name: a.name }))}
            workflows={otherWorkflows
              .filter((w) => w.id !== savedId)
              .map((w) => ({ id: w.id, name: w.name }))}
          />
          {/* W6 — catchup only means anything for a trigger that HAS intervals */}
          {(trigger.type === "schedule" || trigger.type === "interval") && (
            <Button
              variant={catchup ? "default" : "outline"}
              size="sm"
              className="h-7 px-2 text-[11px] shrink-0"
              title="Run the intervals a paused or late schedule missed, throttled as a backfill"
              onClick={() => {
                setDirty(true);
                setCatchup((v) => !v);
              }}
            >
              <CalendarClock className="mr-1 h-3 w-3" />
              Catchup {catchup ? "on" : "off"}
            </Button>
          )}
          <div className="flex items-center gap-1.5">
            <Label className="text-[11px] text-muted-foreground whitespace-nowrap">Parallel</Label>
            <Input
              type="number"
              min={1}
              max={32}
              value={maxParallelTasks}
              onChange={(e) => setMaxParallelTasks(Math.min(32, Math.max(1, Number(e.target.value) || 1)))}
              className="h-7 w-16 text-xs font-mono"
              title="Ready tasks this workflow runs at once"
            />
          </div>
          {/* W4 — capacity, not the frozen 1 */}
          <div className="flex items-center gap-1.5">
            <Label className="text-[11px] text-muted-foreground whitespace-nowrap">Active runs</Label>
            <Input
              type="number"
              min={1}
              max={32}
              value={maxActiveRuns}
              onChange={(e) => setMaxActiveRuns(Math.min(32, Math.max(1, Number(e.target.value) || 1)))}
              className="h-7 w-14 text-xs font-mono"
              title="Runs of this workflow allowed in flight at once"
            />
          </div>
          {/* W6 SLA — minutes here, milliseconds on the wire: nobody types 1800000 */}
          <div className="flex items-center gap-1.5">
            <Label className="text-[11px] text-muted-foreground whitespace-nowrap">SLA (min)</Label>
            <Input
              type="number"
              min={1}
              value={expectedDurationMs === null ? "" : Math.round(expectedDurationMs / 60_000)}
              placeholder="—"
              onChange={(e) => {
                setDirty(true);
                const minutes = Number(e.target.value);
                setExpectedDurationMs(e.target.value === "" || !minutes ? null : minutes * 60_000);
              }}
              className="h-7 w-16 text-xs font-mono"
              title="A run past this is flagged late — it is never killed for it"
            />
          </div>
          <Badge variant="outline" className="text-[10px] shrink-0">
            {tasks.length} task{tasks.length === 1 ? "" : "s"}
          </Badge>
          {issues.length > 0 && (
            <Badge
              variant="outline"
              className="border-amber-500 text-amber-500 text-[10px] shrink-0"
              title={issues.join("\n")}
            >
              <AlertTriangle className="mr-1 h-3 w-3" />
              {issues.length} issue{issues.length === 1 ? "" : "s"}
            </Badge>
          )}
        </div>
        <div className="flex items-center gap-2 shrink-0">
          {/* W7 — canvas and code are two views of ONE object; both need a saved
              workflow to address, which is why they appear after the first save */}
          {savedId && (
            <div className="flex items-center rounded-md border border-border p-0.5">
              {(["canvas", "code"] as const).map((t) => (
                <Button
                  key={t}
                  variant={tab === t ? "default" : "ghost"}
                  size="sm"
                  className="h-6 px-2 text-[11px] capitalize"
                  onClick={() => setTab(t)}
                >
                  {t === "canvas" ? (
                    <LayoutGrid className="mr-1 h-3 w-3" />
                  ) : (
                    <Code2 className="mr-1 h-3 w-3" />
                  )}
                  {t}
                </Button>
              ))}
            </div>
          )}
          {savedId && (
            <>
              <Button
                variant="ghost"
                size="sm"
                className="h-7 px-2 text-[11px]"
                onClick={() => setHistoryOpen(true)}
                title="Definition history and rollback"
              >
                <History className="mr-1 h-3 w-3" />v{current?.version ?? 1}
              </Button>
              <Button
                variant="ghost"
                size="sm"
                className="h-7 px-2 text-[11px]"
                onClick={() => setBackfillOpen(true)}
                title="Re-run a range of intervals"
              >
                <CalendarRange className="mr-1 h-3 w-3" />
                Backfill
              </Button>
            </>
          )}
          <Button variant="ghost" size="sm" className="h-7" onClick={() => router.push("/workflows")}>
            Cancel
          </Button>
          <Button size="sm" className="h-7" onClick={handleSave} disabled={saving}>
            {saving ? (
              <Loader2 className="mr-2 h-3.5 w-3.5 animate-spin" />
            ) : (
              <Save className="mr-2 h-3.5 w-3.5" />
            )}
            {saving ? "Saving…" : savedId ? "Save changes" : "Save workflow"}
          </Button>
        </div>
      </div>

      {/* W5 dual control — a graph that runs on a host is inert until a second admin signs it off */}
      {workflow?.executorApproval?.required && !workflow.executorApproval.approved && (
        <div className="flex items-center justify-between gap-3 border-b border-destructive/40 bg-destructive/5 px-4 py-2 shrink-0">
          <p className="text-xs text-destructive">
            {workflow.executorApproval.stale
              ? `These tasks changed since they were approved (${workflow.executorApproval.taskIds.join(", ")}) — runs fail closed until an admin re-approves.`
              : `${workflow.executorApproval.taskIds.join(", ")} run on a Fleet Agents host. A second admin must approve this graph before it can run.`}
          </p>
          <Button
            variant="outline"
            size="sm"
            className="h-7 shrink-0"
            disabled={approveExecutors.isPending || !savedId}
            onClick={() => {
              void approveExecutors
                .mutateAsync(savedId!)
                .then(() => toast.success("Workflow approved to run on hosts"))
                .catch((e) => toast.error(isApiError(e) ? e.message : "Failed to approve"));
            }}
          >
            <ShieldCheck className="mr-2 h-3.5 w-3.5" />
            Approve
          </Button>
        </div>
      )}

      {issues.length > 0 && (
        <div className="border-b border-amber-500/40 bg-amber-500/5 px-4 py-2 text-xs text-amber-500 shrink-0">
          {issues.slice(0, 3).join(" · ")}
          {issues.length > 3 && ` · +${issues.length - 3} more`}
        </div>
      )}

      {tab === "code" && savedId && current ? (
        <DslEditor
          workflow={current}
          dirty={dirty}
          onSaveCanvas={handleSave}
          onApplied={(next) => {
            adopt(next);
            setTab("canvas");
          }}
        />
      ) : (
        <DagCanvas
          tasks={tasks}
          positions={positions}
          onTasks={markDirty(setTasks)}
          onPositions={setPositions}
        />
      )}

      {savedId && current && (
        <>
          <BackfillDialog
            workflowId={savedId}
            workflowName={current.name}
            open={backfillOpen}
            onOpenChange={setBackfillOpen}
          />
          <VersionHistory
            workflow={current}
            open={historyOpen}
            onOpenChange={setHistoryOpen}
            onRolledBack={adopt}
          />
        </>
      )}
    </div>
  );
}

/** Compact trigger control — the one workflow-level setting the canvas cannot express. */
function TriggerPicker({
  trigger,
  onChange,
  webhookUrl,
  alertRules,
  workflows,
}: {
  trigger: WorkflowTrigger;
  onChange: (t: WorkflowTrigger) => void;
  webhookUrl?: string | null;
  alertRules: { id: string; name: string }[];
  workflows: { id: string; name: string }[];
}) {
  return (
    <div className="flex items-center gap-1.5">
      <Select
        value={trigger.type}
        onValueChange={(v) => {
          switch (v) {
            case "interval":
              onChange({ type: "interval", everySeconds: 300 });
              break;
            case "webhook":
              onChange({ type: "webhook" });
              break;
            case "alert":
              onChange({ type: "alert", alertRuleId: alertRules[0]?.id ?? "", on: "fired" });
              break;
            case "workflow":
              onChange({ type: "workflow", workflowId: workflows[0]?.id ?? "", on: "success" });
              break;
            case "support":
              onChange({ type: "support", event: "case.created" });
              break;
            default:
              onChange({ type: "schedule", cron: "0 8 * * *" });
          }
        }}
      >
        <SelectTrigger className="h-7 w-32 text-xs">
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          <SelectItem value="schedule">Schedule</SelectItem>
          <SelectItem value="interval">Interval</SelectItem>
          <SelectItem value="webhook">Webhook</SelectItem>
          <SelectItem value="alert">On alert</SelectItem>
          {/* W6 — fires when the upstream settles, carrying its interval */}
          <SelectItem value="workflow">After a workflow</SelectItem>
          {/* PLAN_10 Phase 5 — support domain events */}
          <SelectItem value="support">Support case</SelectItem>
        </SelectContent>
      </Select>

      {trigger.type === "schedule" && (
        <Input
          value={trigger.cron}
          onChange={(e) => onChange({ type: "schedule", cron: e.target.value })}
          className="h-7 w-32 text-xs font-mono"
        />
      )}
      {trigger.type === "webhook" && <WebhookUrlField url={webhookUrl} variant="inline" />}
      {trigger.type === "interval" && (
        <Input
          type="number"
          min={5}
          value={trigger.everySeconds}
          onChange={(e) => onChange({ type: "interval", everySeconds: Number(e.target.value) || 300 })}
          className="h-7 w-24 text-xs font-mono"
        />
      )}
      {trigger.type === "alert" && (
        <Select
          value={trigger.alertRuleId}
          onValueChange={(v) => onChange({ type: "alert", alertRuleId: v ?? "", on: trigger.on })}
        >
          <SelectTrigger className="h-7 w-44 text-xs">
            <SelectValue placeholder={alertRules.length ? "Select a rule" : "No alert rules yet"} />
          </SelectTrigger>
          <SelectContent>
            {alertRules.map((a) => (
              <SelectItem key={a.id} value={a.id} className="text-xs">
                {a.name}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      )}
      {trigger.type === "workflow" && (
        <>
          <Select
            value={trigger.workflowId}
            onValueChange={(v) => onChange({ type: "workflow", workflowId: v ?? "", on: trigger.on })}
          >
            <SelectTrigger className="h-7 w-44 text-xs">
              <SelectValue placeholder={workflows.length ? "Select a workflow" : "No other workflows"} />
            </SelectTrigger>
            <SelectContent>
              {workflows.map((w) => (
                <SelectItem key={w.id} value={w.id} className="text-xs">
                  {w.name}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          <Select
            value={trigger.on}
            onValueChange={(v) =>
              onChange({
                type: "workflow",
                workflowId: trigger.workflowId,
                on: (v as "success") ?? "success",
              })
            }
          >
            <SelectTrigger className="h-7 w-28 text-xs">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="success">on success</SelectItem>
              <SelectItem value="failure">on failure</SelectItem>
              <SelectItem value="any">on any</SelectItem>
            </SelectContent>
          </Select>
        </>
      )}
      {trigger.type === "support" && (
        <>
          <Select
            value={trigger.event}
            onValueChange={(v) =>
              onChange({ ...trigger, event: (v as SupportTriggerEvent) ?? "case.created" })
            }
          >
            <SelectTrigger className="h-7 w-44 text-xs">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="case.created">Case created</SelectItem>
              <SelectItem value="case.updated">Case updated</SelectItem>
              <SelectItem value="message.received">Message received</SelectItem>
              <SelectItem value="sla.breached">SLA breached</SelectItem>
              <SelectItem value="diagnostic.received">Diagnostic received</SelectItem>
            </SelectContent>
          </Select>
          <Select
            value={trigger.priority ?? "any"}
            onValueChange={(v) =>
              onChange({ ...trigger, priority: v && v !== "any" ? v : undefined })
            }
          >
            <SelectTrigger className="h-7 w-28 text-xs">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="any">any priority</SelectItem>
              <SelectItem value="P1">P1 only</SelectItem>
              <SelectItem value="P2">P2 only</SelectItem>
              <SelectItem value="P3">P3 only</SelectItem>
              <SelectItem value="P4">P4 only</SelectItem>
            </SelectContent>
          </Select>
        </>
      )}
    </div>
  );
}
