"use client";

// WORKFLOW_DAG W7 — definition history.
//
// Two questions, one panel: "what changed between Tuesday and Thursday, when it
// started failing" and "put it back". The diff is a TEXT diff of the YAML rather
// than a structural comparison of two task arrays, because a structural diff
// reports "everything changed" the moment task ordering moves, which is exactly
// when a reviewer needs it to be precise.

import { useState } from "react";
import { History, Loader2, RotateCcw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Meta, StatusPill, confirmAction } from "@/components/ops";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { cn } from "@/lib/utils";
import { toast } from "@/components/api/toast";
import { isApiError } from "@/lib/api";
import { useRollbackWorkflow, useWorkflowVersion, useWorkflowVersions } from "@/hooks/api/useWorkflows";
import type { Workflow } from "@/lib/api/endpoints/workflows";

export function VersionHistory({
  workflow,
  open,
  onOpenChange,
  onRolledBack,
}: {
  workflow: Workflow;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onRolledBack: (next: Workflow) => void;
}) {
  const versions = useWorkflowVersions(open ? workflow.id : undefined);
  const [selected, setSelected] = useState<number | null>(null);
  const rollback = useRollbackWorkflow();

  const items = versions.data?.items ?? [];
  // diff against the version immediately below it: "what did this save change"
  // is the question a history list is actually asked
  const previous = selected !== null ? items.find((v) => v.version < selected)?.version : undefined;
  const detail = useWorkflowVersion(open ? workflow.id : undefined, selected, previous);

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-4xl">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <History className="size-4 text-fg-subtle" />
            History of {workflow.name}
          </DialogTitle>
          <DialogDescription>
            A version is cut when the program changes. Every run pins the version it executed, so
            editing the graph never rewrites the history of what already ran.
          </DialogDescription>
        </DialogHeader>

        <div className="grid min-h-[22rem] grid-cols-1 gap-3 sm:grid-cols-[220px_1fr]">
          <div className="max-h-48 space-y-0.5 sm:max-h-[26rem] overflow-y-auto pr-1">
            {versions.isLoading && (
              <div className="flex items-center gap-2 p-2 text-xs text-fg-subtle">
                <Loader2 className="size-3.5 animate-spin" /> Loading…
              </div>
            )}
            {items.map((v) => (
              <button
                key={v.version}
                onClick={() => setSelected(v.version)}
                aria-pressed={selected === v.version}
                className={cn(
                  "w-full rounded-md px-2.5 py-2 text-left transition-colors duration-200 hover:bg-elev-3",
                  selected === v.version && "bg-elev-3",
                )}
              >
                <div className="flex items-center justify-between gap-2">
                  <span
                    className={cn(
                      "text-xs font-medium tabular-nums",
                      selected === v.version ? "text-foreground" : "text-muted-foreground",
                    )}
                  >
                    v{v.version}
                  </span>
                  {v.version === workflow.version && <StatusPill status="ok">current</StatusPill>}
                </div>
                <div className="mt-0.5 truncate text-[11px] text-muted-foreground">{v.note || "saved"}</div>
                <Meta
                  className="block truncate"
                  parts={[
                    new Date(v.createdAt).toLocaleString(),
                    `${v.taskCount} task${v.taskCount === 1 ? "" : "s"}`,
                  ]}
                />
              </button>
            ))}
            {!versions.isLoading && items.length === 0 && (
              <p className="p-2 text-xs text-muted-foreground">No versions recorded yet.</p>
            )}
          </div>

          <div className="min-w-0 flex flex-col">
            {selected === null ? (
              <div className="flex flex-1 items-center justify-center rounded-lg border border-dashed border-border text-xs text-fg-subtle">
                Pick a version to see what it changed.
              </div>
            ) : (
              <>
                <div className="flex items-center justify-between gap-2 pb-2">
                  <span className="tabular-nums text-xs text-muted-foreground">
                    {detail.data?.diff
                      ? `v${detail.data.diff.from} → v${detail.data.diff.to}`
                      : `v${selected} (the first version)`}
                  </span>
                  <Button
                    variant="outline"
                    size="sm"
                    className="h-7"
                    disabled={rollback.isPending || selected === workflow.version}
                    onClick={async () => {
                      if (
                        !(await confirmAction({
                          title: `Roll ${workflow.name} back to v${selected}?`,
                          description: `The v${selected} definition is saved as a new version and becomes the one that runs. Later versions stay in the history.`,
                          confirmLabel: `Roll back to v${selected}`,
                        }))
                      )
                        return;
                      void rollback
                        .mutateAsync({ id: workflow.id, version: selected })
                        .then((next) => {
                          onRolledBack(next);
                          toast.success(`Rolled back to v${selected} (saved as v${next.version})`);
                          onOpenChange(false);
                        })
                        .catch((e) =>
                          toast.error(isApiError(e) ? e.message : "Could not roll back"),
                        );
                    }}
                  >
                    {rollback.isPending ? (
                      <Loader2 className="size-3.5 animate-spin" />
                    ) : (
                      <RotateCcw className="size-3.5" />
                    )}
                    Roll back to v{selected}
                  </Button>
                </div>
                <pre className="max-h-[24rem] flex-1 overflow-auto rounded-lg border border-border bg-elev-2 p-3 font-mono text-[11px] leading-5 text-muted-foreground">
                  {(detail.data?.diff?.patch ?? detail.data?.source ?? "")
                    .split("\n")
                    .map((line, i) => (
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
              </>
            )}
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}
