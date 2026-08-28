"use client";

// Per-node command allowlist (PLAN_2 §2.4, P8). Admin-only on the server.
//
// Defaults deny: with no policy row a node accepts only the read-only actions. The
// mutating service actions need an explicit service list and every file action needs
// an explicit path prefix — an empty list is a deny, not a wildcard.

import { useEffect, useState } from "react";
import { Loader2, Save, ShieldAlert } from "lucide-react";
import { toast } from "@/components/api/toast";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Separator } from "@/components/ui/separator";
import { useNodePolicy, useUpdateNodePolicy } from "@/hooks/api/useInfra";
import { isApiError } from "@/lib/api";
import {
  COMMAND_ACTIONS,
  DUAL_CONTROL_ACTIONS,
  type CommandAction,
} from "@/lib/api/endpoints/infra";

/** Always available regardless of the saved list — mirrors ALWAYS_ALLOWED_ACTIONS. */
const READ_ONLY: CommandAction[] = ["logs", "service-status", "collect"];

const parseList = (raw: string): string[] =>
  raw
    .split(/[\n,]/)
    .map((s) => s.trim())
    .filter(Boolean);

export function NodePolicyEditor({ nodeId }: { nodeId: string }) {
  const policyQuery = useNodePolicy(nodeId);
  const update = useUpdateNodePolicy(nodeId);

  const [actions, setActions] = useState<CommandAction[]>([]);
  const [approval, setApproval] = useState<CommandAction[]>([]);
  const [services, setServices] = useState("");
  const [paths, setPaths] = useState("");

  const policy = policyQuery.data;
  useEffect(() => {
    if (!policy) return;
    setActions(policy.allowedActions);
    setApproval(policy.requiresApproval);
    setServices(policy.allowedServices.join(", "));
    setPaths(policy.allowedPaths.join("\n"));
  }, [policy]);

  const toggle = <T,>(list: T[], value: T): T[] =>
    list.includes(value) ? list.filter((v) => v !== value) : [...list, value];

  async function save() {
    try {
      await update.mutateAsync({
        allowedActions: actions,
        requiresApproval: approval,
        allowedServices: parseList(services),
        allowedPaths: parseList(paths),
      });
      toast.success("Policy saved");
    } catch (err) {
      toast.error(isApiError(err) ? err.message : "Failed to save policy");
    }
  }

  if (policyQuery.isLoading) {
    return (
      <div className="flex items-center gap-2 p-4 text-sm text-muted-foreground">
        <Loader2 className="h-4 w-4 animate-spin" /> Loading policy…
      </div>
    );
  }

  const droppedDualControl = DUAL_CONTROL_ACTIONS.filter(
    (a) => actions.includes(a) && !approval.includes(a),
  );

  return (
    <div className="space-y-5">
      <div className="flex items-center gap-2 text-sm">
        <span className="text-muted-foreground">Policy source:</span>
        {policy?.explicit ? (
          <Badge variant="outline" className="border-primary text-primary">
            explicit
          </Badge>
        ) : (
          <Badge variant="outline" className="border-amber-500 text-amber-500">
            defaults (read-only)
          </Badge>
        )}
      </div>

      <div className="space-y-2">
        <Label>Allowed actions</Label>
        <div className="flex flex-wrap gap-2">
          {COMMAND_ACTIONS.map((action) => {
            const locked = READ_ONLY.includes(action);
            const on = locked || actions.includes(action);
            return (
              <button
                key={action}
                type="button"
                disabled={locked}
                onClick={() => setActions((prev) => toggle(prev, action))}
                className={[
                  "rounded-md border px-2 py-1 font-mono text-xs transition-colors",
                  on
                    ? "border-primary bg-primary/10 text-primary"
                    : "border-border/60 text-muted-foreground hover:border-border",
                  locked ? "cursor-not-allowed opacity-70" : "",
                ].join(" ")}
                title={locked ? "Read-only action — always available" : undefined}
              >
                {action}
              </button>
            );
          })}
        </div>
        <p className="text-xs text-muted-foreground">
          Read-only actions ({READ_ONLY.join(", ")}) are always available and cannot be revoked.
        </p>
      </div>

      <Separator />

      <div className="grid gap-5 lg:grid-cols-2">
        <div className="space-y-2">
          <Label htmlFor="allowed-services">Allowed services</Label>
          <Input
            id="allowed-services"
            placeholder="nginx, postgresql, redis"
            value={services}
            onChange={(e) => setServices(e.target.value)}
          />
          <p className="text-xs text-muted-foreground">
            Comma-separated systemd units. Required before any *-service action will run;{" "}
            <span className="font-mono">*</span> opts the node into every service.
          </p>
        </div>

        <div className="space-y-2">
          <Label htmlFor="allowed-paths">Allowed paths</Label>
          <textarea
            id="allowed-paths"
            rows={3}
            className="w-full rounded-md border border-border/60 bg-background p-2 font-mono text-xs"
            placeholder={"/srv/app\n/var/log/myapp"}
            value={paths}
            onChange={(e) => setPaths(e.target.value)}
          />
          <p className="text-xs text-muted-foreground">
            One absolute prefix per line. A prefix matches itself and anything under it —{" "}
            <span className="font-mono">/srv/app</span> does not allow{" "}
            <span className="font-mono">/srv/apples</span>.
          </p>
        </div>
      </div>

      <Separator />

      <div className="space-y-2">
        <Label>Requires a second approver</Label>
        <div className="flex flex-wrap gap-2">
          {COMMAND_ACTIONS.map((action) => {
            const on = approval.includes(action);
            return (
              <button
                key={action}
                type="button"
                onClick={() => setApproval((prev) => toggle(prev, action))}
                className={[
                  "rounded-md border px-2 py-1 font-mono text-xs transition-colors",
                  on
                    ? "border-destructive bg-destructive/10 text-destructive"
                    : "border-border/60 text-muted-foreground hover:border-border",
                ].join(" ")}
              >
                {action}
              </button>
            );
          })}
        </div>
      </div>

      {droppedDualControl.length > 0 && (
        <div className="flex items-start gap-2 rounded-md border border-destructive/40 bg-destructive/5 p-3 text-sm">
          <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0 text-destructive" />
          <span className="text-muted-foreground">
            <span className="font-medium text-destructive">
              {droppedDualControl.join(", ")}
            </span>{" "}
            {droppedDualControl.length === 1 ? "is" : "are"} enabled without dual control. These are
            remote-code-execution actions — a single operator will be able to run them unreviewed.
          </span>
        </div>
      )}

      <div className="flex justify-end">
        <Button onClick={() => void save()} disabled={update.isPending}>
          {update.isPending ? (
            <Loader2 className="h-4 w-4 animate-spin" />
          ) : (
            <Save className="h-4 w-4" />
          )}
          Save policy
        </Button>
      </div>
    </div>
  );
}
