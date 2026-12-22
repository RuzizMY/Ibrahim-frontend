// K6_TESTING L0 — performance test hooks: tests, runs, load generator hosts.
"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api } from "@/lib/api";
import type {
  ListLoadTestRunsQuery,
  LoadTestDefinition,
  SaveLoadTestInput,
  SaveLoadTestRunnerInput,
} from "@/lib/api/endpoints/loadtests";
import type { ListQuery } from "@/lib/api/types";
import { queryKeys } from "./queryKeys";

const ACTIVE = ["queued", "validating", "starting", "running", "stopping"];
export const isActiveRunStatus = (status: string | undefined): boolean => !!status && ACTIVE.includes(status);

export function useLoadTestLimits() {
  return useQuery({ queryKey: queryKeys.loadTestLimits(), queryFn: () => api.loadTests.limits(), staleTime: 5 * 60_000 });
}

export function useLoadTests(args?: ListQuery & { q?: string }) {
  return useQuery({ queryKey: queryKeys.loadTests(args), queryFn: () => api.loadTests.list(args) });
}

export function useLoadTest(id: string) {
  return useQuery({ queryKey: queryKeys.loadTest(id), queryFn: () => api.loadTests.get(id), enabled: !!id });
}

export function useCreateLoadTest() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (body: SaveLoadTestInput & { name: string; definition: LoadTestDefinition }) =>
      api.loadTests.create(body),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["load-tests"] }),
  });
}

export function useUpdateLoadTest() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, body }: { id: string; body: SaveLoadTestInput }) => api.loadTests.update(id, body),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["load-tests"] }),
  });
}

export function useDeleteLoadTest() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => api.loadTests.remove(id),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["load-tests"] });
      qc.invalidateQueries({ queryKey: ["load-test-runs"] });
    },
  });
}

export function useValidateLoadTest() {
  return useMutation({
    mutationFn: ({ id, body }: { id: string; body: Pick<SaveLoadTestInput, "mode" | "definition" | "script"> }) =>
      api.loadTests.validate(id, body),
  });
}

export function useRunLoadTest() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, body }: { id: string; body?: Parameters<typeof api.loadTests.run>[1] }) =>
      api.loadTests.run(id, body),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["load-test-runs"] });
      qc.invalidateQueries({ queryKey: ["load-tests"] });
    },
  });
}

/** A list that contains a run in flight refreshes itself; a settled one does not poll. */
export function useLoadTestRuns(args?: ListLoadTestRunsQuery) {
  return useQuery({
    queryKey: queryKeys.loadTestRuns(args),
    queryFn: () => api.loadTests.runs.list(args),
    refetchInterval: (query) => (query.state.data?.items.some((r) => isActiveRunStatus(r.status)) ? 5000 : false),
  });
}

export function useLoadTestRun(id: string) {
  return useQuery({
    queryKey: queryKeys.loadTestRun(id),
    queryFn: () => api.loadTests.runs.get(id),
    enabled: !!id,
  });
}

export function useCancelLoadTestRun() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => api.loadTests.runs.cancel(id),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["load-test-runs"] }),
  });
}

export function useCancelAllLoadTestRuns() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: () => api.loadTests.runs.cancelAll(),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["load-test-runs"] }),
  });
}

export function useLoadTestRunners() {
  return useQuery({ queryKey: queryKeys.loadTestRunners(), queryFn: () => api.loadTests.runners.list() });
}

export function useSaveLoadTestRunner() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, body }: { id?: string; body: SaveLoadTestRunnerInput }) =>
      id ? api.loadTests.runners.update(id, body) : api.loadTests.runners.create(body),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["load-test-runners"] }),
  });
}

export function useDeleteLoadTestRunner() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => api.loadTests.runners.remove(id),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["load-test-runners"] }),
  });
}

export function useTestLoadTestRunner() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => api.loadTests.runners.test(id),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["load-test-runners"] }),
  });
}

export function useTestPlatformRunner() {
  return useMutation({ mutationFn: () => api.loadTests.runners.testPlatform() });
}

/** L2 — choose (or clear) the run a test's later runs are compared against. */
export function useSetLoadTestBaseline() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, runId }: { id: string; runId: string | null }) => api.loadTests.setBaseline(id, runId),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ["load-tests"] });
      void qc.invalidateQueries({ queryKey: ["load-test-runs"] });
    },
  });
}

// ── L3: approved targets ────────────────────────────────────────────────────

export function useLoadTestTargets() {
  return useQuery({ queryKey: queryKeys.loadTestTargets(), queryFn: () => api.loadTests.targets.list() });
}

/** Whether this base URL may be loaded — asked as the target is edited, so the answer precedes Run. */
export function useLoadTestTargetCheck(baseUrl: string) {
  return useQuery({
    queryKey: queryKeys.loadTestTargetCheck(baseUrl),
    queryFn: () => api.loadTests.targets.check(baseUrl),
    enabled: /^https?:\/\/[^/\s]+/i.test(baseUrl),
    staleTime: 30_000,
  });
}

export function useApproveLoadTestTarget() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (body: { host: string; note?: string }) => api.loadTests.targets.approve(body),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["load-test-targets"] }),
  });
}

export function useRevokeLoadTestTarget() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => api.loadTests.targets.revoke(id),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["load-test-targets"] }),
  });
}
