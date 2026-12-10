// Delivery: deploy targets, deployable services, deployments, env vars, secret groups.
import { get, post, patch, put, del } from "../client";
import type { DeploymentStatus, Environment, ListQuery, Page, PingResult } from "../types";

export type TargetType = "kubernetes" | "docker_swarm" | "ssh" | "vercel" | "railway" | "agent";
export type Strategy = "rolling" | "blue_green" | "canary";

export interface DeployTarget {
  id: string;
  workspaceId: string;
  name: string;
  type: TargetType;
  config: Record<string, unknown>;
  /** where this workspace deploys when an application named no target */
  isDefault: boolean;
  secrets: Record<string, { set: true }>;
  createdBy: string;
  createdAt: string;
  updatedAt: string;
}

/** PLAN_11 R3/R4 — how a target carries a canary weight, probed on Test. */
export type TrafficRouting = "ingress-nginx" | "traefik" | "aws-alb" | "replicas" | "none";

export interface TargetSecrets {
  kubeconfig?: string;
  sshKey?: string;
  sshPassword?: string;
  token?: string;
  /** PLAN_11 R4 docker_swarm client TLS — all three or none */
  dockerCa?: string;
  dockerCert?: string;
  dockerKey?: string;
}

export interface CreateTargetInput {
  name: string;
  type: TargetType;
  config?: Record<string, unknown>;
  secrets?: TargetSecrets;
}

export type HealthCheck =
  | { type: "http"; path?: string; port: number; host?: string; intervalSeconds?: number; failureThreshold?: number }
  | { type: "tcp"; port: number; host?: string; intervalSeconds?: number; failureThreshold?: number };

export interface CanaryConfig {
  steps: { weightPct: number; holdMinutes: number }[];
}

export interface DeployableService {
  id: string;
  workspaceId: string;
  slug: string;
  name: string;
  projectId: string | null;
  targetId: string;
  target?: { id: string; name: string; type: TargetType };
  strategy: Strategy;
  canary: CanaryConfig | null;
  healthCheck: HealthCheck | null;
  deployConfig: Record<string, unknown>;
  autoRollback: boolean;
  createdBy: string;
  createdAt: string;
  updatedAt: string;
}

export interface CreateServiceInput {
  name: string;
  projectId?: string | null;
  targetId: string;
  strategy?: Strategy;
  canary?: CanaryConfig | null;
  healthCheck?: HealthCheck | null;
  deployConfig?: Record<string, unknown>;
  autoRollback?: boolean;
}

export type UpdateServiceInput = Partial<CreateServiceInput>;

export interface DeploymentStage {
  job: string;
  name: string;
  /** queued · running · success · error · canceled · skipped */
  status: string;
}

export interface Deployment {
  id: string;
  serviceId: string;
  environment: Environment;
  /** PLAN_11 §22 — the immutable release this deployed; null for a manual version */
  releaseId?: string | null;
  version: string;
  commitSha: string;
  /** read from the release / the build that produced it — null for a rollback or a manual version */
  branch?: string | null;
  commitMessage?: string | null;
  runNumber?: number | null;
  /** the build behind it — absent for a rollback or a manual version */
  run?: { id: string; status: string } | null;
  /** every step of that build, in order (the stage bar); empty without one */
  stages?: DeploymentStage[];
  /** the commit author for a build, the user for a manual deploy */
  author?: { name: string; avatarUrl: string | null } | null;
  status: DeploymentStatus;
  strategy: Strategy;
  triggeredBy: unknown;
  startedAt: string | null;
  finishedAt: string | null;
  logRef: string | null;
  error: string | null;
  createdAt: string;
}

export interface EnvVar {
  key: string;
  isSecret: boolean;
  updatedAt: string;
  value?: string;
  set?: true;
}

export interface SecretGroup {
  id: string;
  workspaceId: string;
  name: string;
  scope: "workspace" | "project" | "service";
  projectId: string | null;
  serviceId: string | null;
  keys: { key: string; set: true }[];
  createdAt: string;
  updatedAt: string;
}

