// docs/ANALYTICS.md — real-user monitoring hooks (R0 setup + R2 reads + R4 replay).
"use client";

import { keepPreviousData, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api } from "@/lib/api";
import type { RumReplaySettingsPatch, RumScopeQuery, RumSessionsQuery } from "@/lib/api/endpoints/rum";
import { decodeSegment, type ReplayEvent } from "@/lib/rum-replay";
import { queryKeys } from "./queryKeys";

/** strip the UI-only label so it never becomes part of a key or a request */
const clean = <T extends RumScopeQuery>(q: T & { rangeLabel?: string }): T => {
  const { rangeLabel: _omit, ...rest } = q;
  return rest as unknown as T;
};

const readOpts = { placeholderData: keepPreviousData, refetchInterval: 60_000 } as const;

/** The workspace-wide Real users page: one row per application. */
export function useRumWorkspaceApps(q: { from: string; env?: string }) {
  return useQuery({
    queryKey: queryKeys.rumWorkspaceApps(q),
    queryFn: () => api.rum.workspaceApps(q),
    ...readOpts,
  });
}

export function useRumSetup(appId: string, opts?: { enabled?: boolean }) {
  return useQuery({
    queryKey: queryKeys.rumSetup(appId),
    queryFn: () => api.rum.setup(appId),
    enabled: !!appId && (opts?.enabled ?? true),
  });
}

export function useRumOverview(appId: string, q: RumScopeQuery & { rangeLabel?: string }) {
  const args = clean(q);
  return useQuery({
    queryKey: queryKeys.rumRead(appId, "overview", args),
    queryFn: () => api.rum.overview(appId, args),
    enabled: !!appId,
    ...readOpts,
  });
}

export function useRumPages(appId: string, q: RumScopeQuery & { rangeLabel?: string; limit?: number }) {
  const args = clean(q);
  return useQuery({
    queryKey: queryKeys.rumRead(appId, "pages", args),
    queryFn: () => api.rum.pages(appId, args),
    enabled: !!appId,
    ...readOpts,
  });
}

export function useRumErrors(appId: string, q: RumScopeQuery & { rangeLabel?: string; limit?: number }) {
  const args = clean(q);
  return useQuery({
    queryKey: queryKeys.rumRead(appId, "errors", args),
    queryFn: () => api.rum.errors(appId, args),
    enabled: !!appId,
    ...readOpts,
  });
}

export function useRumSlowLoads(appId: string, q: RumScopeQuery & { rangeLabel?: string; limit?: number }) {
  const args = clean(q);
  return useQuery({
    queryKey: queryKeys.rumRead(appId, "slow-loads", args),
    queryFn: () => api.rum.slowLoads(appId, args),
    enabled: !!appId,
    ...readOpts,
  });
}

export function useRumSessions(appId: string, q: RumSessionsQuery & { rangeLabel?: string }) {
  const args = clean(q);
  return useQuery({
    queryKey: queryKeys.rumRead(appId, "sessions", args),
    queryFn: () => api.rum.sessions(appId, args),
    enabled: !!appId,
    ...readOpts,
  });
}

export function useRumSession(appId: string, sessionId: string, q: RumScopeQuery & { rangeLabel?: string }) {
  const args = clean(q);
  return useQuery({
    queryKey: queryKeys.rumRead(appId, "session", { sessionId, ...args }),
    queryFn: () => api.rum.session(appId, sessionId, args),
    enabled: !!appId && !!sessionId,
    placeholderData: keepPreviousData,
  });
}

function useInvalidateSetup(appId: string) {
  const qc = useQueryClient();
  return () => qc.invalidateQueries({ queryKey: queryKeys.rumSetup(appId) });
}

export function useCreateRumKey(appId: string) {
  const invalidate = useInvalidateSetup(appId);
  return useMutation({
    mutationFn: (body: { name?: string; origins: string[] }) => api.rum.createKey(appId, body),
    onSuccess: invalidate,
  });
}

export function useUpdateRumKey(appId: string) {
  const invalidate = useInvalidateSetup(appId);
  return useMutation({
    mutationFn: ({ keyId, ...body }: { keyId: string; name?: string; origins?: string[] }) =>
      api.rum.updateKey(appId, keyId, body),
    onSuccess: invalidate,
  });
}

export function useRevokeRumKey(appId: string) {
  const invalidate = useInvalidateSetup(appId);
  return useMutation({ mutationFn: (keyId: string) => api.rum.revokeKey(appId, keyId), onSuccess: invalidate });
}

export function useUpdateRumSettings(appId: string) {
  const invalidate = useInvalidateSetup(appId);
  return useMutation({
    mutationFn: (queryAllowList: string[] | null) => api.rum.updateSettings(appId, { queryAllowList }),
    onSuccess: invalidate,
  });
}

export function useUpdateRumReplay(appId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (body: RumReplaySettingsPatch) => api.rum.updateReplay(appId, body),
    onSuccess: () => qc.invalidateQueries({ queryKey: queryKeys.rumSetup(appId) }),
  });
}

/**
 * R4 — one recording, decoded. Opening it is AUDITED on the server, so this runs only when
 * the reader asks (`enabled`) and never refetches on its own: a focus refetch would be a
 * second "viewed" entry for one viewing. Segments are fetched four at a time; one that
 * cannot be read becomes a gap like one the browser never delivered.
 */
export function useRumReplay(appId: string, sessionId: string, enabled: boolean) {
  return useQuery({
    queryKey: queryKeys.rumReplay(appId, sessionId),
    enabled: enabled && !!appId && !!sessionId,
    staleTime: Infinity,
    gcTime: 5 * 60_000,
    retry: false,
    refetchOnWindowFocus: false,
    refetchOnReconnect: false,
    queryFn: async () => {
      const manifest = await api.rum.replayManifest(appId, sessionId);
      const out: ReplayEvent[][] = new Array(manifest.segments.length);
      const unreadable: number[] = [];
      let next = 0;
      const worker = async () => {
        while (next < manifest.segments.length) {
          const i = next++;
          const seg = manifest.segments[i]!;
          try {
            out[i] = await decodeSegment(await api.rum.replaySegment(appId, sessionId, seg.seq, manifest.grant));
          } catch {
            out[i] = [];
            unreadable.push(seg.seq);
          }
        }
      };
      await Promise.all([worker(), worker(), worker(), worker()]);
      const events = out.flat().sort((a, b) => a.timestamp - b.timestamp);
      return { manifest, events, unreadable: unreadable.sort((a, b) => a - b) };
    },
  });
}
