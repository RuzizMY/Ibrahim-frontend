// Infrastructure hooks: nodes, metrics, k8s, cost.
"use client";

import { useEffect } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api } from "@/lib/api";
import type {
  AgentRollout,
  CreateAgentRolloutInput,
  ResumeAgentRolloutInput,
  CreateFleetTokenInput,
  CreateNodeInput,
  InfraRange,
  IssueCommandInput,
  NodeCommand,
  NodeMetric,
  NodePolicyInput,
  TerminalOpenInput,
  UpdateNodeInput,
} from "@/lib/api/endpoints/infra";
import { nodeCommands, type StreamHandle } from "@/lib/api/realtime";
import type { ListQuery } from "@/lib/api/types";
import { queryKeys } from "./queryKeys";

export function useInfraNodes(args?: ListQuery, opts?: { enabled?: boolean }) {
  return useQuery({
    queryKey: queryKeys.infraNodes(args),
    queryFn: () => api.infra.nodes.list(args),
    enabled: opts?.enabled ?? true,
  });
}

/**
 * `pollMs` exists for PLAN_7 T6's onboarding wait: a node that was created a second
 * ago flips to `online` on its own, and the wizard has to notice without the user
 * reloading. Everywhere else the default (no polling) is still what you want.
 */
export function useInfraNode(id: string, opts?: { pollMs?: number; enabled?: boolean }) {
  return useQuery({
    queryKey: queryKeys.infraNodes({ id }),
    queryFn: () => api.infra.nodes.get(id),
    enabled: !!id && (opts?.enabled ?? true),
    refetchInterval: opts?.pollMs,
  });
}

export function useNodeMetrics(id: string, args?: { range?: InfraRange; metric?: NodeMetric; step?: number }) {
  return useQuery({
    queryKey: queryKeys.infraNodes({ id, metrics: true, ...args }),
    queryFn: () => api.infra.nodes.metrics(id, args),
    enabled: !!id,
  });
}

/**
 * What is running on this host, and what the host has to run it with.
 *
 * Polled rather than streamed: the list is a snapshot the agent pushes on its
 * heartbeat, so refetching faster than the heartbeat interval only re-reads the same
 * row. 20s is a little under the shipped default interval, which is close enough that
 * a container appearing shows up within one refresh.
 */
export function useNodeContainers(id: string, opts?: { pollMs?: number | false }) {
  return useQuery({
    queryKey: queryKeys.nodeContainers(id),
    queryFn: () => api.infra.nodes.containers(id),
    enabled: !!id,
    refetchInterval: opts?.pollMs === false ? undefined : (opts?.pollMs ?? 20_000),
  });
}

/**
 * Fleet enrollment tokens. `pollMs` is the wizard's stage-1 signal: `uses` rising is
 * the exact statement "a host enrolled through this token", which a node-status poll
 * cannot give you when the node row does not exist until the host boots.
 */
export function useFleetTokens(opts?: { pollMs?: number; enabled?: boolean }) {
  return useQuery({
    queryKey: queryKeys.fleetTokens(),
    queryFn: () => api.infra.fleetTokens.list(),
    enabled: opts?.enabled ?? true,
    refetchInterval: opts?.pollMs,
  });
}

/** What the one-line installer can serve; drives the warning above the install command. */
export function useAgentInstaller(enabled = true) {
  return useQuery({
    queryKey: queryKeys.agentInstaller(),
    queryFn: () => api.infra.installer.status(),
    enabled,
    staleTime: 60_000,
    retry: false,
  });
}

// ---- agent upgrades (DATADOG_IMPLT_2 O5) ----------------------------------------

/** Published releases plus every host's version and why a rollout could not touch it. */
export function useAgentReleases() {
  return useQuery({
    queryKey: queryKeys.agentReleases(),
    queryFn: () => api.infra.agentReleases(),
    refetchInterval: 30_000,
  });
}

const rolloutLive = (r?: AgentRollout) => r?.status === "running" || r?.status === "paused";

export function useAgentRollouts() {
  return useQuery({
    queryKey: queryKeys.agentRollouts(),
    queryFn: () => api.infra.agentRollouts.list(),
    // a live rollout moves on the worker tick; nothing moves once they have all finished
    refetchInterval: (q) => (q.state.data?.items.some(rolloutLive) ? 5_000 : false),
  });
}

export function useAgentRollout(id: string | null) {
  return useQuery({
    queryKey: queryKeys.agentRollout(id ?? ""),
    queryFn: () => api.infra.agentRollouts.get(id!),
    enabled: !!id,
    refetchInterval: (q) =>
      rolloutLive(q.state.data) || (q.state.data?.counts.upgrading ?? 0) > 0 ? 5_000 : false,
  });
}

