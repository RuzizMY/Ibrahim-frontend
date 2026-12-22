// Deployment hooks: targets, deployable services, deployments, secret groups.
"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api } from "@/lib/api";
import type {
  CreateServiceInput,
  CreateTargetInput,
  Deployment,
  UpdateServiceInput,
} from "@/lib/api/endpoints/deployments";
import type { DeploymentStatus, Environment, ListQuery, Page } from "@/lib/api/types";
import { queryKeys } from "./queryKeys";

export function useDeployTargets(args?: ListQuery) {
  return useQuery({
    queryKey: queryKeys.deployTargets(args),
    queryFn: () => api.deployments.targets.list(args),
  });
}

export function useCreateDeployTarget() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (body: CreateTargetInput) => api.deployments.targets.create(body),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["deploy-targets"] }),
  });
}

/** Refused with `target_in_use` (409) while a service, environment or cluster still names it. */
export function useDeleteDeployTarget() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => api.deployments.targets.remove(id),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["deploy-targets"] }),
  });
}

/** Edit a target's name or non-secret config. The config is REPLACED: send the whole object. */
export function useUpdateDeployTarget() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, ...body }: { id: string; name?: string; config?: Record<string, unknown> }) =>
      api.deployments.targets.update(id, body),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["deploy-targets"] }),
  });
}

export function useTestDeployTarget() {
  return useMutation({ mutationFn: (id: string) => api.deployments.targets.test(id) });
}

/** Make one target the workspace default — where an app deploys when nobody said. */
export function useSetDefaultTarget() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => api.deployments.targets.setDefault(id),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["deploy-targets"] }),
  });
}

/** Fleet Agent targets — approve one service's deploy script (admin, not its author). */
export function useApproveTargetScript() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, serviceId }: { id: string; serviceId: string }) =>
      api.deployments.targets.approveScript(id, serviceId),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["deploy-targets"] }),
  });
}

export function useDeployServices(args?: ListQuery) {
  return useQuery({
    queryKey: queryKeys.deployServices(args),
    queryFn: () => api.deployments.services.list(args),
  });
}

/** One deploy service — the record an Application's deploys run through. */
export function useDeployService(id: string | null | undefined) {
  return useQuery({
    queryKey: queryKeys.deployServices({ id }),
    queryFn: () => api.deployments.services.get(id as string),
    enabled: !!id,
  });
}

export function useCreateDeployService() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (body: CreateServiceInput) => api.deployments.services.create(body),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["services-deploy"] }),
  });
}

export function useUpdateDeployService() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, body }: { id: string; body: UpdateServiceInput }) =>
      api.deployments.services.update(id, body),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["services-deploy"] }),
  });
}

export function useTriggerDeploy() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({
      id,
      environment,
      version,
      commitSha,
      releaseId,
    }: {
      id: string;
      environment: Environment;
      version?: string;
      commitSha?: string;
      /** PLAN_11 §22 — promote this exact release instead of naming a version */
      releaseId?: string;
    }) => api.deployments.services.deploy(id, { environment, version, commitSha, releaseId }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["deployments"] }),
  });
}

export function useDeployments(
  args?: ListQuery & { serviceId?: string; environment?: Environment; status?: DeploymentStatus },
  /** a function decides from the last page — e.g. poll only while something is running */
  opts?: { refetchMs?: number | false | ((page: Page<Deployment> | undefined) => number | false) },
) {
  const refetchMs = opts?.refetchMs ?? false;
  return useQuery({
    queryKey: queryKeys.deployments(args),
    queryFn: () => api.deployments.list(args),
    refetchInterval: typeof refetchMs === "function" ? (q) => refetchMs(q.state.data) : refetchMs,
  });
}

export function useRollbackDeployment() {
  const qc = useQueryClient();
  return useMutation({
    // a bare id still works; production needs `{ id, confirmEnvironment }`
    mutationFn: (arg: string | { id: string; confirmEnvironment?: string }) =>
      typeof arg === "string"
        ? api.deployments.rollback(arg)
        : api.deployments.rollback(arg.id, arg.confirmEnvironment),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["deployments"] }),
  });
}

export function useCancelDeployment() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => api.deployments.cancel(id),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["deployments"] });
      qc.invalidateQueries({ queryKey: ["applications"] });
    },
  });
}

export function useSecretGroups(args?: ListQuery) {
  return useQuery({
    queryKey: queryKeys.secretGroups(args),
    queryFn: () => api.deployments.secretGroups.list(args),
  });
}

// ── Env vars (per service + environment) ──────────────────────────────────

const envVarsKey = (id: string, environment: Environment) =>
  ["env-vars", id, environment] as const;

export function useServiceEnvVars(id: string, environment: Environment) {
  return useQuery({
    queryKey: envVarsKey(id, environment),
    queryFn: () => api.deployments.services.envVars.list(id, environment),
    enabled: !!id,
  });
}

export function useUpsertEnvVars() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({
      id,
      environment,
      vars,
    }: {
      id: string;
      environment: Environment;
      vars: { key: string; value: string; isSecret?: boolean }[];
    }) => api.deployments.services.envVars.upsert(id, environment, { vars }),
    onSuccess: (_d, v) => qc.invalidateQueries({ queryKey: envVarsKey(v.id, v.environment) }),
  });
}

export function useRemoveEnvVar() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, environment, key }: { id: string; environment: Environment; key: string }) =>
      api.deployments.services.envVars.remove(id, environment, key),
    onSuccess: (_d, v) => qc.invalidateQueries({ queryKey: envVarsKey(v.id, v.environment) }),
  });
}

// ── Secret groups (create / rename / delete + key management) ──────────────

export function useCreateSecretGroup() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (body: {
      name: string;
      scope: "workspace" | "project" | "service";
      projectId?: string | null;
      serviceId?: string | null;
    }) => api.deployments.secretGroups.create(body),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["secret-groups"] }),
  });
}

export function useRenameSecretGroup() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, name }: { id: string; name: string }) =>
      api.deployments.secretGroups.rename(id, { name }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["secret-groups"] }),
  });
}

export function useRemoveSecretGroup() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => api.deployments.secretGroups.remove(id),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["secret-groups"] }),
  });
}

export function useSetSecretKey() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, key, value }: { id: string; key: string; value: string }) =>
      api.deployments.secretGroups.setKey(id, { key, value }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["secret-groups"] }),
  });
}

export function useDeleteSecretKey() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, key }: { id: string; key: string }) =>
      api.deployments.secretGroups.deleteKey(id, key),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["secret-groups"] }),
  });
}
