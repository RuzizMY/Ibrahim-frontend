// State machines: definition CRUD, validate, instances, events.
import { get, post, patch, del } from "../client";
import type { ListQuery, Page } from "../types";

export type StateKind = "initial" | "normal" | "final";

export type MachineAction =
  | { type: "sql"; sourceId: string; query: string }
  | { type: "webhook"; method?: "GET" | "POST" | "PUT" | "PATCH" | "DELETE"; url: string; body?: string }
  | { type: "workflow"; workflowId: string };

export interface MachineState {
  id: string;
  label?: string;
  kind?: StateKind;
  description?: string;
  entryActions?: MachineAction[];
}

export interface MachineTransitionCondition {
  field: string;
  operator: "==" | "!=" | ">" | ">=" | "<" | "<=" | "contains" | "exists";
  value?: unknown;
}

export interface MachineTransition {
  id: string;
  from: string;
  to: string;
  event: string;
  conditionLogic?: "AND" | "OR";
  conditions?: MachineTransitionCondition[];
  actions?: MachineAction[];
}

export interface MachineDefinition {
  states: MachineState[];
  transitions: MachineTransition[];
}

export interface StateMachine {
  id: string;
  workspaceId: string;
  slug: string;
  name: string;
  description: string;
  definition: MachineDefinition;
  layout: Record<string, unknown> | null;
  status: "active" | "paused";
  autoCreateInstances: boolean;
  webhookUrl?: string;
  createdAt: string;
  updatedAt: string;
}

export interface CreateMachineInput {
  name: string;
  description?: string;
  definition?: MachineDefinition;
  layout?: Record<string, unknown> | null;
  status?: "active" | "paused";
  autoCreateInstances?: boolean;
}

export type UpdateMachineInput = Partial<CreateMachineInput>;

export interface MachineInstance {
  id: string;
  machineId: string;
  businessKey: string;
  currentState: string;
  status: "running" | "completed" | "failed";
  context: Record<string, unknown>;
  createdAt: string;
  updatedAt: string;
  history?: unknown[];
}

export const stateMachines = {
  list: (query?: ListQuery & { status?: "active" | "paused" }) =>
    get<Page<StateMachine>>("/state-machines", { query }),
  get: (id: string) => get<StateMachine>(`/state-machines/${id}`),
  create: (body: CreateMachineInput) => post<StateMachine>("/state-machines", { body }),
  update: (id: string, body: UpdateMachineInput) => patch<StateMachine>(`/state-machines/${id}`, { body }),
  remove: (id: string) => del<void>(`/state-machines/${id}`),
  validate: (id: string) => post<{ ok: boolean; errors: string[] }>(`/state-machines/${id}/validate`),
  instances: {
    create: (id: string, body: { businessKey: string; context?: Record<string, unknown> }) =>
      post<MachineInstance>(`/state-machines/${id}/instances`, { body }),
    list: (
      id: string,
      query?: ListQuery & { state?: string; status?: "running" | "completed" | "failed" },
    ) => get<Page<MachineInstance>>(`/state-machines/${id}/instances`, { query }),
    get: (instanceId: string) => get<MachineInstance>(`/instances/${instanceId}`),
    sendEvent: (instanceId: string, body: { event: string; payload?: Record<string, unknown> }) =>
      post<{ transitioned: boolean; from: string; to: string; historyId: string; instance: MachineInstance }>(
        `/instances/${instanceId}/events`,
        { body },
      ),
  },
};
