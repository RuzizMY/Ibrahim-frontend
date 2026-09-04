// PLAN_9 N1/N2 — assistant sessions, turns (buffered and streamed) and settings.
"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api, isApiError } from "@/lib/api";
import type {
  AssistantActionRequest,
  AssistantActionStatus,
  AssistantContextSource,
  AssistantSkillStatus,
  CreateAssistantContextSourceInput,
  CreateAssistantSkillInput,
  AssistantScope,
  AssistantScopeKind,
  AssistantStatsRange,
  AssistantSettings,
  UpdateAssistantSettingsInput,
  UpdateAssistantContextSourceInput,
  UpdateAssistantSkillInput,
  CreateAssistantDocumentInput,
  CreateAssistantSessionInput,
  UpdateAssistantSessionInput,
} from "@/lib/api/endpoints/assistant";
import { queryKeys } from "./queryKeys";

/**
 * The tools the assistant may call — static per deployment, cached for the session.
 * With a scope, the narrower set that scope would actually offer (N7).
 */
export function useAssistantTools(scope?: AssistantScopeKind) {
  return useQuery({
    queryKey: queryKeys.assistantTools(scope),
    queryFn: () => api.assistant.tools(scope),
    staleTime: 10 * 60_000,
    retry: false,
  });
}

/** PLAN_9 N7 — what every contextual entry point can reach, for this caller's role. */
export function useAssistantScopes() {
  return useQuery({
    queryKey: queryKeys.assistantScopes(),
    queryFn: () => api.assistant.scopes(),
    staleTime: 10 * 60_000,
    retry: false,
  });
}

export function useAssistantSettings() {
  return useQuery({
    queryKey: queryKeys.assistantSettings(),
    queryFn: () => api.assistant.settings.get(),
    // a disabled assistant answers 409 on every other route; do not hammer it
    retry: false,
  });
}

export function useUpdateAssistantSettings() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (body: UpdateAssistantSettingsInput) => api.assistant.settings.update(body),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: queryKeys.assistantSettings() });
      void qc.invalidateQueries({ queryKey: queryKeys.assistantSessions() });
    },
  });
}

/**
 * PLAN_9 N6 — the approval queue.
 *
 * Polled while anything is pending: a request can be decided from another tab or
 * by a colleague, and a stale approve button is worse than a slightly chatty poll.
 */
export function useAssistantActionRequests(args?: {
  status?: AssistantActionStatus;
  sessionId?: string;
  limit?: number;
}) {
  return useQuery({
    queryKey: queryKeys.assistantActionRequests(args),
    queryFn: () => api.assistant.actionRequests.list(args),
    retry: false,
    refetchInterval: (query) =>
      query.state.data?.items.some((request) => request.status === "pending") ? 15_000 : false,
  });
}

/** Everything an approval can change lives behind these invalidations. */
function useDecisionInvalidations() {
  const qc = useQueryClient();
  return (sessionId?: string) => {
    void qc.invalidateQueries({ queryKey: ["assistant-action-requests"], exact: false });
    if (sessionId) void qc.invalidateQueries({ queryKey: queryKeys.assistantMessages(sessionId) });
  };
}

export function useApproveActionRequest() {
  const invalidate = useDecisionInvalidations();
  return useMutation({
    mutationFn: (request: AssistantActionRequest) => api.assistant.actionRequests.approve(request.id),
    onSettled: (_data, _err, request) => invalidate(request.sessionId),
  });
}

export function useRejectActionRequest() {
  const invalidate = useDecisionInvalidations();
  return useMutation({
    mutationFn: ({ request, reason }: { request: AssistantActionRequest; reason?: string }) =>
      api.assistant.actionRequests.reject(request.id, reason),
    onSettled: (_data, _err, vars) => invalidate(vars.request.sessionId),
  });
}

/**
 * PLAN_9 N5 — assistant health.
 *
 * Readable while the assistant is disabled (the server exempts this route from the
 * kill switch), because "why did I turn it off?" is the first question after.
 */
export function useAssistantStats(range: AssistantStatsRange = "24h") {
  return useQuery({
    queryKey: queryKeys.assistantStats(range),
    queryFn: () => api.assistant.stats(range),
    retry: false,
    // a turn in flight lands in the event store seconds later, not instantly
    refetchInterval: 30_000,
  });
}

/**
 * PLAN_9 N4 — the documentation index.
 *
 * Polled while a run is in flight: indexing is a background job, and the only
 * honest progress signal is the run state the server writes as it goes.
 */
export function useAssistantContextStatus() {
  return useQuery({
    queryKey: queryKeys.assistantContextStatus(),
    queryFn: () => api.assistant.context.status(),
    retry: false,
    refetchInterval: (query) => (query.state.data?.lastRun?.status === "running" ? 3_000 : false),
  });
}

export function useAssistantContextDocuments(args?: {
  source?: AssistantContextSource;
  q?: string;
  limit?: number;
}) {
  return useQuery({
    queryKey: queryKeys.assistantContextDocuments(args),
    queryFn: () => api.assistant.context.documents(args),
    retry: false,
  });
}

