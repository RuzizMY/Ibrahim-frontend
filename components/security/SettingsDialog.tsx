"use client";

// BURPSUITE Phase 4 — what bounds an active run in this workspace, and the one
// switch an admin holds: whether anything may send requests to production.
import { Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Notice, confirmAction } from "@/components/ops";
import { toast } from "@/components/api/toast";
import { useSecurityRole, useSecuritySettings, useUpdateSecuritySettings } from "@/hooks/api/useSecurity";
import { isApiError } from "@/lib/api/errors";
import { SECURITY_DIALOG_WIDE, categoryLabel } from "./shared";

export function SettingsDialog({ onClose }: { onClose: () => void }) {
  const { canApprove } = useSecurityRole();
  const { data, isLoading, error } = useSecuritySettings();
  const update = useUpdateSecuritySettings();

  const toggle = async () => {
    if (!data) return;
    const next = !data.allowProductionActive;
    if (
      next &&
      !(await confirmAction({
        title: "Allow active checks against production targets?",
        description:
          "Every such run will still need an approved target and an explicit confirmation, but requests will reach live systems.",
        confirmLabel: "Allow on production",
        tone: "danger",
      }))
    )
      return;
    update.mutate(
      { allowProductionActive: next },
      {
        onSuccess: () => toast.info(next ? "Active checks against production are now allowed" : "Active checks against production are off"),
        onError: (err) => toast.error(isApiError(err) ? err.message : "Could not change the setting"),
      },
    );
  };

  return (
    <Dialog open onOpenChange={(next) => !next && onClose()}>
      <DialogContent className={SECURITY_DIALOG_WIDE}>
        <DialogHeader>
          <DialogTitle>Security testing settings</DialogTitle>
          <DialogDescription>What an active run is held to in this workspace.</DialogDescription>
        </DialogHeader>
        {isLoading && <p className="text-xs text-fg-subtle">Loading…</p>}
        {error && <p className="text-xs text-error">{isApiError(error) ? error.message : "Could not load the settings"}</p>}
        {data && (
          <div className="space-y-3 text-[13px]">
            <div className="rounded-lg border border-border bg-elev-2 p-3.5">
              <div className="flex items-start justify-between gap-4">
                <div className="min-w-0">
                  <p className="text-xs font-medium text-foreground">Active checks against production</p>
                  <p className="mt-1 text-xs text-muted-foreground">
                    Off: a run may send requests only to development, staging and custom targets. Passive runs send nothing, so they are
                    never affected.
                  </p>
                </div>
                <Button
                  variant="outline"
                  size="sm"
                  className="h-8 shrink-0 text-xs"
                  role="switch"
                  aria-checked={data.allowProductionActive}
                  disabled={!canApprove || update.isPending}
                  onClick={toggle}
                >
                  {update.isPending && <Loader2 className="mr-1.5 size-3.5 animate-spin" />}
                  {data.allowProductionActive ? "Allowed — turn off" : "Off — allow"}
                </Button>
              </div>
              {!canApprove && <p className="mt-2 text-xs text-fg-subtle">Only a workspace admin can change this.</p>}
            </div>
            {data.allowProductionActive && <Notice tone="warn">Production targets can receive active checks. Each run still asks for confirmation.</Notice>}

            <dl className="grid grid-cols-[170px_1fr] gap-x-3 gap-y-1.5 rounded-lg border border-border bg-elev-2 p-3.5 text-xs">
              <dt className="text-fg-subtle">Methods a run may send</dt>
              <dd className="font-mono text-foreground">{data.limits.methods.join(" ")}</dd>
              <dt className="text-fg-subtle">Requests per run</dt>
              <dd className="tabular-nums text-foreground">at most {data.limits.maxRequestsPerRun}</dd>
              <dt className="text-fg-subtle">Authentication checks</dt>
              <dd className="tabular-nums text-foreground">at most {data.limits.maxAuthProbes} per run</dd>
              <dt className="text-fg-subtle">Runs at once</dt>
              <dd className="tabular-nums text-foreground">{data.limits.maxConcurrentRuns} per workspace, one per target</dd>
              <dt className="text-fg-subtle">Request timeout</dt>
              <dd className="tabular-nums text-foreground">{(data.limits.requestTimeoutMs / 1000).toFixed(0)} s</dd>
              <dt className="text-fg-subtle">Checks that send</dt>
              <dd className="text-foreground">{data.limits.executableCategories.map(categoryLabel).join(" · ")}</dd>
            </dl>
            <p className="text-xs text-fg-subtle">These limits are set by the deployment. A target&apos;s own requests-per-second is set on the target.</p>
          </div>
        )}
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>
            Close
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
