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
import { Meta, Panel, StatusDot, StatusPill } from "@/components/ops";
import { isApiError } from "@/lib/api";
import { cn } from "@/lib/utils";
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
      <DialogContent className="sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <CalendarRange className="size-4 text-fg-subtle" />
            Backfill {workflowName}
          </DialogTitle>
          <DialogDescription>
            Each interval in the window becomes its own run, carrying the window of data it is
            responsible for — so a task written against <span>run.interval</span> loads
            the right day, not today.
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-4">
          {/* The gaps are the reason anyone opens this dialog — show them first,
              in the same place the repair is started from. */}
          <IntervalCoverage workflowId={workflowId} />

          <Separator />

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label className="text-xs text-fg-subtle">From</Label>
              <Input
                type="datetime-local"
                value={from}
                onChange={(e) => {
                  setFrom(e.target.value);
                  setPlan(null);
                }}
                className="h-8 text-xs tabular-nums"
              />
            </div>
            <div className="space-y-1.5">
              <Label className="text-xs text-fg-subtle">To</Label>
              <Input
                type="datetime-local"
                value={to}
                onChange={(e) => {
                  setTo(e.target.value);
                  setPlan(null);
                }}
                className="h-8 text-xs tabular-nums"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <div className="space-y-1.5">
              <Label className="text-xs text-fg-subtle">Runs at once</Label>
              <Input
                type="number"
                min={1}
                max={32}
                value={maxParallel}
                onChange={(e) => setMaxParallel(Math.min(32, Math.max(1, Number(e.target.value) || 1)))}
                className="h-8 text-xs tabular-nums"
              />
              <p className="text-[11px] text-fg-subtle">
                The backfill&apos;s own throttle, not the workflow&apos;s.
              </p>
            </div>
            <div className="space-y-1.5">
              <Label className="text-xs text-fg-subtle">Order</Label>
              <Button
                variant="outline"
                size="sm"
                className="h-8 w-full justify-start text-xs"
                onClick={() => setNewestFirst((v) => !v)}
              >
                {newestFirst ? "Newest first" : "Oldest first"}
              </Button>
              <p className="text-[11px] text-fg-subtle">Repair the recent data first.</p>
            </div>
            <div className="space-y-1.5">
              <Label className="text-xs text-fg-subtle">Already covered</Label>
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
              <p className="text-[11px] text-fg-subtle">
                Intervals with a successful run.
              </p>
            </div>
          </div>

          {plan && (
            <Panel
              title={
                <span className="text-2xl font-semibold tracking-tight tabular-nums">
                  {plan.totalRuns}
                  <span className="ml-1 text-xs font-normal text-fg-subtle">
                    run{plan.totalRuns === 1 ? "" : "s"}
                  </span>
                </span>
              }
              meta={
                <span className="flex items-center gap-1.5">
                  {plan.alreadyCovered > 0 && (
                    <StatusPill status="ok">{plan.alreadyCovered} already covered</StatusPill>
                  )}
                  {plan.truncated && <StatusPill status="warn">capped — narrow the window</StatusPill>}
                </span>
              }
            >
              <div className="max-h-32 space-y-0.5 overflow-y-auto tabular-nums text-[11px] text-muted-foreground">
                {plan.intervals.slice(0, 12).map((i) => (
                  <div key={i.end}>
                    {i.start.slice(0, 16).replace("T", " ")}
                    <span className="text-fg-subtle"> → </span>
                    {i.end.slice(0, 16).replace("T", " ")}
                  </div>
                ))}
                {plan.totalRuns > 12 && <div className="text-fg-subtle">… and {plan.totalRuns - 12} more</div>}
              </div>
            </Panel>
          )}

          {backfills.data && backfills.data.items.length > 0 && (
            <>
              <Separator />
              <div className="space-y-2">
                <Label className="text-xs text-fg-subtle">Recent backfills</Label>
                <div className="max-h-48 space-y-1.5 overflow-y-auto">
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
            {planBackfill.isPending && <Loader2 className="size-3.5 animate-spin" />}
            Preview
          </Button>
          <Button size="sm" onClick={handleRun} disabled={!plan || createBackfill.isPending}>
            {createBackfill.isPending ? (
              <Loader2 className="size-3.5 animate-spin" />
            ) : (
              <Play className="size-3.5" />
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

  const successPct = Math.round(((p?.success ?? 0) / total) * 100);

  return (
    <div className="space-y-1.5 rounded-lg border border-border bg-elev-2 p-2.5">
      <div className="flex items-center justify-between gap-2">
        <div className="flex min-w-0 items-center gap-2">
          <StatusPill
            status={backfill.status === "running" ? "deploy" : backfill.status === "done" ? "ok" : "neutral"}
            className="w-[74px] justify-center"
          >
            {backfill.status}
          </StatusPill>
          <span className="truncate tabular-nums text-[11px] text-muted-foreground">
            {backfill.from.slice(0, 10)}
            <span className="text-fg-subtle"> → </span>
            {backfill.to.slice(0, 10)}
          </span>
        </div>
        {backfill.status === "running" && (
          <Button
            variant="ghost"
            size="icon"
            className="size-6 shrink-0 text-fg-subtle hover:text-foreground"
            aria-label="Cancel backfill"
            disabled={cancel.isPending}
            onClick={() =>
              void cancel
                .mutateAsync({ id: workflowId, backfillId: backfill.id })
                .then(() => toast.success("Backfill canceled"))
                .catch((e) => toast.error(isApiError(e) ? e.message : "Could not cancel"))
            }
          >
            <X className="size-3" />
          </Button>
        )}
      </div>
      <div className="h-1.5 w-full overflow-hidden rounded-full bg-elev-3">
        <div
          className={cn(
            "h-full rounded-full transition-[width] duration-700 ease-out-expo",
            backfill.status === "running" ? "bg-deploy" : "bg-ok",
          )}
          style={{ width: `${successPct}%` }}
        />
      </div>
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-fg-subtle">
        <Meta parts={[`${done}/${total} settled`]} />
        {(p?.error ?? 0) > 0 && (
          <span className="inline-flex items-center gap-1.5 tabular-nums text-error">
            <StatusDot status="error" />
            {p!.error} failed
          </span>
        )}
        {(p?.running ?? 0) > 0 && (
          <span className="inline-flex items-center gap-1.5 tabular-nums text-deploy">
            <StatusDot status="deploy" pulse />
            {p!.running} running
          </span>
        )}
        {(p?.pending ?? 0) > 0 && <span className="tabular-nums">{p!.pending} not released yet</span>}
      </div>
    </div>
  );
}
