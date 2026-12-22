"use client";

// PLAN_10 Phase 1 — TanStack Query hooks for the support domain.
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api } from "@/lib/api";
import type {
  CaseListFilters,
  CreateCaseInput,
  CreateContactInput,
  CreateCustomerInput,
  CreateSlaPolicyInput,
  CreateSupportChannelInput,
  CreateTaskInput,
  SupportWidgetInput,
  SupportCaseLink,
  SupportCaseMessage,
  UpdateCaseInput,
  UpdateCustomerInput,
  UpdatePortalSettingsInput,
  UpdateSupportSettingsInput,
  UpdateSlaPolicyInput,
  UpdateSupportChannelInput,
  UpdateTaskInput,
} from "@/lib/api/endpoints/support";
import type { ListQuery } from "@/lib/api/types";
import { queryKeys } from "./queryKeys";

// ─── overview ───────────────────────────────────────────────────────────────

export function useSupportOverview() {
  return useQuery({
    queryKey: queryKeys.supportOverview(),
    queryFn: () => api.support.overview(),
    refetchInterval: 30_000,
  });
}

// ─── customers ──────────────────────────────────────────────────────────────

export function useSupportCustomers(args?: ListQuery & { q?: string }) {
  return useQuery({
    queryKey: queryKeys.supportCustomers(args),
    queryFn: () => api.support.customers.list(args),
  });
}

export function useSupportCustomer(id: string) {
  return useQuery({
    queryKey: queryKeys.supportCustomer(id),
    queryFn: () => api.support.customers.get(id),
    enabled: !!id,
  });
}

export function useCreateSupportCustomer() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (body: CreateCustomerInput) => api.support.customers.create(body),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["support-customers"] }),
  });
}

export function useUpdateSupportCustomer() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, body }: { id: string; body: UpdateCustomerInput }) =>
      api.support.customers.update(id, body),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["support-customers"] }),
  });
}

export function useDeleteSupportCustomer() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => api.support.customers.remove(id),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["support-customers"] }),
  });
}

export function useAddSupportContact() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ customerId, body }: { customerId: string; body: CreateContactInput }) =>
      api.support.customers.addContact(customerId, body),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["support-customers"] }),
  });
}

export function useDeleteSupportContact() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => api.support.customers.removeContact(id),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["support-customers"] }),
  });
}

// ─── cases ──────────────────────────────────────────────────────────────────

export function useSupportCases(args?: CaseListFilters) {
  return useQuery({
    queryKey: queryKeys.supportCases(args),
    queryFn: () => api.support.cases.list(args),
  });
}

export function useSupportCase(id: string) {
  return useQuery({
    queryKey: queryKeys.supportCase(id),
    queryFn: () => api.support.cases.get(id),
    enabled: !!id,
  });
}

function invalidateCase(qc: ReturnType<typeof useQueryClient>) {
  qc.invalidateQueries({ queryKey: ["support-cases"] });
  qc.invalidateQueries({ queryKey: ["support-overview"] });
}

export function useCreateSupportCase() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (body: CreateCaseInput) => api.support.cases.create(body),
    onSuccess: () => invalidateCase(qc),
  });
}

export function useUpdateSupportCase() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, body }: { id: string; body: UpdateCaseInput }) =>
      api.support.cases.update(id, body),
    onSuccess: () => invalidateCase(qc),
  });
}

export function useDeleteSupportCase() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => api.support.cases.remove(id),
    onSuccess: () => invalidateCase(qc),
  });
}

// ─── messages / timeline ────────────────────────────────────────────────────

export function useSupportCaseMessages(id: string) {
  return useQuery({
    queryKey: queryKeys.supportCaseMessages(id),
    queryFn: () => api.support.cases.messages(id),
    enabled: !!id,
  });
}

