// Service priority + load shedding (PLAN_2 P5).
//
// The controller stops services on a real host, so everything here is the UI over
// an actuation surface: priority rows and their dependency edges, the per-node
// thresholds, the computed shed plan, and the append-only event log.
import { get, post, patch, put, del } from "../client";

export const SERVICE_TIERS = ["critical", "high", "medium", "low"] as const;
export type ServiceTier = (typeof SERVICE_TIERS)[number];

export const SERVICE_KINDS = ["systemd", "docker", "pm2"] as const;
export type ServiceKind = (typeof SERVICE_KINDS)[number];

/** Higher = more important. Shedding walks this ascending; restore descends. */
export const TIER_RANK: Record<ServiceTier, number> = { low: 0, medium: 1, high: 2, critical: 3 };

export interface ServicePriority {
  id: string;
  workspaceId: string;
  nodeId: string;
  service: string;
  kind: ServiceKind;
  tier: ServiceTier;
  /** other services on the same node this one needs */
  dependsOn: string[];
  description: string;
  createdBy: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface CreatePriorityInput {
  nodeId: string;
  service: string;
  kind?: ServiceKind;
  tier?: ServiceTier;
  dependsOn?: string[];
  description?: string;
}

export type UpdatePriorityInput = Partial<Omit<CreatePriorityInput, "nodeId">>;

export interface SheddingSettings {
  id: string | null;
  nodeId: string;
  enabled: boolean;
  /** shadow mode — the controller logs what it would stop and stops nothing */
  dryRun: boolean;
  metric: "cpu" | "memory" | "disk";
  shedThreshold: number;
  restoreThreshold: number;
  sustainSeconds: number;
  settleSeconds: number;
  minDwellSeconds: number;
  /** false when the node has no settings row — shedding has never been opted into */
  explicit: boolean;
}

export type SheddingSettingsInput = Partial<Omit<SheddingSettings, "id" | "nodeId" | "explicit">>;

export interface ShedEntry {
  service: string;
  kind: ServiceKind;
  tier: ServiceTier;
  at: string;
  commandId: string | null;
  dryRun: boolean;
}

export interface SheddingState {
  nodeId: string;
  /** stack, in shed order — restore pops from the end */
  shed: ShedEntry[];
  pressureSince: string | null;
  recoveredSince: string | null;
  lastActionAt: string | null;
  lastValue: number | null;
  lastEvaluatedAt: string | null;
}

export interface PlanEntry {
  service: string;
  kind: ServiceKind;
  tier: ServiceTier;
  dependsOn: string[];
  shed: boolean;
  /** null when it may be shed now; otherwise which dependant is holding it up */
  blockedReason: string | null;
}

export interface SheddingPlan {
  nodeId: string;
  order: PlanEntry[];
  nextShed: PlanEntry | null;
  nextRestore: ShedEntry | null;
}

export interface SheddingEvent {
  id: string;
  nodeId: string;
  action: "shed" | "restore" | "skipped";
  service: string | null;
  tier: ServiceTier | null;
  value: number | null;
  reason: string;
  commandId: string | null;
  dryRun: boolean;
  createdAt: string;
}

export interface SheddingOutcome {
  action: "shed" | "restore" | "skipped" | "none";
  service?: string | null;
  reason: string;
  value: number | null;
  commandId?: string | null;
  dryRun?: boolean;
}

export const shedding = {
  meta: () => get<{ tiers: ServiceTier[]; kinds: ServiceKind[] }>("/shedding/meta"),
  services: {
    list: (nodeId?: string) => get<{ items: ServicePriority[] }>("/shedding/services", { query: { nodeId } }),
    create: (body: CreatePriorityInput) => post<ServicePriority>("/shedding/services", { body }),
    update: (id: string, body: UpdatePriorityInput) => patch<ServicePriority>(`/shedding/services/${id}`, { body }),
    remove: (id: string) => del<void>(`/shedding/services/${id}`),
  },
  settings: {
    get: (nodeId: string) => get<SheddingSettings>(`/shedding/nodes/${nodeId}/settings`),
    put: (nodeId: string, body: SheddingSettingsInput) =>
      put<SheddingSettings>(`/shedding/nodes/${nodeId}/settings`, { body }),
  },
  state: (nodeId: string) => get<SheddingState>(`/shedding/nodes/${nodeId}/state`),
  plan: (nodeId: string) => get<SheddingPlan>(`/shedding/nodes/${nodeId}/plan`),
  /** Run one controller tick now. Bypasses the schedule, not the guards. */
  evaluate: (nodeId: string) => post<SheddingOutcome>(`/shedding/nodes/${nodeId}/evaluate`),
  events: (query?: { nodeId?: string; limit?: number }) =>
    get<{ items: SheddingEvent[] }>("/shedding/events", { query }),
};
