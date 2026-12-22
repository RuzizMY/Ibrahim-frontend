// docs/PLAN.md §7A N2 — servers Ibrahim creates in the customer's own AWS account, the
// account's provisioning role, and the approvals in between. N4: DigitalOcean too.
"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api } from "@/lib/api";
import type { CloudServer, TokenCloud } from "@/lib/api/endpoints/cloud-servers";
import { queryKeys } from "./queryKeys";

/** A row is moving when AWS (or the agent) still has something to do. */
const moving = (s: CloudServer) =>
  s.status === "creating" ||
  // docs/BARE_HOST.md C1 — the preset is still being applied on the host
  (s.progress !== null && !s.progress.finishedAt) ||
  s.status === "terminating" ||
  (s.status === "running" && (!s.publicIp || s.node?.status !== "online"));

export function useProvisioningAccounts() {
  return useQuery({ queryKey: queryKeys.provisioningAccounts(), queryFn: () => api.cloudServers.awsAccounts() });
}

/** Accounts on every cloud Ibrahim can create in (N4). */
export function useServerAccounts() {
  return useQuery({ queryKey: queryKeys.serverAccounts(), queryFn: () => api.cloudServers.accounts() });
}

export function useDoScopes(enabled: boolean) {
  return useQuery({ queryKey: queryKeys.doScopes(), queryFn: () => api.cloudServers.doScopes(), enabled, staleTime: Infinity });
}

/** docs/BARE_HOST.md C2 — what the Linode / Hetzner / Vultr connect forms show */
export function useTokenClouds(enabled: boolean) {
  return useQuery({ queryKey: queryKeys.tokenClouds(), queryFn: () => api.cloudServers.tokenClouds(), enabled, staleTime: Infinity });
}

/** docs/BARE_HOST.md C3 — zones/locations and the permissions to grant on GCP and Azure */
export function useKeyClouds(enabled: boolean) {
  return useQuery({ queryKey: queryKeys.keyClouds(), queryFn: () => api.cloudServers.keyClouds(), enabled, staleTime: Infinity });
}

export function useCloudServers(applicationId?: string) {
  return useQuery({
    queryKey: queryKeys.cloudServers(applicationId),
    queryFn: () => api.cloudServers.list(applicationId),
    // each list read refreshes from AWS; poll only while something is on its way
    refetchInterval: (query) => (query.state.data?.items.some(moving) ? 10_000 : false),
  });
}

export function useServerPreflight(accountId: string | null, instanceType: string | null, region?: string) {
  return useQuery({
    queryKey: [...queryKeys.cloudServerPreflight(accountId ?? "", instanceType ?? ""), region ?? ""],
    queryFn: () => api.cloudServers.preflight(accountId!, instanceType!, region),
    enabled: !!accountId && !!instanceType,
    retry: false,
    staleTime: 30_000,
  });
}

/** docs/BARE_HOST.md C1 — may this account create a server (ok · denied · unknown). */
export function useServerCapability(accountId: string | null) {
  return useQuery({
    queryKey: ["cloud-servers", "capability", accountId ?? ""],
    queryFn: () => api.cloudServers.capability(accountId!),
    enabled: !!accountId,
    retry: false,
    staleTime: 60_000,
  });
}

export function useServerSizes(accountId: string | null, region: string | null) {
  return useQuery({
    queryKey: ["cloud-servers", "sizes", accountId ?? "", region ?? ""],
    queryFn: () => api.cloudServers.sizes(accountId!, region ?? undefined),
    enabled: !!accountId,
    retry: false,
    staleTime: 5 * 60_000,
  });
}

export function useMyIp(enabled: boolean) {
  return useQuery({ queryKey: ["cloud-servers", "my-ip"], queryFn: () => api.cloudServers.myIp(), enabled, staleTime: Infinity });
}

export function useCloudServerOrphans(accountId: string | null) {
  return useQuery({
    queryKey: queryKeys.cloudServerOrphans(accountId ?? ""),
    queryFn: () => api.cloudServers.orphans(accountId!),
    enabled: !!accountId,
    retry: false,
  });
}

function useInvalidating<A, R>(fn: (args: A) => Promise<R>) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: fn,
    onSuccess: () => qc.invalidateQueries({ queryKey: ["cloud-servers"] }),
  });
}

export const useConnectAws = () => useInvalidating((body: { name: string; region: string }) => api.cloudServers.connectAws(body));
export const useSetProvisioningRole = () =>
  useInvalidating(({ accountId, roleArn }: { accountId: string; roleArn: string }) => api.cloudServers.setRole(accountId, roleArn));
export const useTestProvisioningAccount = () => useInvalidating((accountId: string) => api.cloudServers.testAccount(accountId));
export const useConnectDo = () =>
  useInvalidating((body: { name: string; region: string; token: string; acknowledgeTokenReach: true }) => api.cloudServers.connectDo(body));
export const useSetDoToken = () =>
  useInvalidating(({ accountId, token }: { accountId: string; token: string }) => api.cloudServers.setDoToken(accountId, token));
export const useConnectTokenCloud = () =>
  useInvalidating(({ cloud, ...body }: { cloud: TokenCloud; name: string; region: string; token: string; acknowledgeTokenReach: true }) =>
    api.cloudServers.connectToken(cloud, body),
  );
export const useSetCloudToken = () =>
  useInvalidating(({ cloud, accountId, token }: { cloud: TokenCloud; accountId: string; token: string }) => api.cloudServers.setCloudToken(cloud, accountId, token));
export const useConnectGcp = () => useInvalidating(api.cloudServers.connectGcp);
export const useSetGcpKey = () =>
  useInvalidating(({ accountId, serviceAccountJson }: { accountId: string; serviceAccountJson: string }) => api.cloudServers.setGcpKey(accountId, serviceAccountJson));
export const useConnectAzure = () => useInvalidating(api.cloudServers.connectAzure);
export const useSetAzureCredential = () =>
  useInvalidating(({ accountId, ...body }: { accountId: string; tenantId: string; clientId: string; clientSecret: string }) =>
    api.cloudServers.setAzureCredential(accountId, body),
  );
export const useRequestCloudServer = () => useInvalidating(api.cloudServers.request);
export const useApproveCloudServer = () => useInvalidating((id: string) => api.cloudServers.approve(id));
export const useRejectCloudServer = () => useInvalidating((id: string) => api.cloudServers.reject(id));
export const useTerminateCloudServer = () =>
  useInvalidating(({ id, confirm }: { id: string; confirm?: string }) => api.cloudServers.terminate(id, confirm));
export const useAdoptOrphan = () =>
  useInvalidating(({ accountId, instanceId }: { accountId: string; instanceId: string }) => api.cloudServers.adopt(accountId, instanceId));