export function useAddSupportCaseMessage() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({
      id,
      body,
    }: {
      id: string;
      body: { body: string; direction?: SupportCaseMessage["direction"]; channelId?: string | null };
    }) => api.support.cases.addMessage(id, body),
    onSuccess: () => invalidateCase(qc),
  });
}

export function useSupportCaseConversations(id: string) {
  return useQuery({
    queryKey: queryKeys.supportCaseConversations(id),
    queryFn: () => api.support.cases.conversations(id),
    enabled: !!id,
  });
}

export function useSupportCaseTimeline(id: string) {
  return useQuery({
    queryKey: queryKeys.supportCaseTimeline(id),
    queryFn: () => api.support.cases.timeline(id),
    enabled: !!id,
  });
}

// ─── workflow automation (Phase 5) ──────────────────────────────────────────

export function useSupportCaseWorkflowRuns(id: string) {
  return useQuery({
    queryKey: queryKeys.supportCaseWorkflowRuns(id),
    queryFn: () => api.support.cases.workflowRuns(id),
    enabled: !!id,
    // runs move queued → running → settled without any user action on this page
    refetchInterval: 10_000,
  });
}

export function useRunCaseWorkflow() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, workflowId }: { id: string; workflowId: string }) =>
      api.support.cases.runWorkflow(id, workflowId),
    onSuccess: () => invalidateCase(qc),
  });
}

// ─── tasks ──────────────────────────────────────────────────────────────────

export function useSupportCaseTasks(id: string) {
  return useQuery({
    queryKey: queryKeys.supportCaseTasks(id),
    queryFn: () => api.support.cases.tasks(id),
    enabled: !!id,
  });
}

export function useAddSupportCaseTask() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, body }: { id: string; body: CreateTaskInput }) =>
      api.support.cases.addTask(id, body),
    onSuccess: () => invalidateCase(qc),
  });
}

export function useUpdateSupportCaseTask() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ taskId, body }: { taskId: string; body: UpdateTaskInput }) =>
      api.support.cases.updateTask(taskId, body),
    onSuccess: () => invalidateCase(qc),
  });
}

export function useDeleteSupportCaseTask() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (taskId: string) => api.support.cases.removeTask(taskId),
    onSuccess: () => invalidateCase(qc),
  });
}

// ─── evidence (Phase 2) ─────────────────────────────────────────────────────

export function useSupportCaseEvidence(id: string) {
  return useQuery({
    queryKey: queryKeys.supportCaseEvidence(id),
    queryFn: () => api.support.cases.evidence(id),
    enabled: !!id,
  });
}

export function useEvidenceScreenshot(evidenceId: string, enabled: boolean) {
  return useQuery({
    queryKey: ["support-evidence-screenshot", evidenceId],
    queryFn: () => api.support.cases.screenshot(evidenceId),
    enabled: enabled && !!evidenceId,
    staleTime: 4 * 60 * 1000, // signed URLs live 5 minutes
  });
}

// ─── links ──────────────────────────────────────────────────────────────────

export function useSupportCaseLinks(id: string) {
  return useQuery({
    queryKey: queryKeys.supportCaseLinks(id),
    queryFn: () => api.support.cases.links(id),
    enabled: !!id,
  });
}

export function useAddSupportCaseLink() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({
      id,
      body,
    }: {
      id: string;
      body: { kind?: SupportCaseLink["kind"]; targetType?: SupportCaseLink["targetType"]; targetId: string; note?: string };
    }) => api.support.cases.addLink(id, body),
    onSuccess: () => invalidateCase(qc),
  });
}

export function useDeleteSupportCaseLink() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (linkId: string) => api.support.cases.removeLink(linkId),
    onSuccess: () => invalidateCase(qc),
  });
}

// ─── SLA policies ───────────────────────────────────────────────────────────

export function useSupportSlaPolicies() {
  return useQuery({
    queryKey: queryKeys.supportSlaPolicies(),
    queryFn: () => api.support.sla.list(),
  });
}

export function useCreateSlaPolicy() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (body: CreateSlaPolicyInput) => api.support.sla.create(body),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["support-sla-policies"] }),
  });
}

