"use client";

// WORKFLOW_DAG W6 — "re-running last month is a date range, not a script".
//
// The design rule of this dialog: the NUMBER comes before the commitment. An
// operator types a window and sees "312 runs, 40 of them already covered" before
// anything is created, because a backfill is one of the few actions in the
// product that can generate hundreds of jobs from four keystrokes.

import { useState } from "react";
import { CalendarRange, Loader2, Play, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Separator } from "@/components/ui/separator";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { toast } from "@/components/api/toast";
import { isApiError } from "@/lib/api";
import { IntervalCoverage } from "@/components/workflow/IntervalCoverage";
import {
  useBackfills,
  useCancelBackfill,
  useCreateBackfill,
  usePlanBackfill,
} from "@/hooks/api/useWorkflows";
import type { BackfillPlan, WorkflowBackfill } from "@/lib/api/endpoints/workflows";

/** `datetime-local` wants `YYYY-MM-DDTHH:mm`; the API wants an offset-carrying ISO string. */
const toIso = (local: string): string => new Date(local).toISOString();
const defaultFrom = (): string => {
  const d = new Date(Date.now() - 7 * 86_400_000);
  return d.toISOString().slice(0, 16);
};
const defaultTo = (): string => new Date().toISOString().slice(0, 16);

export function BackfillDialog({
  workflowId,
  workflowName,
  open,
  onOpenChange,
}: {
  workflowId: string;
  workflowName: string;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const [from, setFrom] = useState(defaultFrom);
  const [to, setTo] = useState(defaultTo);
  const [maxParallel, setMaxParallel] = useState(1);
  const [newestFirst, setNewestFirst] = useState(true);
  const [skipExisting, setSkipExisting] = useState(true);
  const [plan, setPlan] = useState<BackfillPlan | null>(null);

  const planBackfill = usePlanBackfill();
  const createBackfill = useCreateBackfill();
  const backfills = useBackfills(open ? workflowId : undefined);

  const body = () => ({
    id: workflowId,
    from: toIso(from),
    to: toIso(to),
    maxParallel,
    newestFirst,
    skipExisting,
  });

  const handlePlan = async () => {
    setPlan(null);
    try {
      setPlan(await planBackfill.mutateAsync(body()));
    } catch (e) {
      toast.error(isApiError(e) ? e.message : "Could not expand that window");
    }
  };

  const handleRun = async () => {
    try {
      const created = await createBackfill.mutateAsync(body());
      setPlan(null);
      toast.success(`Backfill started — ${created.totalRuns} run${created.totalRuns === 1 ? "" : "s"}`);
    } catch (e) {
      toast.error(isApiError(e) ? e.message : "Could not start the backfill");
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-2xl">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <CalendarRange className="h-4 w-4" />
            Backfill {workflowName}
          </DialogTitle>
          <DialogDescription>
            Each interval in the window becomes its own run, carrying the window of data it is
            responsible for — so a task written against <span className="font-mono">run.interval</span> loads
            the right day, not today.
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-4">
          {/* The gaps are the reason anyone opens this dialog — show them first,
              in the same place the repair is started from. */}
          <IntervalCoverage workflowId={workflowId} />

          <Separator />

          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1.5">
              <Label className="text-xs">From</Label>
              <Input
                type="datetime-local"
                value={from}
                onChange={(e) => {
                  setFrom(e.target.value);
                  setPlan(null);
                }}
                className="h-8 text-xs font-mono"
              />
            </div>
            <div className="space-y-1.5">
              <Label className="text-xs">To</Label>
              <Input
                type="datetime-local"
                value={to}
                onChange={(e) => {
                  setTo(e.target.value);
                  setPlan(null);
                }}
                className="h-8 text-xs font-mono"
              />
            </div>
          </div>

          <div className="grid grid-cols-3 gap-3">
            <div className="space-y-1.5">
              <Label className="text-xs">Runs at once</Label>
              <Input
                type="number"
                min={1}
                max={32}
                value={maxParallel}
                onChange={(e) => setMaxParallel(Math.min(32, Math.max(1, Number(e.target.value) || 1)))}
                className="h-8 text-xs font-mono"
              />
              <p className="text-[11px] text-muted-foreground">
                The backfill&apos;s own throttle, not the workflow&apos;s.
              </p>
            </div>
            <div className="space-y-1.5">
              <Label className="text-xs">Order</Label>
              <Button
                variant="outline"
                size="sm"
                className="h-8 w-full justify-start text-xs"
                onClick={() => setNewestFirst((v) => !v)}
              >
                {newestFirst ? "Newest first" : "Oldest first"}
              </Button>
              <p className="text-[11px] text-muted-foreground">Repair the recent data first.</p>
            </div>
            <div className="space-y-1.5">
              <Label className="text-xs">Already covered</Label>
              <Button
                variant="outline"
                size="sm"
                className="h-8 w-full justify-start text-xs"
                onClick={() => {
                  setSkipExisting((v) => !v);
                  setPlan(null);
                }}
              >
                {skipExisting ? "Skip them" : "Re-run them"}
              </Button>
              <p className="text-[11px] text-muted-foreground">
                Intervals with a successful run.
              </p>
            </div>
          </div>

          {plan && (
            <div className="rounded-md border border-border/60 bg-muted/30 p-3 space-y-2">
              <div className="flex items-center gap-2 flex-wrap">
                <Badge variant="outline" className="text-[10px]">
                  {plan.totalRuns} run{plan.totalRuns === 1 ? "" : "s"}
                </Badge>
                {plan.alreadyCovered > 0 && (
                  <Badge variant="outline" className="border-emerald-500 text-emerald-500 text-[10px]">
                    {plan.alreadyCovered} already covered
                  </Badge>
                )}
                {plan.truncated && (
                  <Badge variant="outline" className="border-amber-500 text-amber-500 text-[10px]">
                    capped — narrow the window
                  </Badge>
                )}
              </div>
              <div className="max-h-32 overflow-y-auto font-mono text-[11px] text-muted-foreground space-y-0.5">
                {plan.intervals.slice(0, 12).map((i) => (
                  <div key={i.end}>
                    {i.start.slice(0, 16).replace("T", " ")} → {i.end.slice(0, 16).replace("T", " ")}
                  </div>
                ))}
                {plan.totalRuns > 12 && <div>… and {plan.totalRuns - 12} more</div>}
              </div>
            </div>
          )}

          {backfills.data && backfills.data.items.length > 0 && (
            <>
              <Separator />
              <div className="space-y-2">
                <Label className="text-xs text-muted-foreground">Recent backfills</Label>
                <div className="space-y-1.5 max-h-48 overflow-y-auto">
                  {backfills.data.items.map((b) => (
                    <BackfillRow key={b.id} workflowId={workflowId} backfill={b} />
                  ))}
                </div>
              </div>
            </>
          )}
        </div>

        <DialogFooter>
          <Button variant="ghost" size="sm" onClick={() => onOpenChange(false)}>
            Close
          </Button>
          <Button variant="outline" size="sm" onClick={handlePlan} disabled={planBackfill.isPending}>
            {planBackfill.isPending && <Loader2 className="mr-2 h-3.5 w-3.5 animate-spin" />}
            Preview
          </Button>
          <Button size="sm" onClick={handleRun} disabled={!plan || createBackfill.isPending}>
            {createBackfill.isPending ? (
              <Loader2 className="mr-2 h-3.5 w-3.5 animate-spin" />
            ) : (
              <Play className="mr-2 h-3.5 w-3.5" />
            )}
            {plan ? `Run ${plan.totalRuns}` : "Preview first"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/** One backfill: a progress bar that distinguishes "not released yet" from "queued". */
function BackfillRow({ workflowId, backfill }: { workflowId: string; backfill: WorkflowBackfill }) {
  const cancel = useCancelBackfill();
  const p = backfill.progress;
  const total = Math.max(1, p?.total ?? backfill.totalRuns);
  const done = (p?.success ?? 0) + (p?.error ?? 0) + (p?.skipped ?? 0) + (p?.canceled ?? 0);

  return (
    <div className="rounded-md border border-border/60 p-2 space-y-1.5">
      <div className="flex items-center justify-between gap-2">
        <div className="min-w-0 flex items-center gap-2">
          <Badge
            variant="outline"
            className={
              backfill.status === "running"
                ? "border-sky-500 text-sky-500 text-[10px]"
                : backfill.status === "done"
                  ? "border-emerald-500 text-emerald-500 text-[10px]"
                  : "border-border text-muted-foreground text-[10px]"
            }
          >
            {backfill.status}
          </Badge>
          <span className="truncate font-mono text-[11px] text-muted-foreground">
            {backfill.from.slice(0, 10)} → {backfill.to.slice(0, 10)}
          </span>
        </div>
        {backfill.status === "running" && (
          <Button
            variant="ghost"
            size="icon"
            className="h-6 w-6 shrink-0"
            disabled={cancel.isPending}
            onClick={() =>
              void cancel
                .mutateAsync({ id: workflowId, backfillId: backfill.id })
                .then(() => toast.success("Backfill canceled"))
                .catch((e) => toast.error(isApiError(e) ? e.message : "Could not cancel"))
            }
          >
            <X className="h-3 w-3" />
          </Button>
        )}
      </div>
      <div className="h-1.5 w-full overflow-hidden rounded-full bg-muted">
        <div
          className="h-full bg-emerald-500 transition-all"
          style={{ width: `${Math.round(((p?.success ?? 0) / total) * 100)}%` }}
        />
      </div>
      <div className="flex items-center gap-2 text-[10px] text-muted-foreground">
        <span>
          {done}/{total} settled
        </span>
        {(p?.error ?? 0) > 0 && <span className="text-destructive">{p!.error} failed</span>}
        {(p?.running ?? 0) > 0 && <span className="text-sky-500">{p!.running} running</span>}
        {(p?.pending ?? 0) > 0 && <span>{p!.pending} not released yet</span>}
      </div>
    </div>
  );
}
