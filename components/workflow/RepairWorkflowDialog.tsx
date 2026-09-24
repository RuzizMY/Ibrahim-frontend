"use client";

// WORKFLOW_DAG W9 Level 1 follow-up — AI repair.
//
// The failed tasks' errors and log tails go to the model with the workflow's
// current YAML; what comes back is a DIFF. Nothing is written until the
// operator applies it, and applying is the ordinary code-tier save: it cuts a
// version, so a bad fix is one rollback away in the version history.
//
// "Not fixable in the definition" is a first-class answer. A connector that is
// down or a credential that was rotated is not something a YAML edit should
// paper over, and the dialog shows that diagnosis instead of a guess.

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { AlertTriangle, CheckCircle2, FlaskConical, Loader2, Stethoscope, Wand2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { toast } from "@/components/api/toast";
import { Meta, Notice, Pill } from "@/components/ops";
import { isApiError } from "@/lib/api";
import { cn } from "@/lib/utils";
import {
  useRepairWorkflowRun,
  useRunWorkflow,
  useSaveWorkflowSource,
  useWorkflow,
} from "@/hooks/api/useWorkflows";
import type { WorkflowRepairResult } from "@/lib/api/endpoints/workflows";

type Outcome =
  | { kind: "proposal"; result: WorkflowRepairResult }
  | { kind: "diagnosis"; message: string }
  | { kind: "error"; message: string };

export function RepairWorkflowDialog({
  workflowId,
  runId,
  open,
  onOpenChange,
}: {
  workflowId: string;
  runId: string;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const router = useRouter();
  const repair = useRepairWorkflowRun();
  const save = useSaveWorkflowSource();
  const runM = useRunWorkflow();
  const workflow = useWorkflow(workflowId);
  const [outcome, setOutcome] = useState<Outcome | null>(null);
  const [applied, setApplied] = useState(false);

  const analyze = async () => {
    setOutcome(null);
    setApplied(false);
    try {
      setOutcome({ kind: "proposal", result: await repair.mutateAsync({ id: workflowId, runId }) });
    } catch (e) {
      if (isApiError(e) && e.code === "generation_unsatisfiable") {
        setOutcome({ kind: "diagnosis", message: e.message });
      } else {
        setOutcome({ kind: "error", message: isApiError(e) ? e.message : "The model could not be reached" });
      }
    }
  };

  // one analysis per opening — reopening the dialog asks again, since the
  // workflow may have been edited in between
  useEffect(() => {
    if (open) void analyze();
    else setOutcome(null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  const proposal = outcome?.kind === "proposal" ? outcome.result : null;
  const stale = proposal !== null && workflow.data !== undefined && workflow.data.version !== proposal.baseVersion;

  const apply = async () => {
    if (!proposal) return;
    try {
      await save.mutateAsync({
        id: workflowId,
        source: proposal.yaml,
        note: `AI repair of run ${runId.slice(0, 8)}`,
      });
      setApplied(true);
      toast.success("Fix applied as a new version");
    } catch (e) {
      toast.error(isApiError(e) ? e.message : "Could not apply the fix");
    }
  };

  const dryRun = async () => {
    try {
      const res = await runM.mutateAsync({ id: workflowId, dryRun: true });
      onOpenChange(false);
      router.push(`/workflows/runs/${res.runId}`);
    } catch (e) {
      toast.error(isApiError(e) ? e.message : "Could not start the dry run");
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-3xl">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2 text-base font-semibold tracking-tight">
            <Stethoscope className="size-4 text-fg-subtle" />
            Fix with AI
          </DialogTitle>
          <DialogDescription>
            The failed tasks&apos; errors and logs are sent to the assistant model with the current
            definition. You get a diff to review — nothing changes until you apply it, and applying
            cuts a version you can roll back.
          </DialogDescription>
        </DialogHeader>

        <div className="min-h-[8rem] space-y-3">
          {repair.isPending && (
            <div className="flex items-center gap-2 py-8 text-[13px] text-muted-foreground">
              <Loader2 className="size-4 animate-spin" />
              Reading the failure and drafting a fix…
            </div>
          )}

          {outcome?.kind === "diagnosis" && (
            <Notice tone="info" icon={<Stethoscope />}>
              <p className="font-medium">The definition is not the problem.</p>
              <p className="mt-0.5">{outcome.message}</p>
            </Notice>
          )}

          {outcome?.kind === "error" && (
            <Notice tone="warn" icon={<AlertTriangle />}>
              {outcome.message}
            </Notice>
          )}

          {proposal && (
            <>
              <div className="flex flex-wrap items-center gap-2">
                {proposal.failedTasks.map((t) => (
                  <Pill key={t} className="px-2 py-0 font-mono text-[11px]">
                    {t}
                  </Pill>
                ))}
                <Meta
                  parts={[
                    proposal.model.name,
                    `against v${proposal.baseVersion}`,
                    proposal.attempts > 1 ? `valid after ${proposal.attempts} tries` : null,
                  ]}
                />
              </div>

              {proposal.unchanged ? (
                <Notice tone="info" icon={<CheckCircle2 />}>
                  The model found nothing to change in the definition. Retrying the failed tasks may be
                  enough — or the cause is in the data the run read.
                </Notice>
              ) : (
                <pre className="max-h-[24rem] overflow-auto rounded-lg border border-border bg-elev-2 p-3 font-mono text-[11px] leading-5 text-muted-foreground">
                  {proposal.diff.split("\n").map((line, i) => (
                    <div
                      key={i}
                      className={cn(
                        line.startsWith("+") && "text-ok",
                        line.startsWith("-") && "text-error",
                        line === "…" && "text-fg-subtle",
                      )}
                    >
                      {line || " "}
                    </div>
                  ))}
                </pre>
              )}

              {proposal.warnings.map((w) => (
                <p key={w} className="flex items-start gap-1.5 text-[11px] text-warn">
                  <AlertTriangle className="mt-0.5 size-3 shrink-0" />
                  {w}
                </p>
              ))}
              {stale && (
                <Notice tone="warn" icon={<AlertTriangle />}>
                  The workflow changed since this fix was drafted (now v{workflow.data?.version}).
                  Analyze again before applying.
                </Notice>
              )}
              {proposal.readOnly && (
                <Notice tone="info" icon={<AlertTriangle />}>
                  This workflow is defined in a git repository — make the change there and sync.
                </Notice>
              )}
            </>
          )}
        </div>

        <DialogFooter>
          <Button variant="ghost" size="sm" onClick={() => onOpenChange(false)}>
            Close
          </Button>
          <Button variant="outline" size="sm" disabled={repair.isPending} onClick={analyze}>
            <Wand2 className="size-3.5" />
            Analyze again
          </Button>
          {applied ? (
            <Button size="sm" disabled={runM.isPending} onClick={dryRun}>
              {runM.isPending ? <Loader2 className="size-3.5 animate-spin" /> : <FlaskConical className="size-3.5" />}
              Dry run the fix
            </Button>
          ) : (
            <Button
              size="sm"
              disabled={!proposal || proposal.unchanged || proposal.readOnly || stale || save.isPending}
              onClick={apply}
            >
              {save.isPending && <Loader2 className="size-3.5 animate-spin" />}
              Apply as new version
            </Button>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
