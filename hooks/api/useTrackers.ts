// TRACKER_SYNC.md steps 1–4 — tracker connectors, create/link dialogs, and the records
// linked to a case.
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api } from "@/lib/api";
import type {
  ClickUpTargetDescription,
  CreateTrackerRecordInput,
  NotionRolesInput,
  NotionTargetDescription,
  TrackerSyncSettings,
} from "@/lib/api/endpoints/trackers";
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

/**
 * What a target needs before a create — provider-shaped, so the caller names the
 * answer type. `partial` is the target so far (Jira: project [+ issue type];
 * Notion: the data source); an empty value drops out rather than being sent.
 */
export function useTrackerDescribe<T>(connectorId: string, partial: Record<string, string>, enabled = true) {
  const sent = Object.fromEntries(Object.entries(partial).filter(([, v]) => v));
  return useQuery({
    queryKey: queryKeys.trackerDescribe(connectorId, sent),
    queryFn: () => api.trackers.describe<T>(connectorId, sent),
    enabled: !!connectorId && enabled,
    staleTime: 60_000,
  });
}

/** Both answer the fresh description, so it is written straight into the describe cache. */
export function usePrepareTrackerTarget() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ connectorId, dataSourceId }: { connectorId: string; dataSourceId: string }) =>
      api.trackers.prepareTarget(connectorId, { dataSourceId }),
    onSuccess: (data: NotionTargetDescription, vars) => {
      qc.setQueryData(queryKeys.trackerDescribe(vars.connectorId, { dataSourceId: vars.dataSourceId }), data);
      qc.invalidateQueries({ queryKey: queryKeys.trackerTargets(vars.connectorId) });
    },
  });
}

export function useSaveTrackerTargetSettings() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ connectorId, ...body }: { connectorId: string; dataSourceId: string; roles: NotionRolesInput }) =>
      api.trackers.saveTargetSettings(connectorId, body),
    onSuccess: (data, vars) => {
      qc.setQueryData(queryKeys.trackerDescribe(vars.connectorId, { dataSourceId: vars.dataSourceId }), data);
    },
  });
}

/** ClickUp: which URL custom field holds the case link on one list ("" = back to detection). */
export function useSaveClickUpCaseLinkField() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ connectorId, ...body }: { connectorId: string; listId: string; caseLinkFieldId: string }) =>
      api.trackers.saveTargetSettings<ClickUpTargetDescription>(connectorId, body),
    onSuccess: (data, vars) => {
      qc.setQueryData(queryKeys.trackerDescribe(vars.connectorId, { listId: vars.listId }), data);
    },
  });
}

/** The connector's default target is plain connector config — the data-source PATCH writes it. */
export function useSetTrackerDefaultTarget() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ connectorId, config }: { connectorId: string; config: Record<string, string> }) =>
      api.dataSources.update(connectorId, { config }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: queryKeys.trackerConnectors() });
      qc.invalidateQueries({ queryKey: ["data-sources"] });
    },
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

// ── two-way sync (TRACKER_SYNC §7) ──────────────────────────────────────────

export function useTrackerSync(connectorId: string) {
  return useQuery({
    queryKey: queryKeys.trackerSync(connectorId),
    queryFn: () => api.trackers.sync(connectorId),
    enabled: !!connectorId,
    // The panel is a form seeded from this answer: a background refetch on window
    // focus would reset somebody's unsaved mapping. It refetches after its own writes.
    staleTime: Infinity,
    refetchOnWindowFocus: false,
  });
}

export function useSaveTrackerSync() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ connectorId, settings }: { connectorId: string; settings: TrackerSyncSettings }) =>
      api.trackers.saveSync(connectorId, settings),
    onSuccess: (_res, vars) => qc.invalidateQueries({ queryKey: queryKeys.trackerSync(vars.connectorId) }),
  });
}

export function useRegisterTrackerWebhook() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (connectorId: string) => api.trackers.registerWebhook(connectorId),
    onSuccess: (_res, connectorId) => qc.invalidateQueries({ queryKey: queryKeys.trackerSync(connectorId) }),
  });
}

/** The webhook signing secret is a connector secret — the data-source PATCH writes it to the vault. */
export function useSetTrackerWebhookSecret() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ connectorId, secret }: { connectorId: string; secret: string | null }) =>
      api.dataSources.update(connectorId, { secrets: { webhookSecret: secret } }),
    onSuccess: (_res, vars) => {
      qc.invalidateQueries({ queryKey: queryKeys.trackerSync(vars.connectorId) });
      qc.invalidateQueries({ queryKey: ["data-sources"] });
    },
  });
}

export function useReconcileTracker() {
  return useMutation({ mutationFn: (connectorId: string) => api.trackers.reconcile(connectorId) });
}

// ── postmortem publish (NOTION.md §8) ───────────────────────────────────────

export function useCasePostmortem(caseId: string) {
  return useQuery({
    queryKey: queryKeys.supportCasePostmortem(caseId),
    queryFn: () => api.trackers.postmortem(caseId),
    enabled: !!caseId,
  });
}

/** What a publish would write. Built from the case as it is NOW, so it is never served stale. */
export function usePostmortemPreview(caseId: string, connectorId: string, enabled: boolean) {
  return useQuery({
    queryKey: queryKeys.supportCasePostmortemPreview(caseId, connectorId),
    queryFn: () => api.trackers.postmortemPreview(caseId, connectorId),
    enabled: enabled && !!caseId && !!connectorId,
    staleTime: 0,
    gcTime: 0,
    retry: false,
  });
}

export function usePublishPostmortem() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ caseId, connectorId }: { caseId: string; connectorId: string }) => api.trackers.publishPostmortem(caseId, connectorId),
    onSuccess: (_res, vars) => {
      qc.invalidateQueries({ queryKey: queryKeys.supportCasePostmortem(vars.caseId) });
      qc.invalidateQueries({ queryKey: queryKeys.supportCaseTimeline(vars.caseId) });
    },
  });
}
