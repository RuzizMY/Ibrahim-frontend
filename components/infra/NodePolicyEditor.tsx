"use client";

// Per-node command allowlist (PLAN_2 §2.4, P8). Admin-only on the server.
//
// Defaults deny: with no policy row a node accepts only the read-only actions. The
// mutating service actions need an explicit service list and every file action needs
// an explicit path prefix — an empty list is a deny, not a wildcard.

import { useEffect, useState } from "react";
import { Loader2, Save, ShieldAlert } from "lucide-react";
import { toast } from "@/components/api/toast";

import { Panel, Pill, StatusPill } from "@/components/ops";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { useNodePolicy, useUpdateNodePolicy } from "@/hooks/api/useInfra";
import { isApiError } from "@/lib/api";
import {
  COMMAND_ACTIONS,
  DESTRUCTIVE_ACTIONS,
  DUAL_CONTROL_ACTIONS,
  type CommandAction,
} from "@/lib/api/endpoints/infra";

/** Always available regardless of the saved list — mirrors ALWAYS_ALLOWED_ACTIONS. */
const READ_ONLY: CommandAction[] = ["logs", "service-status", "collect", "caddy-certs", "host-inspect", "web-status"];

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
      <div className="flex items-center gap-2 p-4 text-[13px] text-muted-foreground">
        <Loader2 className="h-4 w-4 animate-spin" /> Loading policy…
      </div>
    );
  }

  const droppedDualControl = DUAL_CONTROL_ACTIONS.filter(
    (a) => actions.includes(a) && !approval.includes(a),
  );
  const enabledCount = COMMAND_ACTIONS.filter((a) => READ_ONLY.includes(a) || actions.includes(a)).length;

  return (
    <div className="space-y-4">
      <div className="flex items-center gap-2 text-xs">
        <span className="text-fg-subtle">Policy source</span>
        {policy?.explicit ? (
          <StatusPill status="ok">explicit</StatusPill>
        ) : (
          <StatusPill status="warn">defaults (read-only)</StatusPill>
        )}
      </div>

      <Panel
        title="Allowed actions"
        meta={
          <span className="tabular-nums">
            {enabledCount}/{COMMAND_ACTIONS.length} allowed · {approval.length} dual control
          </span>
        }
      >
        <div className="flex items-center gap-3 border-b border-border px-2 pb-2 tabular-nums text-[11px] text-fg-subtle">
          <span>action</span>
          <span className="ml-auto w-14 text-center">allow</span>
          <span className="w-20 text-center">2nd approver</span>
        </div>
        <ul className="divide-y divide-border">
          {COMMAND_ACTIONS.map((action) => {
            const locked = READ_ONLY.includes(action);
            const on = locked || actions.includes(action);
            const needsApproval = approval.includes(action);
            const dual = DUAL_CONTROL_ACTIONS.includes(action);
            const dangerous = !dual && DESTRUCTIVE_ACTIONS.includes(action);
            return (
              <li
                key={action}
                className="flex min-h-9 items-center gap-3 rounded-md px-2 py-1.5 text-xs transition-colors hover:bg-elev-3"
              >
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className={on ? "tabular-nums text-foreground" : "tabular-nums text-muted-foreground"}>
                      {action}
                    </span>
                    {dual && <StatusPill status="error">dual control</StatusPill>}
                    {dangerous && <StatusPill status="warn">dangerous</StatusPill>}
                  </div>
                  {locked && (
                    <p className="text-[11px] text-fg-subtle">Read-only action — always available</p>
                  )}
                </div>
                <span className="flex w-14 justify-center">
                  <input
                    type="checkbox"
                    aria-label={`Allow ${action}`}
                    className="size-3.5 accent-primary disabled:cursor-not-allowed disabled:opacity-70"
                    checked={on}
                    disabled={locked}
                    title={locked ? "Read-only action — always available" : undefined}
                    onChange={() => setActions((prev) => toggle(prev, action))}
                  />
                </span>
                <span className="flex w-20 justify-center">
                  <input
                    type="checkbox"
                    aria-label={`Require a second approver for ${action}`}
                    className="size-3.5 accent-primary"
                    checked={needsApproval}
                    onChange={() => setApproval((prev) => toggle(prev, action))}
                  />
                </span>
              </li>
            );
          })}
        </ul>
        <p className="mt-2 text-[11px] text-fg-subtle">
          Read-only actions (<span className="tabular-nums">{READ_ONLY.join(", ")}</span>) are always available and
          cannot be revoked. &ldquo;2nd approver&rdquo; requires a second approver before the action runs.
        </p>
      </Panel>

      {droppedDualControl.length > 0 && (
        <div className="flex items-start gap-2 rounded-md border border-border bg-warn/12 p-3 text-[13px]">
          <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0 text-warn" />
          <span className="text-muted-foreground">
            <span className="tabular-nums text-foreground">{droppedDualControl.join(", ")}</span>{" "}
            {droppedDualControl.length === 1 ? "is" : "are"} enabled without dual control. These are
            remote-code-execution actions — a single operator will be able to run them unreviewed.
          </span>
        </div>
      )}

      <div className="grid gap-4 lg:grid-cols-2">
        <Panel
          title={<Label htmlFor="allowed-services" className="text-xs">Allowed services</Label>}
          meta={<span className="tabular-nums">{parseList(services).length} units</span>}
        >
          <div className="space-y-2">
            <Input
              id="allowed-services"
              className="tabular-nums text-xs"
              placeholder="nginx, postgresql, redis"
              value={services}
              onChange={(e) => setServices(e.target.value)}
            />
            <p className="text-[11px] text-fg-subtle">
              Comma-separated systemd units. Required before any *-service action will run;{" "}
              <span className="tabular-nums">*</span> opts the node into every service.
            </p>
            {parseList(services).length > 0 && (
              <div className="flex flex-wrap gap-1.5">
                {parseList(services).map((s) => (
                  <Pill key={s} className="tabular-nums text-[11px]">
                    {s}
                  </Pill>
                ))}
              </div>
            )}
          </div>
        </Panel>

        <Panel
          title={<Label htmlFor="allowed-paths" className="text-xs">Allowed paths</Label>}
          meta={<span className="tabular-nums">{parseList(paths).length} prefixes</span>}
        >
          <div className="space-y-2">
            <textarea
              id="allowed-paths"
              rows={3}
              className="w-full rounded-md border border-border bg-background p-2 font-mono text-xs text-foreground placeholder:text-fg-subtle"
              placeholder={"/srv/app\n/var/log/myapp"}
              value={paths}
              onChange={(e) => setPaths(e.target.value)}
            />
            <p className="text-[11px] text-fg-subtle">
              One absolute prefix per line. A prefix matches itself and anything under it —{" "}
              <span className="tabular-nums">/srv/app</span> does not allow{" "}
              <span className="tabular-nums">/srv/apples</span>.
            </p>
          </div>
        </Panel>
      </div>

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
