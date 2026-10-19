// Remediation (PLAN_2 P4): policies that turn a condition into signed node commands,
// their execution log, the workspace kill-switch, and maintenance windows.
//
// Every policy is an automated-RCE definition. The backend owns the guard chain
// (kill-switch → maintenance window → cooldown → rate window → per-node lock →
// blast radius → dry-run); the UI surfaces it but is never the only gate.
import { get, post, put, patch, del } from "../client";
import type { CommandAction } from "./infra";

// --- trigger / target -------------------------------------------------------

export type RemediationTrigger =
  | { kind: "alert"; alertRuleId: string; on: "fired" | "resolved" }
  | { kind: "metric"; condition: Record<string, unknown> }
  | { kind: "schedule"; cron: string; timezone: string }
  | { kind: "manual" };

export type RemediationTarget =
  | { kind: "node"; nodeIds: string[] }
  | { kind: "roleTag"; tags: string[] }
  | { kind: "all" };

// --- steps ------------------------------------------------------------------

/** What to do when a step fails. `escalate` runs the policy's escalation branch. */
export type StepFailureMode = "stop" | "continue" | "escalate";

/** Read-only actions a verify step may use — a verify must never mutate the host. */
export const VERIFY_ACTIONS = ["service-status", "file-read", "collect"] as const;
export type VerifyAction = (typeof VERIFY_ACTIONS)[number];

export interface CommandStep {
  type: "command";
  action: Exclude<CommandAction, "logs">;
  params?: Record<string, unknown>;
  timeoutMs?: number;
  waitForSeconds: number;
  onFailure: StepFailureMode;
}

export interface WaitStep {
  type: "wait";
  seconds: number;
}

export interface VerifyStep {
  type: "verify";
  action: VerifyAction;
  params?: Record<string, unknown>;
  expect: { stdoutContains?: string; stdoutMatches?: string; exitCode?: number };
  retries: number;
  intervalSeconds: number;
  waitForSeconds: number;
  onFailure: StepFailureMode;
}

export interface NotifyStep {
  type: "notify";
  sourceId: string;
  subject: string;
  template: string;
  onFailure: StepFailureMode;
}

export type RemediationStep = CommandStep | WaitStep | VerifyStep | NotifyStep;

// --- policy -----------------------------------------------------------------

export interface RemediationPolicy {
  id: string;
  workspaceId: string;
  name: string;
  description: string;
  enabled: boolean;
  /** shadow mode — the run is logged in full and issues nothing */
  dryRun: boolean;
  trigger: RemediationTrigger;
  target: RemediationTarget;
  steps: RemediationStep[];
  escalation: RemediationStep[] | null;
  cooldownSeconds: number;
  maxPerWindow: number;
  windowSeconds: number;
  /** blast radius: most nodes one trigger may fan out to */
  maxNodes: number;
  lastTriggeredAt: string | null;
  createdBy: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface CreatePolicyInput {
  name: string;
  description?: string;
  enabled?: boolean;
  dryRun?: boolean;
  trigger: RemediationTrigger;
  target: RemediationTarget;
  steps: RemediationStep[];
  escalation?: RemediationStep[] | null;
  cooldownSeconds?: number;
  maxPerWindow?: number;
  windowSeconds?: number;
  maxNodes?: number;
}

export type UpdatePolicyInput = Partial<CreatePolicyInput>;

// --- executions --------------------------------------------------------------

export type ExecutionStatus = "running" | "succeeded" | "failed" | "skipped" | "escalated";

export interface StepRecord {
  index: number;
  type: RemediationStep["type"];
  status: "succeeded" | "failed" | "skipped";
  branch: "main" | "escalation";
  detail: Record<string, unknown>;
  startedAt: string;
  finishedAt: string;
}

export interface RemediationExecution {
  id: string;
  workspaceId: string;
  policyId: string;
  nodeId: string;
  status: ExecutionStatus;
  dryRun: boolean;
  trigger: Record<string, unknown>;
  steps: StepRecord[];
  /** ids in infra_commands, in issue order — empty on a dry run */
  commandIds: string[];
  /** which guard refused, when status is `skipped` */
  skipReason: string | null;
  error: string | null;
  startedAt: string;
  finishedAt: string | null;
}

// --- settings / windows -------------------------------------------------------

export interface RemediationSettings {
  workspaceId: string;
  killSwitch: boolean;
  killSwitchBy: string | null;
  killSwitchAt: string | null;
  killSwitchReason: string | null;
  updatedAt: string | null;
}

export interface MaintenanceWindow {
  id: string;
  workspaceId: string;
  name: string;
  enabled: boolean;
  scope: RemediationTarget;
  cron: string;
  timezone: string;
  durationSeconds: number;
  /** open right now — computed server-side from the cron */
  open: boolean;
  createdBy: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface CreateWindowInput {
  name: string;
  enabled?: boolean;
  scope?: RemediationTarget;
  cron: string;
  timezone?: string;
  durationSeconds: number;
}

export interface TargetNode {
  id: string;
  name: string;
  roleTags: string[];
  status: string;
}

export interface ExecutionQuery {
  policyId?: string;
  nodeId?: string;
  status?: ExecutionStatus;
  limit?: number;
  cursor?: string;
}

interface PageOf<T> {
  items: T[];
  nextCursor: string | null;
}

export const remediation = {
  /** Action set the builder offers — read from the server so it cannot drift from protocol.ts. */
  actions: () => get<{ stepActions: CommandAction[]; verifyActions: VerifyAction[] }>("/remediation/actions"),

  settings: {
    get: () => get<RemediationSettings>("/remediation/settings"),
    /** Admin+. Halts every automated actuation path; human commands stay available. */
    set: (body: { killSwitch: boolean; reason?: string }) =>
      put<RemediationSettings>("/remediation/settings", { body }),
  },

  policies: {
    list: (q?: { limit?: number; cursor?: string }) =>
      get<PageOf<RemediationPolicy>>("/remediation/policies", { query: q }),
    get: (id: string) => get<RemediationPolicy>(`/remediation/policies/${id}`),
    create: (body: CreatePolicyInput) => post<RemediationPolicy>("/remediation/policies", { body }),
    update: (id: string, body: UpdatePolicyInput) =>
      patch<RemediationPolicy>(`/remediation/policies/${id}`, { body }),
    remove: (id: string) => del<void>(`/remediation/policies/${id}`),
    /** Blast-radius preview: which hosts this target resolves to right now. */
    previewTarget: (target: RemediationTarget) =>
      post<{ items: TargetNode[] }>("/remediation/policies/preview-target", { body: { target } }),
    /** Admin+. Bypasses the trigger, not the guards. */
    run: (id: string, body?: { nodeId?: string; dryRun?: boolean }) =>
      post<{ enqueued: number }>(`/remediation/policies/${id}/run`, { body: body ?? {} }),
  },

  executions: {
    list: (q?: ExecutionQuery) => get<PageOf<RemediationExecution>>("/remediation/executions", { query: q }),
    get: (id: string) => get<RemediationExecution>(`/remediation/executions/${id}`),
  },

  windows: {
    list: () => get<{ items: MaintenanceWindow[] }>("/remediation/windows"),
    create: (body: CreateWindowInput) => post<MaintenanceWindow>("/remediation/windows", { body }),
    update: (id: string, body: Partial<CreateWindowInput>) =>
      patch<MaintenanceWindow>(`/remediation/windows/${id}`, { body }),
    remove: (id: string) => del<void>(`/remediation/windows/${id}`),
  },
};