export const deployments = {
  targets: {
    list: (query?: ListQuery) => get<Page<DeployTarget>>("/deploy-targets", { query }),
    get: (id: string) => get<DeployTarget>(`/deploy-targets/${id}`),
    create: (body: CreateTargetInput) => post<DeployTarget>("/deploy-targets", { body }),
    update: (id: string, body: { name?: string; config?: Record<string, unknown>; secrets?: TargetSecrets }) =>
      patch<DeployTarget>(`/deploy-targets/${id}`, { body }),
    remove: (id: string) => del<void>(`/deploy-targets/${id}`),
    /**
     * PLAN_11 R3 §27 — the same call probes how this target carries a canary
     * weight and caches it on the target, so the canary UI never has to imply a
     * weight nothing is honouring.
     */
    test: (id: string) =>
      post<PingResult & { trafficRouting: TrafficRouting | null }>(`/deploy-targets/${id}/test`),
    /** make this the workspace default — at most one target may hold it */
    setDefault: (id: string) => post<DeployTarget>(`/deploy-targets/${id}/default`),
    /**
     * Fleet Agent targets only — dual control for `run-script`. An admin who is
     * not the service's creator approves the exact deploy script; the approval is
     * pinned to its hash, so editing the script revokes it.
     */
    approveScript: (id: string, serviceId: string) =>
      post<DeployTarget>(`/deploy-targets/${id}/approve-script`, { body: { serviceId } }),
  },
  services: {
    list: (query?: ListQuery) => get<Page<DeployableService>>("/services-deploy", { query }),
    get: (id: string) => get<DeployableService>(`/services-deploy/${id}`),
    create: (body: CreateServiceInput) => post<DeployableService>("/services-deploy", { body }),
    update: (id: string, body: UpdateServiceInput) =>
      patch<DeployableService>(`/services-deploy/${id}`, { body }),
    remove: (id: string) => del<void>(`/services-deploy/${id}`),
    timeline: (id: string) => get<{ environments: unknown }>(`/services-deploy/${id}/timeline`),
    /**
     * PLAN_11 §22: pass `releaseId` to promote an existing immutable release —
     * its version and commit are read server-side, so staging and production
     * ship the same artifact. `version` remains for services with no CI project.
     */
    deploy: (
      id: string,
      body: { environment: Environment; version?: string; commitSha?: string; releaseId?: string },
    ) => post<Deployment>(`/services-deploy/${id}/deploy`, { body }),
    envVars: {
      list: (id: string, environment: Environment) =>
        get<{ items: EnvVar[] }>(`/services-deploy/${id}/env-vars`, { query: { environment } }),
      upsert: (
        id: string,
        environment: Environment,
        body: { vars: { key: string; value: string; isSecret?: boolean }[] },
      ) => put<{ updated: number }>(`/services-deploy/${id}/env-vars`, { body, query: { environment } }),
      remove: (id: string, environment: Environment, key: string) =>
        del<void>(`/services-deploy/${id}/env-vars/${key}`, { query: { environment } }),
    },
  },
  list: (query?: ListQuery & { serviceId?: string; environment?: Environment; status?: DeploymentStatus }) =>
    get<Page<Deployment>>("/deployments", { query }),
  get: (id: string) => get<Deployment>(`/deployments/${id}`),
  /** production: `confirmEnvironment` is the environment's name typed back (required from a browser session) */
  rollback: (id: string, confirmEnvironment?: string) =>
    post<Deployment>(`/deployments/${id}/rollback`, { body: confirmEnvironment ? { confirmEnvironment } : {} }),
  /** stops a pending / in-progress deployment; also finishes one whose worker died */
  cancel: (id: string) => post<{ deploymentId: string; canceling: true }>(`/deployments/${id}/cancel`),
  events: (query?: { from?: string; to?: string; serviceId?: string }) =>
    get<{ items: unknown[]; from: string; to: string }>("/events/deployments", { query }),
  secretGroups: {
    list: (query?: ListQuery) => get<Page<SecretGroup>>("/secret-groups", { query }),
    get: (id: string) => get<SecretGroup>(`/secret-groups/${id}`),
    create: (body: {
      name: string;
      scope: "workspace" | "project" | "service";
      projectId?: string | null;
      serviceId?: string | null;
    }) => post<SecretGroup>("/secret-groups", { body }),
    rename: (id: string, body: { name: string }) => patch<SecretGroup>(`/secret-groups/${id}`, { body }),
    remove: (id: string) => del<void>(`/secret-groups/${id}`),
    setKey: (id: string, body: { key: string; value: string }) =>
      put<void>(`/secret-groups/${id}/keys`, { body }),
    deleteKey: (id: string, key: string) => del<void>(`/secret-groups/${id}/keys/${key}`),
  },
};