export function useAssistantContextSources() {
  return useQuery({
    queryKey: queryKeys.assistantContextSources(),
    queryFn: () => api.assistant.context.sources.list(),
    retry: false,
  });
}

export function useCreateAssistantContextSource() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (body: CreateAssistantContextSourceInput) => api.assistant.context.sources.create(body),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: queryKeys.assistantContextSources() });
      void qc.invalidateQueries({ queryKey: queryKeys.assistantContextStatus() });
    },
  });
}

export function useUpdateAssistantContextSource() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, body }: { id: string; body: UpdateAssistantContextSourceInput }) =>
      api.assistant.context.sources.update(id, body),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: queryKeys.assistantContextSources() });
      void qc.invalidateQueries({ queryKey: queryKeys.assistantContextStatus() });
    },
  });
}

export function useRemoveAssistantContextSource() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => api.assistant.context.sources.remove(id),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: queryKeys.assistantContextSources() });
      void qc.invalidateQueries({ queryKey: queryKeys.assistantContextStatus() });
      void qc.invalidateQueries({ queryKey: ["assistant-context-documents"], exact: false });
    },
  });
}

export function useReindexAssistantContext() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: () => api.assistant.context.reindex(),
    onSuccess: () => qc.invalidateQueries({ queryKey: queryKeys.assistantContextStatus() }),
  });
}

export function useAddAssistantDocument() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (body: CreateAssistantDocumentInput) => api.assistant.context.addDocument(body),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: queryKeys.assistantContextStatus() });
      void qc.invalidateQueries({ queryKey: ["assistant-context-documents"], exact: false });
    },
  });
}

/**
 * PLAN_10 Phase 7 — publish an indexed document to the customer portal, or pull it
 * back. Applies to every chunk of the document, so an article is never half-public.
 */
export function useSetAssistantDocumentVisibility() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, visibility }: { id: string; visibility: "internal" | "portal" }) =>
      api.assistant.context.setVisibility(id, visibility),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ["assistant-context-documents"], exact: false });
    },
  });
}

export function useRemoveAssistantDocument() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => api.assistant.context.removeDocument(id),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: queryKeys.assistantContextStatus() });
      void qc.invalidateQueries({ queryKey: ["assistant-context-documents"], exact: false });
    },
  });
}

/** Retrieval preview — "does the assistant actually know this?" without a turn. */
export function useAssistantContextSearch() {
  return useMutation({
    mutationFn: ({ query, limit }: { query: string; limit?: number }) =>
      api.assistant.context.search(query, limit),
  });
}

export function useAssistantSkills(args?: {
  status?: AssistantSkillStatus;
  q?: string;
  limit?: number;
}) {
  return useQuery({
    queryKey: queryKeys.assistantSkills(args),
    queryFn: () => api.assistant.skills.list(args),
    retry: false,
  });
}

function useSkillInvalidations() {
  const qc = useQueryClient();
  return () => {
    void qc.invalidateQueries({ queryKey: ["assistant-skills"], exact: false });
    void qc.invalidateQueries({ queryKey: queryKeys.assistantContextStatus() });
    void qc.invalidateQueries({ queryKey: ["assistant-context-documents"], exact: false });
  };
}

export function useCreateAssistantSkill() {
  const invalidate = useSkillInvalidations();
  return useMutation({
    mutationFn: (body: CreateAssistantSkillInput) => api.assistant.skills.create(body),
    onSuccess: invalidate,
  });
}

export function useUpdateAssistantSkill() {
  const invalidate = useSkillInvalidations();
  return useMutation({
    mutationFn: ({ id, body }: { id: string; body: UpdateAssistantSkillInput }) =>
      api.assistant.skills.update(id, body),
    onSuccess: invalidate,
  });
}

export function usePublishAssistantSkill() {
  const invalidate = useSkillInvalidations();
  return useMutation({
    mutationFn: (id: string) => api.assistant.skills.publish(id),
    onSuccess: invalidate,
  });
}

export function useArchiveAssistantSkill() {
  const invalidate = useSkillInvalidations();
  return useMutation({
    mutationFn: (id: string) => api.assistant.skills.archive(id),
    onSuccess: invalidate,
  });
}

export function useRemoveAssistantSkill() {
  const invalidate = useSkillInvalidations();
  return useMutation({
    mutationFn: (id: string) => api.assistant.skills.remove(id),
    onSuccess: invalidate,
  });
}

export function useAssistantSessions(limit?: number) {
  return useQuery({
    queryKey: queryKeys.assistantSessions(),
    queryFn: () => api.assistant.sessions.list(limit),
    retry: false,
  });
}

/**
 * PLAN_9 N7 — the conversations about one subject.
 *
 * A contextual drawer asks this before it starts anything, so reopening "Explain
 * this" on the same alert continues the thread instead of stacking a new empty
 * session behind it every time the panel is opened.
 */