function useRolloutMutation<V, R>(fn: (vars: V) => Promise<R>) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: fn,
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: queryKeys.agentRollouts() });
      qc.invalidateQueries({ queryKey: queryKeys.agentReleases() });
      // an issued upgrade flips node status to `upgrading`
      qc.invalidateQueries({ queryKey: queryKeys.infraNodes() });
    },
  });
}

export const useCreateAgentRollout = () =>
  useRolloutMutation((body: CreateAgentRolloutInput) => api.infra.agentRollouts.create(body));
export const usePauseAgentRollout = () =>
  useRolloutMutation((id: string) => api.infra.agentRollouts.pause(id));
export const useResumeAgentRollout = () =>
  useRolloutMutation(({ id, body }: { id: string; body: ResumeAgentRolloutInput }) =>
    api.infra.agentRollouts.resume(id, body),
  );
export const useCancelAgentRollout = () =>
  useRolloutMutation((id: string) => api.infra.agentRollouts.cancel(id));

export function useCreateFleetToken() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (body: CreateFleetTokenInput) => api.infra.fleetTokens.create(body),
    onSuccess: () => qc.invalidateQueries({ queryKey: queryKeys.fleetTokens() }),
  });
}

export function useRevokeFleetToken() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => api.infra.fleetTokens.revoke(id),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: queryKeys.fleetTokens() });
      // a revoked token stops new nodes appearing, so the list is stale too
      qc.invalidateQueries({ queryKey: ["infra-nodes"] });
    },
  });
}

export function useCreateInfraNode() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (body: CreateNodeInput) => api.infra.nodes.create(body),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["infra-nodes"] }),
  });
}

export function useUpdateInfraNode() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, body }: { id: string; body: UpdateNodeInput }) =>
      api.infra.nodes.update(id, body),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["infra-nodes"] }),
  });
}

export function useDeleteInfraNode() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => api.infra.nodes.remove(id),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["infra-nodes"] }),
  });
}

export function useInfraCost(range?: InfraRange) {
  return useQuery({
    queryKey: [...queryKeys.infraNodes(), "cost", range],
    queryFn: () => api.infra.cost({ range }),
  });
}

// --- Commands / policy / credential (PLAN_2 P0 + P1) -----------------------

export function useNodeCommands(nodeId: string, limit = 50) {
  return useQuery({
    queryKey: queryKeys.nodeCommands(nodeId, { limit }),
    queryFn: () => api.infra.nodes.commands(nodeId, { limit }),
    enabled: !!nodeId,
  });
}

export function useIssueNodeCommand(nodeId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (body: IssueCommandInput) => api.infra.nodes.issueCommand(nodeId, body),
    onSuccess: () => qc.invalidateQueries({ queryKey: queryKeys.nodeCommands(nodeId, { limit: 50 }) }),
  });
}

export function useNodePolicy(nodeId: string) {
  return useQuery({
    queryKey: queryKeys.nodePolicy(nodeId),
    queryFn: () => api.infra.nodes.policy(nodeId),
    enabled: !!nodeId,
  });
}

export function useUpdateNodePolicy(nodeId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (body: NodePolicyInput) => api.infra.nodes.updatePolicy(nodeId, body),
    onSuccess: () => qc.invalidateQueries({ queryKey: queryKeys.nodePolicy(nodeId) }),
  });
}

export function useNodeCredential(nodeId: string) {
  return useQuery({
    queryKey: queryKeys.nodeCredential(nodeId),
    queryFn: () => api.infra.nodes.credential(nodeId),
    enabled: !!nodeId,
  });
}

export function useRotateNodeCert(nodeId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: () => api.infra.nodes.rotateCert(nodeId),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: queryKeys.nodeCredential(nodeId) });
      qc.invalidateQueries({ queryKey: ["infra-nodes"] });
    },
  });
}

/**
 * Live command status for a node. The SSE frame carries the whole serialized
 * command, so the list is patched in place rather than refetched — a fleet-wide
 * refetch on every state change is what makes these pages feel slow.
 */
export function useNodeCommandStream(nodeId: string, enabled = true) {
  const qc = useQueryClient();
  useEffect(() => {
    if (!nodeId || !enabled) return;
    let handle: StreamHandle | null = null;
    let cancelled = false;

    void nodeCommands(nodeId, {
      events: {
        command: (event) => {
          let incoming: NodeCommand;
          try {
            incoming = JSON.parse(event.data) as NodeCommand;
          } catch {
            return;
          }
          qc.setQueryData(
            queryKeys.nodeCommands(nodeId, { limit: 50 }),
            (prev: { items: NodeCommand[] } | undefined) => {
              if (!prev) return prev;
              const idx = prev.items.findIndex((c) => c.id === incoming.id);
              if (idx === -1) return { ...prev, items: [incoming, ...prev.items] };
              const items = [...prev.items];
              items[idx] = incoming;
              return { ...prev, items };
            },
          );
        },
      },
    }).then((h) => {
      // the effect may have been torn down while the ticket was in flight
      if (cancelled) h.close();
      else handle = h;
    });

    return () => {
      cancelled = true;
      handle?.close();
    };
  }, [nodeId, enabled, qc]);
}

