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
import { isApiError } from "@/lib/api";
import { cn } from "@/lib/utils";

/** Compact topbar indicator — only renders when actuation is actually halted. */
export function KillSwitchIndicator() {
  const { data } = useRemediationSettings();
  if (!data?.killSwitch) return null;
  return (
    <span
      className="flex items-center gap-1.5 rounded-full border border-destructive bg-destructive/10 px-2.5 py-1 text-[11px] font-medium text-destructive"
      title={data.killSwitchReason ?? "Automated actuation is halted"}
    >
      <ShieldOff className="h-3 w-3" />
      Actuation halted
    </span>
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
      <div className="flex items-center gap-2 rounded-lg border border-border/60 p-4 text-sm text-muted-foreground">
        <Loader2 className="h-4 w-4 animate-spin" /> Loading actuation state…
      </div>
    );
  }

  return (
    <>
      <div
        className={cn(
          "flex flex-wrap items-center justify-between gap-4 rounded-lg border p-4",
          halted
            ? "border-destructive bg-destructive/10"
            : "border-border/60 bg-card",
          className,
        )}
      >
        <div className="flex items-start gap-3">
          {halted ? (
            <ShieldOff className="mt-0.5 h-5 w-5 shrink-0 text-destructive" />
          ) : (
            <ShieldCheck className="mt-0.5 h-5 w-5 shrink-0 text-emerald-500" />
          )}
          <div className="space-y-1">
            <p
              className={cn(
                "text-sm font-medium",
                halted && "text-destructive",
              )}
            >
              {halted
                ? "Automated actuation is halted"
                : "Automated actuation is live"}
            </p>
            <p className="text-xs text-muted-foreground">
              {halted
                ? "Policies, rule-triggered workflows, and scheduled commands are blocked. Operators can still issue commands by hand."
                : "Enabled policies can issue signed commands to their target nodes."}
            </p>
            {halted && data?.killSwitchAt && (
              <p className="text-xs text-muted-foreground">
                Since {new Date(data.killSwitchAt).toLocaleString()}
                {data.killSwitchReason ? ` — ${data.killSwitchReason}` : ""}
              </p>
            )}
          </div>
        </div>

        <div className="flex items-center gap-2">
          {!halted && (
            <Input
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              placeholder="Reason (optional)"
              className="h-9 w-52"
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
                <Loader2 className="mr-2 h-4 w-4 animate-spin" />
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
                <Loader2 className="mr-2 h-4 w-4 animate-spin" />
              ) : null}
              Resume
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}

/** Shared label for a step/execution status chip. */
export function StatusBadge({ status }: { status: string }) {
  const tone: Record<string, string> = {
    succeeded: "border-emerald-500 text-emerald-500",
    running: "border-primary text-primary",
    escalated: "border-amber-500 text-amber-500",
    skipped: "border-border text-muted-foreground",
    failed: "border-destructive text-destructive",
  };
  return (
    <span
      className={cn(
        "inline-flex rounded-full border px-2 py-0.5 text-[11px] font-medium",
        tone[status] ?? "border-border text-muted-foreground",
      )}
    >
      {status}
    </span>
  );
}