export function useScopedAssistantSessions(scope: AssistantScope | null) {
  return useQuery({
    queryKey: queryKeys.assistantScopedSessions({ kind: scope?.kind, id: scope?.id }),
    queryFn: () =>
      api.assistant.sessions.list({ scopeKind: scope!.kind, scopeId: scope?.id, limit: 10 }),
    enabled: !!scope,
    retry: false,
  });
}

export function useAssistantMessages(sessionId: string | null) {
  return useQuery({
    queryKey: queryKeys.assistantMessages(sessionId ?? ""),
    queryFn: () => api.assistant.messages.list(sessionId!),
    enabled: !!sessionId,
  });
}

export function useCreateAssistantSession() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (body: CreateAssistantSessionInput) => api.assistant.sessions.create(body),
    onSuccess: () => qc.invalidateQueries({ queryKey: queryKeys.assistantSessions() }),
  });
}

export function useUpdateAssistantSession() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, body }: { id: string; body: UpdateAssistantSessionInput }) =>
      api.assistant.sessions.update(id, body),
    onSuccess: () => qc.invalidateQueries({ queryKey: queryKeys.assistantSessions() }),
  });
}

export function useDeleteAssistantSession() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => api.assistant.sessions.remove(id),
    onSuccess: () => qc.invalidateQueries({ queryKey: queryKeys.assistantSessions() }),
  });
}

/**
 * PLAN_9 N2 — a streamed turn.
 *
 * Tokens land in local state while the turn runs; the stored rows are refetched
 * once it ends, so the thread always settles on what the server actually kept —
 * including the partial answer left behind by a stop.
 */
export interface LiveToolCall {
  name: string;
  input: Record<string, unknown>;
  status: "running" | "succeeded" | "failed";
  durationMs?: number;
  error?: string | null;
}

export function useAssistantStream() {
  const qc = useQueryClient();
  const [text, setText] = useState("");
  const [pendingUser, setPendingUser] = useState<string | null>(null);
  const [isStreaming, setIsStreaming] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [toolCalls, setToolCalls] = useState<LiveToolCall[]>([]);
  // N6: proposals arrive as their own frame, before the turn ends
  const [actionRequests, setActionRequests] = useState<AssistantActionRequest[]>([]);
  const abortRef = useRef<AbortController | null>(null);

  // a turn must not outlive the page that started it
  useEffect(() => () => abortRef.current?.abort(), []);

  const send = useCallback(
    async (sessionId: string, content: string) => {
      const controller = new AbortController();
      abortRef.current = controller;
      setPendingUser(content);
      setText("");
      setError(null);
      setToolCalls([]);
      setActionRequests([]);
      setIsStreaming(true);
      try {
        await api.assistant.messages.stream(
          sessionId,
          content,
          {
            onDelta: (chunk) => setText((prev) => prev + chunk),
            onToolCall: (call) =>
              setToolCalls((prev) => [...prev, { name: call.name, input: call.input, status: "running" }]),
            // results arrive in call order, so the first still-running entry of that
            // name is the one that just finished
            onToolResult: (result) =>
              setToolCalls((prev) => {
                const index = prev.findIndex((call) => call.name === result.name && call.status === "running");
                if (index < 0) return prev;
                const next = [...prev];
                next[index] = {
                  ...next[index]!,
                  status: result.status,
                  durationMs: result.durationMs,
                  error: result.error,
                };
                return next;
              }),
            onActionRequest: (request) => setActionRequests((prev) => [...prev, request]),
            // the stream carries its own failures: headers were already sent
            onError: (failure) => setError(failure.message),
          },
          controller.signal,
        );
      } catch (err) {
        if (!controller.signal.aborted) {
          setError(isApiError(err) ? err.message : "The assistant turn failed");
        }
      } finally {
        abortRef.current = null;
        setIsStreaming(false);
        // settle on the stored rows before dropping the local echo, so the
        // answer does not blink out between the last token and the refetch
        await Promise.all([
          qc.invalidateQueries({ queryKey: queryKeys.assistantMessages(sessionId) }),
          qc.invalidateQueries({ queryKey: queryKeys.assistantSessions() }),
          qc.invalidateQueries({ queryKey: ["assistant-action-requests"], exact: false }),
        ]);
        setPendingUser(null);
        setText("");
        setToolCalls([]);
        // the stored requests are now in the query; the local echo would duplicate them
        setActionRequests([]);
      }
    },
    [qc],
  );

  const stop = useCallback(() => abortRef.current?.abort(), []);

  return { send, stop, text, pendingUser, isStreaming, error, toolCalls, actionRequests };
}

/**
 * One buffered turn. The server persists both the user message and the reply, so
 * the thread is refetched rather than patched — a failed turn then shows the user
 * message that survived, which is what makes a retry meaningful.
 */
export function useSendAssistantMessage() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ sessionId, content }: { sessionId: string; content: string }) =>
      api.assistant.messages.create(sessionId, content),
    onSettled: (_data, _err, vars) => {
      void qc.invalidateQueries({ queryKey: queryKeys.assistantMessages(vars.sessionId) });
      void qc.invalidateQueries({ queryKey: queryKeys.assistantSessions() });
    },
  });
}
