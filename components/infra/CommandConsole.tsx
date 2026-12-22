"use client";

// Command console (PLAN_2 P8). Issues signed commands to a node's agent.
//
// Three gates stand between the operator and a root shell on a production host:
// the per-node allowlist (server-side, mirrored here so disallowed actions are not
// even offered), dual control for the RCE actions, and typed confirmation for
// anything destructive. The server enforces all of it independently — this file is
// the affordance, never the control.

import { useMemo, useState } from "react";
import { AlertTriangle, Loader2, ShieldAlert, Terminal } from "lucide-react";
import { toast } from "@/components/api/toast";

import { confirmAction, Frame, StatusPill } from "@/components/ops";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { useIssueNodeCommand, useNodePolicy } from "@/hooks/api/useInfra";
import { useMembers } from "@/hooks/api/useWorkspaces";
import { useAuthStore } from "@/lib/auth-store";
import { isApiError } from "@/lib/api";
import {
  DESTRUCTIVE_ACTIONS,
  type CommandAction,
  type IssueCommandInput,
} from "@/lib/api/endpoints/infra";

/** Per-action parameter form definition — mirrors the zod shapes in protocol.ts. */
type FieldKind = "text" | "textarea" | "number";
interface Field {
  name: string;
  label: string;
  kind: FieldKind;
  placeholder?: string;
  hint?: string;
}

const FIELDS: Partial<Record<CommandAction, Field[]>> = {
  "service-status": [{ name: "service", label: "Service", kind: "text", placeholder: "nginx" }],
  "restart-service": [{ name: "service", label: "Service", kind: "text", placeholder: "nginx" }],
  "stop-service": [{ name: "service", label: "Service", kind: "text", placeholder: "nginx" }],
  "start-service": [{ name: "service", label: "Service", kind: "text", placeholder: "nginx" }],
  "docker-restart": [{ name: "container", label: "Container", kind: "text", placeholder: "web" }],
  "docker-stop": [{ name: "container", label: "Container", kind: "text", placeholder: "web" }],
  "docker-start": [{ name: "container", label: "Container", kind: "text", placeholder: "web" }],
  "docker-prune": [
    { name: "olderThanHours", label: "Older than (hours)", kind: "number", placeholder: "168", hint: "unused images + build cache only" },
  ],
  "docker-log-config": [
    { name: "maxSize", label: "Max size per file", kind: "text", placeholder: "50m" },
    { name: "maxFile", label: "Files kept", kind: "number", placeholder: "3", hint: "applies after a dockerd restart, to new containers" },
  ],
  "pm2-restart": [{ name: "process", label: "Process", kind: "text", placeholder: "api" }],
  "pm2-stop": [{ name: "process", label: "Process", kind: "text", placeholder: "api" }],
  "run-script": [
    { name: "script", label: "Script", kind: "textarea", placeholder: "#!/bin/bash\nsystemctl status nginx" },
    { name: "cwd", label: "Working directory", kind: "text", placeholder: "/srv/app (optional)" },
  ],
  "run-powershell": [
    { name: "script", label: "Script", kind: "textarea", placeholder: "Get-Service" },
    { name: "cwd", label: "Working directory", kind: "text", placeholder: "C:\\app (optional)" },
  ],
  "file-list": [{ name: "path", label: "Path", kind: "text", placeholder: "/srv/app" }],
  "file-read": [
    { name: "path", label: "Path", kind: "text", placeholder: "/srv/app/config.json" },
    { name: "maxBytes", label: "Max bytes", kind: "number", placeholder: "1000000" },
  ],
  "file-delete": [{ name: "path", label: "Path", kind: "text", placeholder: "/srv/app/tmp.log" }],
  reboot: [
    { name: "delaySeconds", label: "Delay (seconds)", kind: "number", placeholder: "0" },
  ],
  collect: [
    {
      name: "collectors",
      label: "Collectors",
      kind: "text",
      placeholder: "services, processes, ssl",
      hint: "Comma-separated: services · processes · ssl · temps · updates · pm2",
    },
  ],
};

/** `logs` has its own streaming UI; `file-write` needs a binary-safe upload flow (P6). */
// host-* and web-* have their own pages (Security · Web · Software), which validate their params
/** Not destructive, but they interrupt something running — a plain confirm before they go. */
const RESTART_PROMPTS: Partial<Record<CommandAction, string>> = {
  "restart-service": "The service is stopped and started again, so it is briefly unavailable.",
  "docker-restart": "The container is stopped and started again, so it is briefly unavailable.",
  "pm2-restart": "The pm2 process is restarted, so it is briefly unavailable.",
  "agent-upgrade": "The agent on this host replaces its binary and restarts, so the node is briefly offline.",
};