export function useUpdateSlaPolicy() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, body }: { id: string; body: UpdateSlaPolicyInput }) =>
      api.support.sla.update(id, body),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["support-sla-policies"] }),
  });
}

export function useDeleteSlaPolicy() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => api.support.sla.remove(id),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["support-sla-policies"] }),
  });
}

// ─── AI (Phase 4) ───────────────────────────────────────────────────────────
// Each analysis stamps the case's metadata.ai, so invalidating the case list
// prefix refreshes the stored result everywhere it renders.

export function useCaseTriage() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => api.support.ai.triage(id),
    onSuccess: () => invalidateCase(qc),
  });
}

export function useCaseAiSummary() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => api.support.ai.summary(id),
    onSuccess: () => invalidateCase(qc),
  });
}

export function useCaseCorrelate() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => api.support.ai.correlate(id),
    onSuccess: () => invalidateCase(qc),
  });
}

export function useCaseInvestigate() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => api.support.ai.investigate(id),
    onSuccess: () => {
      invalidateCase(qc);
      qc.invalidateQueries({ queryKey: ["assistant-sessions"] });
    },
  });
}

export function useCaseProposeKnowledge() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => api.support.ai.proposeKnowledge(id),
    onSuccess: () => invalidateCase(qc),
  });
}

// ─── channels (Phase 3) ─────────────────────────────────────────────────────

export function useSupportChannels() {
  return useQuery({
    queryKey: queryKeys.supportChannels(),
    queryFn: () => api.support.channels.list(),
  });
}

export function useCreateSupportChannel() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (body: CreateSupportChannelInput) => api.support.channels.create(body),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["support-channels"] }),
  });
}

export function useUpdateSupportChannel() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, body }: { id: string; body: UpdateSupportChannelInput }) =>
      api.support.channels.update(id, body),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["support-channels"] }),
  });
}

export function useDeleteSupportChannel() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => api.support.channels.remove(id),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["support-channels"] }),
  });
}

export function useTestSupportChannel() {
  return useMutation({
    mutationFn: ({ id, message }: { id: string; message?: string }) =>
      api.support.channels.test(id, message ? { message } : undefined),
  });
}

// ─── widgets ─────────────────────────────────────────────────────────────────

export function useSupportWidgets() {
  return useQuery({
    queryKey: queryKeys.supportWidgets(),
    queryFn: () => api.support.widgets.list(),
  });
}

export function useCreateSupportWidget() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (body: SupportWidgetInput) => api.support.widgets.create(body),
    onSuccess: () => qc.invalidateQueries({ queryKey: queryKeys.supportWidgets() }),
  });
}

export function useUpdateSupportWidget() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, body }: { id: string; body: Partial<SupportWidgetInput> }) =>
      api.support.widgets.update(id, body),
    onSuccess: () => qc.invalidateQueries({ queryKey: queryKeys.supportWidgets() }),
  });
}

export function useRotateSupportWidgetSecret() {
  return useMutation({
    mutationFn: (id: string) => api.support.widgets.rotateSecret(id),
  });
}

export function useDeleteSupportWidget() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => api.support.widgets.remove(id),
    onSuccess: () => qc.invalidateQueries({ queryKey: queryKeys.supportWidgets() }),
  });
}

// ─── correlation + technical links (Phase 6) ────────────────────────────────

/**
 * Correlation candidates. Expensive on the server (telemetry round trips), so it
 * is not refetched on focus and is only fetched when the panel asks for it.
 */
export function useCaseCorrelations(caseId: string, enabled = true) {
  return useQuery({
    queryKey: queryKeys.supportCaseCorrelations(caseId),
    queryFn: () => api.support.cases.correlations(caseId),
    enabled: Boolean(caseId) && enabled,
    refetchOnWindowFocus: false,
    staleTime: 60_000,
  });
}

