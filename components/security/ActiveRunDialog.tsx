"use client";

// BURPSUITE Phase 4 — the gate in front of a run that sends requests. It says
// exactly what will be sent and where, and it does not start on a single click:
// the target's name is typed, and production asks once more.
import { useState } from "react";
import { Loader2, Send } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Notice } from "@/components/ops";
import { useSecurityRole, useSecuritySettings } from "@/hooks/api/useSecurity";
import type { SecurityTarget } from "@/lib/api/endpoints/security";
import { SECURITY_DIALOG_WIDE } from "./shared";

export function ActiveRunDialog({
  target,
  activeCount,
  passiveCount,
  pending,
  onConfirm,
  onClose,
}: {
  target: SecurityTarget;
  /** the most requests the selected checks send between them */
  activeCount: number;
  passiveCount: number;
  pending: boolean;
  onConfirm: (confirmProduction: boolean) => void;
  onClose: () => void;
}) {
  const { canApprove } = useSecurityRole();
  const settings = useSecuritySettings();
  const [typed, setTyped] = useState("");
  const [production, setProduction] = useState(false);

  const isProduction = target.environment === "production";
  const productionOff = isProduction && settings.data?.allowProductionActive === false;
  const limits = settings.data?.limits;
  const requests = limits ? Math.min(activeCount, limits.maxRequestsPerRun) : activeCount;
  const ready = typed.trim() === target.name && (!isProduction || production) && !productionOff && !settings.isLoading;

  return (
    <Dialog open onOpenChange={(next) => !next && !pending && onClose()}>
      <DialogContent className={SECURITY_DIALOG_WIDE}>
        <DialogHeader>
          <DialogTitle>Start a live check of {target.name}?</DialogTitle>
          <DialogDescription>
            A live check sends real, read-only test requests to the app. Start one only against an app you operate or have written permission to test.
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-3 text-[13px]">
          <dl className="grid grid-cols-[110px_1fr] gap-x-3 gap-y-1.5 rounded-lg border border-border bg-elev-2 p-3.5 text-xs">
            <dt className="text-fg-subtle">Sent to</dt>
            <dd className="break-all font-mono text-foreground">{target.baseUrl}</dd>
            <dt className="text-fg-subtle">Requests</dt>
            <dd className="tabular-nums text-foreground">
              up to {requests} — a fixed number per check, no retries
              {passiveCount > 0 && <span className="text-fg-subtle"> · plus {passiveCount} safe review checks that send nothing</span>}
            </dd>
            <dt className="text-fg-subtle">Methods</dt>
            <dd className="font-mono text-foreground">{(limits?.methods ?? ["GET", "HEAD", "OPTIONS"]).join(" ")}</dd>
            <dt className="text-fg-subtle">Credentials</dt>
            <dd className="text-foreground">none — every request is sent unauthenticated, with no body</dd>
            <dt className="text-fg-subtle">Pace</dt>
            <dd className="tabular-nums text-foreground">at most {target.rateLimits.requestsPerSecond} per second, one at a time</dd>
            <dt className="text-fg-subtle">Stops if</dt>
            <dd className="text-foreground">the target answers 429 or 503 three times, stops answering, or you cancel</dd>
          </dl>
          <p className="text-xs text-fg-subtle">
            Requests carry the user agent <span className="font-mono">Ibrahim-Security-Probe/1.0</span> and the run id, so whoever operates the
            target can recognise them. Redirects are recorded, never followed.
          </p>

          {productionOff ? (
            <Notice tone="error">
              This is a production target, and this workspace does not allow active checks against production.{" "}
              {canApprove ? "You can allow it under Security → Targets → Settings." : "A workspace admin can allow it under Security → Targets → Settings."}
            </Notice>
          ) : (
            <>
              {isProduction && (
                <Notice tone="warn">
                  <label className="flex cursor-pointer items-start gap-2">
                    <input type="checkbox" className="mt-0.5 size-3.5 shrink-0 accent-primary" checked={production} onChange={(e) => setProduction(e.target.checked)} />
                    <span>This is a production target. I understand these requests go to a live system serving real users.</span>
                  </label>
                </Notice>
              )}
              <div className="space-y-1.5">
                <Label>
                  Type the target&apos;s name to confirm: <span className="font-medium text-foreground">{target.name}</span>
                </Label>
                <Input value={typed} onChange={(e) => setTyped(e.target.value)} autoComplete="off" autoFocus />
              </div>
            </>
          )}
        </div>

        <DialogFooter>
          <Button variant="outline" onClick={onClose} disabled={pending}>
            Cancel
          </Button>
          <Button onClick={() => onConfirm(isProduction)} disabled={!ready || pending}>
            {pending ? <Loader2 className="mr-1.5 size-3.5 animate-spin" /> : <Send className="mr-1.5 size-3.5" />}
            Send {requests} request{requests === 1 ? "" : "s"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
