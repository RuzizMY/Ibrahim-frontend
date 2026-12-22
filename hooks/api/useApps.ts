// App marketplace hooks.
"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api } from "@/lib/api";
import type {
  AppInstall,
  FineractDeployInput,
  FineractStackOptions,
  StackDeployInput,
  StackOptionValue,
  StackReconfigureInput,
  StackTarget,
} from "@/lib/api/endpoints/apps";
import type { ListQuery } from "@/lib/api/types";
import { queryKeys } from "./queryKeys";

export function useAppCatalog() {
  return useQuery({ queryKey: queryKeys.apps(), queryFn: () => api.apps.catalog() });
}

export function useAppInstalls(args?: ListQuery & { status?: AppInstall["status"] }) {
  return useQuery({
    queryKey: queryKeys.appInstalls(args),
    queryFn: () => api.apps.installs.list(args),
  });
}

export function useInstallApp() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (body: { appId: string; dataSourceId: string; schemaName: string }) =>
      api.apps.install(body),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["app-installs"] }),
  });
}

export function useUninstallApp() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, dropSchema }: { id: string; dropSchema?: boolean }) =>
      api.apps.installs.uninstall(id, { dropSchema }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["app-installs"] }),
  });
}

export function useUpgradeApp() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => api.apps.installs.upgrade(id),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["app-installs"] }),
  });
}

// ─── Apache Fineract server ─────────────────────────────────────────────────

export function useFineractManual(opts: FineractStackOptions, enabled = true) {
  return useQuery({
    queryKey: [...queryKeys.apps(), "fineract-manual", opts],
    queryFn: () => api.apps.fineract.manual(opts),
    enabled,
    // each fetch mints a fresh DB password; keep the one the user is copying
    staleTime: Infinity,
  });
}

export function useDeployFineract() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (body: FineractDeployInput) => api.apps.fineract.deploy(body),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["data-sources"] }),
  });
}

/** Polls until Fineract answers UP — first boot (image pull + migrations) takes minutes. */
export function useFineractHealth(dataSourceId: string | null) {
  return useQuery({
    queryKey: [...queryKeys.apps(), "fineract-health", dataSourceId],
    queryFn: () => api.apps.fineract.health(dataSourceId!),
    enabled: !!dataSourceId,
    refetchInterval: (q) => (q.state.data?.ready ? false : 5000),
  });
}

// ─── Container stacks ───────────────────────────────────────────────────────

const stackInstallsKey = () => [...queryKeys.apps(), "stack-installs"];

export function useStackCatalog() {
  return useQuery({ queryKey: [...queryKeys.apps(), "stacks"], queryFn: () => api.apps.stacks.catalog() });
}

export function useStackManual(
  stackId: string,
  target: StackTarget,
  options: Record<string, StackOptionValue>,
  enabled = true,
) {
  return useQuery({
    queryKey: [...queryKeys.apps(), "stack-manual", stackId, target, options],
    queryFn: () => api.apps.stacks.manual(stackId, target, options),
    enabled,
    // each fetch mints fresh passwords; keep the ones the user is copying
    staleTime: Infinity,
    retry: false,
  });
}

export function useStackInstalls() {
  return useQuery({ queryKey: stackInstallsKey(), queryFn: () => api.apps.stacks.installs() });
}

export function useDeployStack() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ stackId, body }: { stackId: string; body: StackDeployInput }) =>
      api.apps.stacks.deploy(stackId, body),
    onSuccess: () => qc.invalidateQueries({ queryKey: stackInstallsKey() }),
  });
}

/** Asks the HOST what is running — a command to a machine, so never fired on an interval. */
export function useRefreshStack() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, approvedBy }: { id: string; approvedBy?: string }) =>
      api.apps.stacks.refresh(id, { approvedBy }),
    onSuccess: () => qc.invalidateQueries({ queryKey: stackInstallsKey() }),
  });
}

/** Changes an install in place — same directory, same volumes. Docker installs only. */
export function useReconfigureStack() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, ...body }: { id: string } & StackReconfigureInput) => api.apps.stacks.reconfigure(id, body),
    onSuccess: () => qc.invalidateQueries({ queryKey: stackInstallsKey() }),
  });
}

export function useRemoveStack() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({
      id,
      ...body
    }: {
      id: string;
      removeVolumes?: boolean;
      forget?: boolean;
      approvedBy?: string;
    }) => api.apps.stacks.remove(id, body),
    onSuccess: () => qc.invalidateQueries({ queryKey: stackInstallsKey() }),
  });
}