/** B3 — reads a provider compare on the server, so it is not refetched on focus */
export function useCaseWhatShipped(caseId: string, enabled = true) {
  return useQuery({
    queryKey: queryKeys.supportCaseWhatShipped(caseId),
    queryFn: () => api.support.cases.whatShipped(caseId),
    enabled: Boolean(caseId) && enabled,
    refetchOnWindowFocus: false,
    staleTime: 60_000,
  });
}

export function useCaseTechnicalLinks(caseId: string) {
  return useQuery({
    queryKey: queryKeys.supportCaseTechnicalLinks(caseId),
    queryFn: () => api.support.cases.technicalLinks(caseId),
    enabled: Boolean(caseId),
  });
}

export function useCaseTechnicalTimeline(caseId: string, enabled = true) {
  return useQuery({
    queryKey: queryKeys.supportCaseTechnicalTimeline(caseId),
    queryFn: () => api.support.cases.technicalTimeline(caseId),
    enabled: Boolean(caseId) && enabled,
  });
}

/** One mutation for all four link kinds — the target type picks the endpoint. */
export function useLinkTechnicalResource() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({
      caseId,
      targetType,
      targetId,
      note,
    }: {
      caseId: string;
      targetType: "log" | "trace" | "deployment" | "alert";
      targetId: string;
      note?: string;
    }) => {
      switch (targetType) {
        case "log":
          return api.support.cases.linkLog(caseId, targetId, note);
        case "trace":
          return api.support.cases.linkTrace(caseId, targetId, note);
        case "deployment":
          return api.support.cases.linkDeployment(caseId, targetId, note);
        case "alert":
          return api.support.cases.linkAlert(caseId, targetId, note);
      }
    },
    onSuccess: () => invalidateCase(qc),
  });
}

/**
 * A commit, bound directly rather than through a token. Separate from the four
 * above because a commit is identified by a project plus a sha, not by one id,
 * and because it is never a correlation candidate that `accept()` could hand in.
 */
export function useLinkCommit() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({
      caseId,
      ...body
    }: {
      caseId: string;
      projectId: string;
      sha: string;
      applicationId?: string | null;
      note?: string;
    }) => api.support.cases.linkCommit(caseId, body),
    onSuccess: () => invalidateCase(qc),
  });
}

// ─── customer portal settings (Phase 7, staff side) ─────────────────────────

export function usePortalSettings() {
  return useQuery({
    queryKey: queryKeys.supportPortalSettings(),
    queryFn: () => api.support.portal.settings(),
  });
}

export function useUpdatePortalSettings() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (body: UpdatePortalSettingsInput) => api.support.portal.updateSettings(body),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["support-portal-settings"] }),
  });
}

export function usePortalCases() {
  return useQuery({
    queryKey: queryKeys.supportPortalCases(),
    queryFn: () => api.support.portal.cases(),
  });
}

// ─── workspace support policy (Phase 8) ─────────────────────────────────────

export function useSupportSettings() {
  return useQuery({
    queryKey: queryKeys.supportSettings(),
    queryFn: () => api.support.settings.get(),
  });
}

export function useUpdateSupportSettings() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (body: UpdateSupportSettingsInput) => api.support.settings.update(body),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["support-settings"] });
      // the channel list renders the enforcement flag alongside each door
      qc.invalidateQueries({ queryKey: ["support-channels"] });
    },
  });
}

/**
 * The full diagnostic document for a spilled evidence row. Not fetched with the
 * evidence list — the excerpt on the row is what the collapsed viewer shows, and
 * the full payload is only worth a round trip once someone opens it.
 */
export function useEvidencePayload(evidenceId: string, enabled: boolean) {
  return useQuery({
    queryKey: queryKeys.supportEvidencePayload(evidenceId),
    queryFn: () => api.support.cases.evidencePayload(evidenceId),
    enabled: Boolean(evidenceId) && enabled,
    staleTime: 5 * 60_000,
  });
}