// --- Files, transfers, terminal (PLAN_2 P6) --------------------------------

export function useNodeFiles(nodeId: string, path: string, enabled = true) {
  return useQuery({
    queryKey: queryKeys.nodeFiles(nodeId, path),
    queryFn: () => api.infra.nodes.files.list(nodeId, path),
    enabled: enabled && !!nodeId && !!path,
    // every read is a signed command on a live host — never silently re-issue one
    retry: false,
    refetchOnWindowFocus: false,
  });
}

export function useNodeFileContent(nodeId: string, path: string | null) {
  return useQuery({
    queryKey: queryKeys.nodeFileContent(nodeId, path ?? ""),
    queryFn: () => api.infra.nodes.files.read(nodeId, path!),
    enabled: !!nodeId && !!path,
    retry: false,
    refetchOnWindowFocus: false,
  });
}

export function useWriteNodeFile(nodeId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (body: { path: string; contentBase64: string; mode?: string }) =>
      api.infra.nodes.files.write(nodeId, body),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["node-files"] }),
  });
}

export function useDeleteNodeFile(nodeId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (path: string) => api.infra.nodes.files.remove(nodeId, path),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["node-files"] }),
  });
}

export function useNodeTransfers(nodeId: string, limit = 20) {
  return useQuery({
    queryKey: queryKeys.nodeTransfers(nodeId, { limit }),
    queryFn: () => api.infra.nodes.transfers.list(nodeId, { limit }),
    enabled: !!nodeId,
  });
}

export interface UploadProgress {
  /** parts already accepted by object storage — what a resume would NOT re-send */
  completed: number;
  total: number;
}

/**
 * Browser → object storage → node, in parts.
 *
 * The bytes go straight to storage over presigned URLs; the plane only ever sees
 * part numbers and etags. A part that fails is retried with a freshly signed URL
 * rather than restarting the upload — that is what makes a large transfer
 * survivable on a bad connection.
 */
export function useUploadNodeFile(nodeId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async ({
      file,
      path,
      onProgress,
    }: {
      file: File;
      path: string;
      onProgress?: (progress: UploadProgress) => void;
    }) => {
      const started = await api.infra.nodes.transfers.start(nodeId, {
        direction: "upload",
        path,
        sizeBytes: file.size,
      });
      const transferId = started.transfer.id;
      const parts = started.parts ?? [];
      const partSize = started.transfer.partSizeBytes;
      let completed = 0;

      for (const part of parts) {
        const from = (part.partNumber - 1) * partSize;
        const blob = file.slice(from, Math.min(from + partSize, file.size));
        let url = part.url;
        let etag: string | null = null;
        // one retry with a fresh URL: the common failure is an expired signature or
        // a dropped socket, and both are fixed by re-signing that single part
        for (let attempt = 0; attempt < 2 && !etag; attempt += 1) {
          if (attempt > 0) {
            const resigned = await api.infra.transfers.resign(transferId, [part.partNumber]);
            url = resigned.parts[0]?.url ?? url;
          }
          try {
            const res = await fetch(url, { method: "PUT", body: blob });
            if (res.ok) etag = (res.headers.get("etag") ?? "").replace(/"/g, "");
          } catch {
            etag = null;
          }
        }
        if (!etag) {
          throw new Error(
            `part ${part.partNumber} of ${parts.length} failed — the completed parts are kept, retry to resume`,
          );
        }
        await api.infra.transfers.recordPart(transferId, { partNumber: part.partNumber, etag });
        completed += 1;
        onProgress?.({ completed, total: parts.length });
      }
      return api.infra.transfers.complete(transferId);
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["node-transfers"] });
      qc.invalidateQueries({ queryKey: ["node-files"] });
    },
  });
}

/** Node → object storage → browser. Returns the presigned GET to hand to the user. */
export function useDownloadNodeFile(nodeId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (path: string) => api.infra.nodes.transfers.start(nodeId, { direction: "download", path }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["node-transfers"] }),
  });
}

export function useOpenNodeTerminal(nodeId: string) {
  return useMutation({
    mutationFn: (body?: TerminalOpenInput) => api.infra.nodes.terminal(nodeId, body),
  });
}
