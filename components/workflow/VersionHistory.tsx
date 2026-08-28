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
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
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
      <DialogContent className="max-w-4xl">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <History className="h-4 w-4" />
            History of {workflow.name}
          </DialogTitle>
          <DialogDescription>
            A version is cut when the program changes. Every run pins the version it executed, so
            editing the graph never rewrites the history of what already ran.
          </DialogDescription>
        </DialogHeader>

        <div className="grid grid-cols-[220px_1fr] gap-4 min-h-[22rem]">
          <div className="space-y-1 overflow-y-auto max-h-[26rem] pr-1">
            {versions.isLoading && (
              <div className="flex items-center gap-2 p-2 text-xs text-muted-foreground">
                <Loader2 className="h-3.5 w-3.5 animate-spin" /> Loading…
              </div>
            )}
            {items.map((v) => (
              <button
                key={v.version}
                onClick={() => setSelected(v.version)}
                className={cn(
                  "w-full rounded-md border px-2.5 py-2 text-left transition-colors",
                  selected === v.version
                    ? "border-primary bg-primary/10"
                    : "border-border/60 hover:border-border",
                )}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-semibold">v{v.version}</span>
                  {v.version === workflow.version && (
                    <Badge variant="outline" className="border-emerald-500 text-emerald-500 text-[9px]">
                      current
                    </Badge>
                  )}
                </div>
                <div className="mt-0.5 truncate text-[11px] text-muted-foreground">{v.note || "saved"}</div>
                <div className="text-[10px] text-muted-foreground">
                  {new Date(v.createdAt).toLocaleString()} · {v.taskCount} task
                  {v.taskCount === 1 ? "" : "s"}
                </div>
              </button>
            ))}
            {!versions.isLoading && items.length === 0 && (
              <p className="p-2 text-xs text-muted-foreground">No versions recorded yet.</p>
            )}
          </div>

          <div className="min-w-0 flex flex-col">
            {selected === null ? (
              <div className="flex flex-1 items-center justify-center text-xs text-muted-foreground">
                Pick a version to see what it changed.
              </div>
            ) : (
              <>
                <div className="flex items-center justify-between gap-2 pb-2">
                  <span className="text-xs text-muted-foreground">
                    {detail.data?.diff
                      ? `v${detail.data.diff.from} → v${detail.data.diff.to}`
                      : `v${selected} (the first version)`}
                  </span>
                  <Button
                    variant="outline"
                    size="sm"
                    className="h-7"
                    disabled={rollback.isPending || selected === workflow.version}
                    onClick={() =>
                      void rollback
                        .mutateAsync({ id: workflow.id, version: selected })
                        .then((next) => {
                          onRolledBack(next);
                          toast.success(`Rolled back to v${selected} (saved as v${next.version})`);
                          onOpenChange(false);
                        })
                        .catch((e) =>
                          toast.error(isApiError(e) ? e.message : "Could not roll back"),
                        )
                    }
                  >
                    {rollback.isPending ? (
                      <Loader2 className="mr-2 h-3.5 w-3.5 animate-spin" />
                    ) : (
                      <RotateCcw className="mr-2 h-3.5 w-3.5" />
                    )}
                    Roll back to v{selected}
                  </Button>
                </div>
                <pre className="flex-1 overflow-auto rounded-md border border-border/60 bg-muted/20 p-3 font-mono text-[11px] leading-relaxed max-h-[24rem]">
                  {(detail.data?.diff?.patch ?? detail.data?.source ?? "")
                    .split("\n")
                    .map((line, i) => (
                      <div
                        key={i}
                        className={cn(
                          line.startsWith("+") && "text-emerald-400",
                          line.startsWith("-") && "text-destructive",
                          line === "…" && "text-muted-foreground",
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
