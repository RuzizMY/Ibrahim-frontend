"use client";

// Workspace kill-switch (PLAN_2 §2.6, P4).
//
// Halts every automated actuation path — remediation policies, rule-triggered
// workflow node-commands, scheduled commands — while leaving observability and
// operator-issued commands alive. Turning it ON is one click on purpose: the whole
// value of a big red button is that you do not have to think at 3am. Turning it OFF
// is the guarded direction, because that is the one that lets the robots move again.

import { useState } from "react";
import { Loader2, ShieldOff, ShieldCheck } from "lucide-react";
import { toast } from "@/components/api/toast";

import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  useRemediationSettings,
  useSetKillSwitch,
} from "@/hooks/api/useRemediation";
import { StatusDot, StatusPill, statusTone, type Status } from "@/components/ops";
import { isApiError } from "@/lib/api";
import { cn } from "@/lib/utils";

/** Compact topbar indicator — only renders when actuation is actually halted. */
export function KillSwitchIndicator() {
  const { data } = useRemediationSettings();
  if (!data?.killSwitch) return null;
  return (
    <StatusPill
      status="error"
      className="gap-1.5"
      title={data.killSwitchReason ?? "Automated actuation is halted"}
    >
      <ShieldOff className="size-3" />
      actuation halted
    </StatusPill>
  );
}

export function KillSwitchPanel({ className }: { className?: string }) {
  const { data, isLoading } = useRemediationSettings();
  const setSwitch = useSetKillSwitch();
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [reason, setReason] = useState("");

  const halted = data?.killSwitch === true;

  async function halt() {
    try {
      await setSwitch.mutateAsync({
        killSwitch: true,
        reason: reason.trim() || undefined,
      });
      toast.success("Automated actuation halted");
      setReason("");
    } catch (err) {
      toast.error(
        isApiError(err) ? err.message : "Failed to set the kill-switch",
      );
    }
  }

  async function resume() {
    try {
      await setSwitch.mutateAsync({ killSwitch: false });
      toast.success("Automated actuation resumed");
      setConfirmOpen(false);
    } catch (err) {
      toast.error(
        isApiError(err) ? err.message : "Failed to clear the kill-switch",
      );
    }
  }

  if (isLoading) {
    return (
      <div className="surface-highlight flex items-center gap-2 rounded-lg border border-border bg-card p-4 text-[13px] text-muted-foreground">
        <Loader2 className="size-4 animate-spin text-fg-subtle" /> Loading actuation state…
      </div>
    );
  }

  return (
    <>
      {/* State is a dot + chip, never a red card: colour means state, and the
          halted state still reads at a glance from the pill and the dot. */}
      <div
        className={cn(
          "surface-highlight flex flex-wrap items-center justify-between gap-4 rounded-lg border border-border bg-card p-4",
          className,
        )}
      >
        <div className="flex min-w-0 items-start gap-3">
          <span className="mt-0.5 flex size-8 shrink-0 items-center justify-center rounded-md border border-border bg-elev-2">
            {halted ? (
              <ShieldOff className="size-4 text-error" />
            ) : (
              <ShieldCheck className="size-4 text-ok" />
            )}
          </span>
          <div className="min-w-0 space-y-1">
            <div className="flex flex-wrap items-center gap-2">
              <p className="text-[13px] font-medium text-foreground">
                {halted
                  ? "Automated actuation is halted"
                  : "Automated actuation is live"}
              </p>
              <StatusPill status={halted ? "error" : "ok"} className="gap-1.5">
                <StatusDot status={halted ? "error" : "ok"} pulse={halted} />
                {halted ? "halted" : "live"}
              </StatusPill>
            </div>
            <p className="text-xs text-muted-foreground">
              {halted
                ? "Policies, rule-triggered workflows, and scheduled commands are blocked. Operators can still issue commands by hand."
                : "Enabled policies can issue signed commands to their target nodes."}
            </p>
            {halted && data?.killSwitchAt && (
              <p className="tabular-nums text-[11px] text-fg-subtle">
                Since {new Date(data.killSwitchAt).toLocaleString()}
                {data.killSwitchReason ? ` — ${data.killSwitchReason}` : ""}
              </p>
            )}
          </div>
        </div>

        <div className="flex w-full flex-wrap items-center gap-2 sm:w-auto">
          {!halted && (
            <Input
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              placeholder="Reason (optional)"
              className="h-9 w-full sm:w-52"
            />
          )}
          {halted ? (
            <Button
              variant="outline"
              onClick={() => setConfirmOpen(true)}
              disabled={setSwitch.isPending}
            >
              Resume actuation
            </Button>
          ) : (
            <Button
              variant="destructive"
              onClick={halt}
              disabled={setSwitch.isPending}
            >
              {setSwitch.isPending ? (
                <Loader2 className="mr-2 size-4 animate-spin" />
              ) : null}
              Halt all actuation
            </Button>
          )}
        </div>
      </div>

      <Dialog open={confirmOpen} onOpenChange={setConfirmOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Resume automated actuation?</DialogTitle>
            <DialogDescription>
              Enabled policies will start issuing commands to their target nodes
              again on the next evaluation. Anything that fired while the switch
              was on was recorded as skipped and will not be replayed.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="outline" onClick={() => setConfirmOpen(false)}>
              Cancel
            </Button>
            <Button onClick={resume} disabled={setSwitch.isPending}>
              {setSwitch.isPending ? (
                <Loader2 className="mr-2 size-4 animate-spin" />
              ) : null}
              Resume
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}

/** Step / execution status → state tone. `running` is in flight, not healthy. */
const RUN_STATUS: Record<string, Status> = {
  succeeded: "ok",
  running: "deploy",
  escalated: "warn",
  skipped: "neutral",
  failed: "error",
};

/** Shared label for a step/execution status chip. */
export function StatusBadge({ status, className }: { status: string; className?: string }) {
  return (
    <StatusPill
      status={RUN_STATUS[status] ?? statusTone(status)}
      className={cn("w-[74px] justify-center", className)}
    >
      {status}
    </StatusPill>
  );
}
