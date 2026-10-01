// TRACKER_SYNC.md step 1 — tracker connectors, create/link dialogs, and the records
// linked to a case.
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api } from "@/lib/api";
import type { CreateTrackerRecordInput } from "@/lib/api/endpoints/trackers";
import { queryKeys } from "./queryKeys";

export function useTrackerConnectors() {
  return useQuery({
    queryKey: queryKeys.trackerConnectors(),
    queryFn: () => api.trackers.connectors(),
  });
}

export function useTrackerTargets(connectorId: string, q?: string, opts: { enabled?: boolean } = {}) {
  return useQuery({
    queryKey: queryKeys.trackerTargets(connectorId, q),
    queryFn: () => api.trackers.targets(connectorId, q),
    enabled: !!connectorId && (opts.enabled ?? true),
    // a project list barely moves; every keystroke should not re-ask Jira
    staleTime: 60_000,
  });
}

export function useTrackerDescribe(connectorId: string, projectKey: string, issueTypeId?: string) {
  const partial = issueTypeId ? { projectKey, issueTypeId } : { projectKey };
  return useQuery({
    queryKey: queryKeys.trackerDescribe(connectorId, partial),
    queryFn: () => api.trackers.describe(connectorId, partial),
    enabled: !!connectorId && !!projectKey,
    staleTime: 60_000,
  });
}

export function useTrackerSearch(connectorId: string, q: string, advanced: boolean, opts: { enabled?: boolean } = {}) {
  return useQuery({
    queryKey: queryKeys.trackerSearch(connectorId, q, advanced),
    queryFn: () => api.trackers.search(connectorId, q, advanced),
    enabled: !!connectorId && (opts.enabled ?? true),
    // a failed JQL is the reader's typo, not a flaky network — say it once
    retry: false,
  });
}

export function useCaseTrackerLinks(caseId: string) {
  return useQuery({
    queryKey: queryKeys.supportCaseTrackers(caseId),
    queryFn: () => api.trackers.caseLinks(caseId),
    enabled: !!caseId,
  });
}

/** A link changes the case's chips AND writes a timeline entry, so both refetch. */
function useInvalidateCase() {
  const qc = useQueryClient();
  return (caseId: string) => {
    qc.invalidateQueries({ queryKey: queryKeys.supportCaseTrackers(caseId) });
    qc.invalidateQueries({ queryKey: queryKeys.supportCaseTimeline(caseId) });
  };
}

export function useCreateTrackerRecord() {
  const invalidate = useInvalidateCase();
  return useMutation({
    mutationFn: ({ caseId, ...body }: CreateTrackerRecordInput & { caseId: string }) => api.trackers.create(caseId, body),
    onSuccess: (_res, vars) => invalidate(vars.caseId),
  });
}

export function useLinkTrackerRecord() {
  const invalidate = useInvalidateCase();
  return useMutation({
    mutationFn: ({ caseId, connectorId, ref }: { caseId: string; connectorId: string; ref: string }) =>
      api.trackers.link(caseId, { connectorId, ref }),
    onSuccess: (_res, vars) => invalidate(vars.caseId),
  });
}

export function useRefreshTrackerLink() {
  const invalidate = useInvalidateCase();
  return useMutation({
    mutationFn: ({ caseId, linkId }: { caseId: string; linkId: string }) => api.trackers.refresh(caseId, linkId),
    onSuccess: (_res, vars) => invalidate(vars.caseId),
  });
}

export function useUnlinkTrackerRecord() {
  const invalidate = useInvalidateCase();
  return useMutation({
    mutationFn: ({ caseId, linkId }: { caseId: string; linkId: string }) => api.trackers.unlink(caseId, linkId),
    onSuccess: (_res, vars) => invalidate(vars.caseId),
  });
}