const HIDDEN_ACTIONS: CommandAction[] = [
  "logs",
  "file-write",
  "host-inspect",
  "host-harden",
  "host-package",
  "web-site",
  "web-server",
  "web-status",
];

function buildParams(action: CommandAction, raw: Record<string, string>): Record<string, unknown> {
  const fields = FIELDS[action] ?? [];
  const params: Record<string, unknown> = {};
  for (const field of fields) {
    const value = (raw[field.name] ?? "").trim();
    if (!value) continue;
    if (field.kind === "number") params[field.name] = Number(value);
    else params[field.name] = value;
  }
  if (action === "collect") {
    params.collectors = String(raw.collectors ?? "")
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean);
  }
  return params;
}

export function CommandConsole({ nodeId, nodeName }: { nodeId: string; nodeName: string }) {
  const policyQuery = useNodePolicy(nodeId);
  const issue = useIssueNodeCommand(nodeId);
  const workspaceId = useAuthStore((s) => s.activeWorkspaceId);
  const currentUserId = useAuthStore((s) => s.user?.id);
  const membersQuery = useMembers(workspaceId ?? "");

  const [action, setAction] = useState<CommandAction | "">("");
  const [values, setValues] = useState<Record<string, string>>({});
  const [approvedBy, setApprovedBy] = useState("");
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [typed, setTyped] = useState("");

  const policy = policyQuery.data;
  const available = useMemo(
    () => (policy?.allowedActions ?? []).filter((a) => !HIDDEN_ACTIONS.includes(a)),
    [policy],
  );
  const fields = action ? (FIELDS[action] ?? []) : [];
  const needsApproval = Boolean(action && policy?.requiresApproval.includes(action));
  const isDestructive = Boolean(action && DESTRUCTIVE_ACTIONS.includes(action));

  // a second approver must be an admin/owner other than the requester — the server
  // rejects anything else, so do not offer it
  const approvers = (membersQuery.data?.items ?? []).filter(
    (m) => (m.role === "admin" || m.role === "owner") && m.userId !== currentUserId,
  );

  function reset() {
    setValues({});
    setApprovedBy("");
    setTyped("");
  }

  async function submit() {
    if (!action) return;
    const body: IssueCommandInput = { action, params: buildParams(action, values) };
    if (needsApproval && approvedBy) body.approvedBy = approvedBy;
    try {
      await issue.mutateAsync(body);
      toast.success(`${action} issued`);
      setConfirmOpen(false);
      reset();
    } catch (err) {
      toast.error(isApiError(err) ? err.message : `Failed to issue ${action}`);
    }
  }

  async function handleRun() {
    if (!action) return;
    if (needsApproval && !approvedBy) {
      toast.error("Pick a second approver — this action requires dual control");
      return;
    }
    if (isDestructive) {
      setTyped("");
      setConfirmOpen(true);
      return;
    }
    const restart = RESTART_PROMPTS[action];
    if (restart) {
      const ok = await confirmAction({
        title: `Run ${action} on ${nodeName}?`,
        description: restart,
        confirmLabel: action === "agent-upgrade" ? "Upgrade" : "Restart",
      });
      if (!ok) return;
    }
    void submit();
  }

  if (policyQuery.isLoading) {
    return (
      <div className="flex items-center gap-2 p-4 text-[13px] text-muted-foreground">
        <Loader2 className="size-4 animate-spin text-fg-subtle" /> Loading node policy…
      </div>
    );
  }

  if (available.length === 0) {
    return (
      <div className="flex flex-col items-center gap-2 rounded-lg border border-border bg-card p-8 text-center">
        <ShieldAlert className="size-8 text-fg-subtle" />
        <h3 className="text-[13px] font-medium text-foreground">No actions allowed on this node</h3>
        <p className="max-w-sm text-[13px] text-muted-foreground">
          This node has no command allowlist. An admin must enable actions in the Policy tab before
          anything can be run here.
        </p>
      </div>
    );
  }

  return (
    <Frame
      crumbs={[nodeName, "commands", action || "new"]}
      right={
        <span className="text-[11px] text-fg-subtle tabular-nums">
          {available.length} allowed
        </span>
      }
      bodyClassName="space-y-4"
    >
      {!policy?.explicit && (
        <div className="flex items-start gap-2 rounded-md border border-border bg-warn/12 p-3 text-[13px]">
          <AlertTriangle className="mt-0.5 size-4 shrink-0 text-warn" />
          <span className="text-muted-foreground">
            No policy is set for this node, so only the read-only defaults are available.
          </span>
        </div>
      )}

      <div className="space-y-1.5">
        <Label htmlFor="command-action" className="text-[11px] font-normal text-fg-subtle">
          Action
        </Label>
        <Select
          value={action}
          onValueChange={(v) => {
            setAction((v ?? "") as CommandAction | "");
            reset();
          }}
        >
          <SelectTrigger id="command-action" className="tabular-nums text-xs">
            <SelectValue placeholder="Select an action" />
          </SelectTrigger>
          <SelectContent>
            {available.map((a) => (
              <SelectItem key={a} value={a} className="tabular-nums text-xs">
                {a}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>

      {fields.length > 0 && (
        <div className="space-y-3 rounded-lg border border-border bg-elev-2 p-3.5">
          <p className="tabular-nums text-[11px] font-medium text-fg-subtle">
            Params
          </p>
          {fields.map((field) => (
            <div key={field.name} className="space-y-1.5">
              <Label htmlFor={`param-${field.name}`} className="text-[11px] font-normal text-fg-subtle">
                {field.label}
              </Label>
              {field.kind === "textarea" ? (
                <Textarea
                  id={`param-${field.name}`}
                  rows={6}
                  className="font-mono text-xs leading-5"
                  placeholder={field.placeholder}
                  value={values[field.name] ?? ""}
                  onChange={(e) => setValues({ ...values, [field.name]: e.target.value })}
                />
              ) : (
                <Input
                  id={`param-${field.name}`}
                  type={field.kind === "number" ? "number" : "text"}
                  className="text-xs tabular-nums"
                  placeholder={field.placeholder}
                  value={values[field.name] ?? ""}
                  onChange={(e) => setValues({ ...values, [field.name]: e.target.value })}
                />
              )}
              {field.hint && <p className="text-[11px] text-fg-subtle">{field.hint}</p>}
            </div>
          ))}
        </div>
      )}

      {needsApproval && (
        <div className="space-y-2 rounded-lg border border-border bg-elev-2 p-3.5">
          <div className="flex items-center justify-between gap-3">
            <span className="flex items-center gap-2 text-[13px] font-medium text-foreground">
              <ShieldAlert className="size-4 text-error" />
              Dual control required
            </span>
            <StatusPill status="error">required</StatusPill>
          </div>
          <p className="text-xs text-muted-foreground">
            A second admin must approve this action. They cannot be you.
          </p>
          {approvers.length === 0 ? (
            <p className="text-xs text-warn">
              No other admin exists in this workspace — add one before running this action.
            </p>
          ) : (
            <Select value={approvedBy} onValueChange={(v) => setApprovedBy(v ?? "")}>
              <SelectTrigger>
                <SelectValue placeholder="Select approver" />
              </SelectTrigger>
              <SelectContent>
                {approvers.map((m) => (
                  <SelectItem key={m.userId} value={m.userId}>
                    {m.name || m.email} · {m.role}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          )}
        </div>
      )}

      <div className="flex items-center justify-between gap-2 border-t border-border pt-3">
        <div className="flex items-center gap-2">
          {isDestructive && action && <StatusPill status="error">destructive</StatusPill>}
          {needsApproval && <StatusPill status="warn">dual control</StatusPill>}
        </div>
        <Button size="sm" onClick={() => void handleRun()} disabled={!action || issue.isPending}>
          {issue.isPending ? (
            <Loader2 className="size-3.5 animate-spin" />
          ) : (
            <Terminal className="size-3.5" />
          )}
          Run
        </Button>
      </div>

      <Dialog open={confirmOpen} onOpenChange={setConfirmOpen}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2 text-foreground">
              <AlertTriangle className="size-4 text-error" />
              Confirm <span className="tabular-nums">{action}</span>
            </DialogTitle>
          </DialogHeader>
          <div className="space-y-3 text-[13px]">
            <p className="text-muted-foreground">
              This runs as root on <span className="tabular-nums text-foreground">{nodeName}</span> and
              can take the host or its services offline.
            </p>
            <div className="space-y-1.5">
              <Label htmlFor="typed-confirm" className="text-[11px] font-normal text-fg-subtle">
                Type <span className="tabular-nums text-foreground">{nodeName}</span> to confirm
              </Label>
              <Input
                id="typed-confirm"
                className="tabular-nums text-xs"
                value={typed}
                onChange={(e) => setTyped(e.target.value)}
                autoComplete="off"
              />
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setConfirmOpen(false)}>
              Cancel
            </Button>
            <Button
              className="bg-error text-background hover:bg-error/90"
              disabled={typed !== nodeName || issue.isPending}
              onClick={() => void submit()}
            >
              {issue.isPending && <Loader2 className="size-4 animate-spin" />}
              Run <span className="tabular-nums">{action}</span>
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </Frame>
  );
}
