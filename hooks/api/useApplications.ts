// PLAN_6 A0 — Application hooks. Reads roll up deployments + pipeline runs on the
// backend, so nothing here recomputes status client-side.
"use client";

import { useEffect } from "react";
import { useMutation, useQueries, useQuery, useQueryClient } from "@tanstack/react-query";
import { api } from "@/lib/api";
import { applicationStream, openStream, type StreamHandle } from "@/lib/api/realtime";
import type {
  EnvSetupInput,
  AdoptApplicationInput,
  AppDeployEvent,
  AppLogLine,
  AppLogs,
  AppLogsQuery,
  InstanceLogsQuery,
  ApprovalDecisionResult,
  AutofixInput,
  CopyVarsInput,
  CreateApplicationInput,
  CreateDomainInput,
  CreateRelationInput,
  CreateEnvironmentInput,
  DeployInput,
  DetectInput,
  GeneratePipelineInput,
  ListApplicationsQuery,
  MetricRange,
  PipelineDefinition,
  PutScalingInput,
  PutResilienceInput,
  AppPowerInput,
  PutVolumeInput,
  VolumeEnvInput,
  AppPreviewSettings,
  PutVarsInput,
  SafetyCheck,
  ScanLevel,
  TemplateSwitchInput,
  Timeline,
  UpdateApplicationInput,
  UpdateEnvironmentInput,
} from "@/lib/api/endpoints/applications";
import type { Deployment } from "@/lib/api/endpoints/deployments";
import { liveByEnvironment, liveFor } from "@/lib/app-live";
import { queryKeys } from "./queryKeys";

/** Every mutation touches the same tree; one root key keeps invalidation honest. */
const APPLICATIONS_ROOT = ["applications"] as const;

export function useApplications(args?: ListApplicationsQuery, opts?: { enabled?: boolean }) {
  return useQuery({
    queryKey: queryKeys.applications(args),
    queryFn: () => api.applications.list(args),
    enabled: opts?.enabled ?? true,
  });
}

export function useApplication(id: string | null | undefined) {
  return useQuery({
    queryKey: queryKeys.application(id ?? ""),
    queryFn: () => api.applications.get(id!),
    enabled: !!id,
  });
}

export function useApplicationEnvironments(id: string | null | undefined) {
  return useQuery({
    queryKey: queryKeys.applicationEnvironments(id ?? ""),
    queryFn: () => api.applications.environments.list(id!),
    enabled: !!id,
  });
}

/** One attempt by deployment id or run id — resolved by the server, at any age. */
export function useAppAttempt(id: string | null | undefined, ref: string | null | undefined) {
  return useQuery({
    queryKey: queryKeys.applicationAttempt(id ?? "", ref ?? ""),
    queryFn: () => api.applications.attempt(id!, ref!),
    enabled: !!id && !!ref,
    // a 404 is the answer ("not this application's attempt"), not a blip
    retry: false,
    // an attempt in flight changes status, and a build becomes a deployment:
    // poll until the deployment settles (a build-only answer is polled too,
    // slowly, because its deployment may still be about to exist)
    refetchInterval: (q) => {
      const d = q.state.data?.deployment;
      if (d) return d.status === "pending" || d.status === "in_progress" ? 4000 : false;
      return q.state.data ? 15000 : false;
    },
  });
}

/**
 * What ONE environment is serving — its newest healthy deployment, at any age.
 *
 * The id comes from the application's own `liveEnvironments` (a DISTINCT ON over
 * every healthy deployment, server-side), so a live deploy older than the page's
 * list is still found. Its row is taken from that list when it is there and
 * fetched by id (`/attempts/:ref`) when it is not. Before the app lands, or
 * against a server without `liveEnvironments`, it falls back to the list.
 */
export function useLiveDeployment(
  appId: string | null | undefined,
  env: { slot: string; name: string } | null | undefined,
  listed: Deployment[],
): { live: Deployment | null; isLoading: boolean } {
  const app = useApplication(appId).data;
  const known = app?.liveEnvironments;
  const entry = env && known ? known.find((e) => e.environment === env.slot || e.environment === env.name) : undefined;
  const fromList = entry ? listed.find((d) => d.id === entry.deploymentId) : undefined;
  const attempt = useAppAttempt(appId, entry && !fromList ? entry.deploymentId : null);

  if (!env) return { live: null, isLoading: false };
  // no server answer to read: the list's own derivation, as before
  if (!known) return { live: liveFor(liveByEnvironment(listed), env), isLoading: !app };
  if (!entry) return { live: null, isLoading: false };
  if (fromList) return { live: fromList, isLoading: false };
  if (attempt.data?.deployment) return { live: attempt.data.deployment, isLoading: false };
  if (attempt.isLoading) return { live: null, isLoading: true };
  // the fetch failed: the list is the best remaining answer
  return { live: liveFor(liveByEnvironment(listed), env), isLoading: false };
}

export function useApplicationDeployments(id: string | null | undefined, limit?: number) {
  return useQuery({
    queryKey: queryKeys.applicationDeployments(id ?? "", limit),
    queryFn: () => api.applications.deployments(id!, limit),
    enabled: !!id,
  });
}

/**
 * PLAN_13 S0 — which runtimes exist and which deploy targets can honour each.
 * Served rather than hard-coded here: the answer is a property of the drivers,
 * and a second copy in the client would be a second answer that drifts.
 */
export function useRuntimeCatalog() {
  return useQuery({
    queryKey: queryKeys.appRuntimes(),
    queryFn: () => api.applications.runtimes(),
    staleTime: 10 * 60 * 1000,
  });
}

/** CI projects / deploy services that no Application wraps yet. */
export function useAdoptableSources(enabled = true) {
  return useQuery({
    queryKey: queryKeys.adoptable(),
    queryFn: () => api.applications.adoptable(),
    enabled,
  });
}

/**
 * A1 detection. A mutation, not a query: it is an explicit user action against a
 * third-party API, so it must not fire on render or refetch on window focus.
 */
export function useDetectRepo() {
  return useMutation({ mutationFn: (body: DetectInput) => api.applications.detect(body) });
}

/** The wizard's folder browser — sub-folders of `path` (a POST that changes nothing). */
export function useRepoFolders(args: { connectionId: string; repo: string; ref: string; path: string }, enabled = true) {
  return useQuery({
    queryKey: queryKeys.gitConnections({ id: args.connectionId, folders: args.repo, ref: args.ref, path: args.path }),
    queryFn: () => api.applications.folders(args),
    enabled: enabled && !!args.connectionId && !!args.repo && !!args.ref,
    staleTime: 60_000,
  });
}

/**
 * PLAN_11 R5 §38 — ask for a pipeline proposal. Also a mutation: a preview costs
 * a model call, so it must never fire on render. A preview changes nothing and
 * invalidates nothing; only an applied proposal does.
 */
export function useGeneratePipeline() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (body: GeneratePipelineInput) => api.applications.generatePipeline(body),
    onSuccess: (result) => {
      if (result.applied) qc.invalidateQueries({ queryKey: APPLICATIONS_ROOT });
    },
  });
}

export function useCreateApplication() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (body: CreateApplicationInput) => api.applications.create(body),
    onSuccess: () => qc.invalidateQueries({ queryKey: APPLICATIONS_ROOT }),
  });
}

export function useAdoptApplication() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (body: AdoptApplicationInput) => api.applications.adopt(body),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: APPLICATIONS_ROOT });
      qc.invalidateQueries({ queryKey: queryKeys.adoptable() });
    },
  });
}

export function useUpdateApplication() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, body }: { id: string; body: UpdateApplicationInput }) =>
      api.applications.update(id, body),
    onSuccess: () => qc.invalidateQueries({ queryKey: APPLICATIONS_ROOT }),
  });
}

export function useDeleteApplication() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => api.applications.remove(id),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: APPLICATIONS_ROOT });
      // the pipeline is deleted with the app; the deploy service becomes adoptable again
      qc.invalidateQueries({ queryKey: ["projects"] });
      qc.invalidateQueries({ queryKey: queryKeys.adoptable() });
    },
  });
}

// ── A2: Magic Deploy + live timeline ──────────────────────────────────────

export function useDeployApplication() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, body }: { id: string; body?: DeployInput }) => api.applications.deploy(id, body),
    // not returned: the caller opens the new attempt without waiting for refetches
    onSuccess: () => void qc.invalidateQueries({ queryKey: APPLICATIONS_ROOT }),
  });
}

export function useAppTimeline(
  id: string | null | undefined,
  query?: { deploymentId?: string; runId?: string; limit?: number },
) {
  return useQuery({
    queryKey: queryKeys.applicationTimeline(id ?? "", query),
    queryFn: () => api.applications.timeline(id!, query),
    enabled: !!id,
  });
}

/**
 * Live timeline. Each event arrives on `app:<id>` and is pushed into the cached
 * timeline rather than triggering a refetch — a build emits ~8 events and eight
 * round trips to render the same list would be silly.
 */
export function useAppTimelineStream(id: string | null | undefined, enabled = true) {
  const qc = useQueryClient();
  useEffect(() => {
    if (!id || !enabled) return;
    let handle: StreamHandle | null = null;
    let closed = false;
    // every timeline query of this app, whatever its args (the deployments page asks for more)
    const timelineKey = [...queryKeys.application(id), "timeline"];

    void applicationStream(id, {
      // live-only, so anything emitted between the timeline GET and this open
      // (or during a reconnect) is picked up by one refetch instead
      onOpen: () => void qc.invalidateQueries({ queryKey: timelineKey }),
      events: {
        event: (e) => {
          try {
            const event = JSON.parse(e.data) as AppDeployEvent;
            qc.setQueriesData<Timeline>({ queryKey: timelineKey }, (prev) => {
              if (!prev?.events || prev.events.some((x) => x.id === event.id)) return prev;
              // an event older than what is cached must not drag the phase back
              const newest = prev.events[prev.events.length - 1];
              if (newest && event.at < newest.at) return prev;
              const events = [...prev.events, event];
              return { ...prev, events, phase: event.phase };
            });
            // the card's status rollup comes from the deployment rows, not the
            // stream, so a terminal event still needs one refetch
            if (["success", "failed", "canceled", "rolled_back"].includes(event.phase)) {
              void qc.invalidateQueries({ queryKey: APPLICATIONS_ROOT });
            }
          } catch {
            // a malformed frame must not kill the stream
          }
        },
        // A3 — the classifier explains a failure moments after it lands; the
        // card should appear on its own, not on the next page visit
        failure: () => void qc.invalidateQueries({ queryKey: APPLICATIONS_ROOT }),
      },
    })
      .then((h) => {
        if (closed) h.close();
        else handle = h;
      })
      .catch(() => undefined);

    return () => {
      closed = true;
      handle?.close();
    };
  }, [id, enabled, qc]);
}

// ── A3: failure explanations (§14) + two-mode logs (§15) ──────────────────

export function useAppFailures(id: string | null | undefined, limit?: number) {
  return useQuery({
    queryKey: queryKeys.applicationFailures(id ?? "", limit),
    queryFn: () => api.applications.failures(id!, limit),
    enabled: !!id,
  });
}

/**
 * The explanation for one attempt. `ref` is a deployment id, a run id or
 * "latest" — each screen holds a different one and none should have to care.
 */
export function useAppFailure(id: string | null | undefined, ref: string | null | undefined) {
  return useQuery({
    queryKey: queryKeys.applicationFailure(id ?? "", ref ?? ""),
    queryFn: () => api.applications.failure(id!, ref!),
    enabled: !!id && !!ref,
  });
}

/**
 * "Fix Automatically". The action lives on the failure row; this only sends what
 * the user had to type, so the button cannot be talked into doing something else.
 */
export function useAutofixFailure() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, failureId, body }: { id: string; failureId: string; body?: AutofixInput }) =>
      api.applications.autofix(id, failureId, body),
    // not returned: the caller opens the new attempt without waiting for refetches
    onSuccess: () => void qc.invalidateQueries({ queryKey: APPLICATIONS_ROOT }),
  });
}

export function useAppLogs(id: string | null | undefined, query?: AppLogsQuery) {
  return useQuery({
    queryKey: queryKeys.applicationLogs(id ?? "", query),
    queryFn: () => api.applications.logs(id!, query),
    enabled: !!id,
  });
}

/**
 * A tail of what the instances print, read from the cluster. `refetchMs` polls:
 * the read is one list plus one log call per pod, and there is no stream to
 * subscribe to without a collector.
 */
export function useAppInstanceLogs(
  id: string | null | undefined,
  query: InstanceLogsQuery,
  opts?: { enabled?: boolean; refetchMs?: number | false },
) {
  return useQuery({
    queryKey: queryKeys.applicationInstanceLogs(id ?? "", query),
    queryFn: () => api.applications.instanceLogs(id!, query),
    enabled: !!id && (opts?.enabled ?? true),
    refetchInterval: opts?.refetchMs ?? false,
    placeholderData: (prev) => prev,
  });
}

/**
 * Live technical logs. The runner publishes each line on its own channel
 * (`pipeline-run:<id>` / `deployment:<id>`), so lines are appended to the cached
 * page instead of refetching the whole log every second.
 */
export function useAppLogStream(
  id: string | null | undefined,
  channel: string | null | undefined,
  query: AppLogsQuery | undefined,
  enabled: boolean,
) {
  const qc = useQueryClient();
  // the query object is rebuilt every render; its serialized key is not, and it
  // is what decides which cache entry the incoming lines belong to
  const keyString = JSON.stringify(queryKeys.applicationLogs(id ?? "", query));

  useEffect(() => {
    if (!id || !channel || !enabled) return;
    const key = JSON.parse(keyString) as unknown[];
    let handle: StreamHandle | null = null;
    let closed = false;

    void openStream(channel, {
      events: {
        log: (e) => {
          try {
            const line = JSON.parse(e.data) as AppLogLine;
            if (typeof line?.line !== "string") return;
            qc.setQueryData<AppLogs>(key, (prev) => {
              if (!prev || prev.mode !== "technical") return prev;
              return { ...prev, lines: [...prev.lines, line] };
            });
          } catch {
            // one malformed frame must not kill the stream
          }
        },
        // a terminal status changes the summary, the phase and the failure card
        status: () => void qc.invalidateQueries({ queryKey: APPLICATIONS_ROOT }),
      },
    })
      .then((h) => {
        if (closed) h.close();
        else handle = h;
      })
      .catch(() => undefined);

    return () => {
      closed = true;
      handle?.close();
    };
  }, [id, channel, enabled, keyString, qc]);
}

// ── A4: variables, secrets, promotion (§16) ───────────────────────────────

export function useAppVars(id: string | null | undefined, envId: string | null | undefined) {
  return useQuery({
    queryKey: queryKeys.applicationVars(id ?? "", envId ?? ""),
    queryFn: () => api.applications.vars.list(id!, envId!),
    enabled: !!id && !!envId,
  });
}

export function usePutAppVars() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, envId, body }: { id: string; envId: string; body: PutVarsInput }) =>
      api.applications.vars.put(id, envId, body),
    onSuccess: () => qc.invalidateQueries({ queryKey: APPLICATIONS_ROOT }),
  });
}

export function useDeleteAppVar() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({
      id,
      envId,
      key,
      confirmEnvironment,
    }: {
      id: string;
      envId: string;
      key: string;
      confirmEnvironment?: string;
    }) => api.applications.vars.remove(id, envId, key, confirmEnvironment),
    onSuccess: () => qc.invalidateQueries({ queryKey: APPLICATIONS_ROOT }),
  });
}

/**
 * The promotion preview. Only fetched once a source environment is picked — the
 * diff of an environment against itself is not a thing a user asked for.
 */
export function useAppVarsDiff(
  id: string | null | undefined,
  envId: string | null | undefined,
  fromEnvId: string | null | undefined,
) {
  return useQuery({
    queryKey: queryKeys.applicationVarsDiff(id ?? "", envId ?? "", fromEnvId ?? ""),
    queryFn: () => api.applications.vars.diff(id!, envId!, fromEnvId!),
    enabled: !!id && !!envId && !!fromEnvId && envId !== fromEnvId,
  });
}

export function useCopyAppVars() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, envId, body }: { id: string; envId: string; body: CopyVarsInput }) =>
      api.applications.vars.copyFrom(id, envId, body),
    onSuccess: () => qc.invalidateQueries({ queryKey: APPLICATIONS_ROOT }),
  });
}

// ── A5: domains + SSL (§17) ───────────────────────────────────────────────

/**
 * A domain waiting on DNS changes on its own from the backend sweep, so the list
 * polls while anything is still pending and stops once everything settled.
 */
export function useAppDomains(id: string | null | undefined) {
  return useQuery({
    queryKey: queryKeys.applicationDomains(id ?? ""),
    queryFn: () => api.applications.domains.list(id!),
    enabled: !!id,
    refetchInterval: (query) => {
      const items = query.state.data?.items ?? [];
      const settling = items.some((d) => d.status !== "active" || d.acmeState === "pending");
      return settling ? 20_000 : false;
    },
  });
}

/** Which connected DNS provider holds this name. Asked only for something shaped like a hostname. */
export function useDetectAppDomain(id: string, domain: string) {
  return useQuery({
    queryKey: queryKeys.applicationDomainDetect(id, domain),
    queryFn: () => api.applications.domains.detect(id, domain),
    enabled: !!id && !!domain,
    staleTime: 60_000,
    retry: false,
  });
}

export function useCreateAppDomain() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, body }: { id: string; body: CreateDomainInput }) =>
      api.applications.domains.create(id, body),
    onSuccess: () => qc.invalidateQueries({ queryKey: APPLICATIONS_ROOT }),
  });
}

export function useVerifyAppDomain() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, domainId }: { id: string; domainId: string }) =>
      api.applications.domains.verify(id, domainId),
    onSuccess: () => qc.invalidateQueries({ queryKey: APPLICATIONS_ROOT }),
  });
}

export function useMoveAppDomain() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, domainId, environmentId }: { id: string; domainId: string; environmentId: string }) =>
      api.applications.domains.move(id, domainId, environmentId),
    onSuccess: () => qc.invalidateQueries({ queryKey: APPLICATIONS_ROOT }),
  });
}

export function useDeleteAppDomain() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, domainId }: { id: string; domainId: string }) =>
      api.applications.domains.remove(id, domainId),
    onSuccess: () => qc.invalidateQueries({ queryKey: APPLICATIONS_ROOT }),
  });
}

// ── A5: scaling (§18) ─────────────────────────────────────────────────────

export function useAppScaling(id: string | null | undefined, envId?: string) {
  return useQuery({
    queryKey: queryKeys.applicationScaling(id ?? "", envId),
    queryFn: () => api.applications.scaling.get(id!, envId),
    enabled: !!id,
  });
}

export function usePutAppScaling() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, body }: { id: string; body: PutScalingInput }) =>
      api.applications.scaling.put(id, body),
    onSuccess: () => qc.invalidateQueries({ queryKey: APPLICATIONS_ROOT }),
  });
}

// ── R2: resilience ────────────────────────────────────────────────────────

export function useAppResilience(id: string | null | undefined, envId?: string) {
  return useQuery({
    queryKey: queryKeys.applicationResilience(id ?? "", envId),
    queryFn: () => api.applications.resilience.get(id!, envId),
    enabled: !!id,
  });
}

export function usePutAppResilience() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, body }: { id: string; body: PutResilienceInput }) =>
      api.applications.resilience.put(id, body),
    onSuccess: () => qc.invalidateQueries({ queryKey: APPLICATIONS_ROOT }),
  });
}

// ── previews (docs/CI_GAPS.md B6) ─────────────────────────────────────────

/** polls while a preview is mid-flight, so "deploying" turns into a URL without a reload */
export function useAppPreviews(id: string | null | undefined) {
  return useQuery({
    queryKey: queryKeys.applicationPreviews(id ?? ""),
    queryFn: () => api.applications.previews.get(id!),
    enabled: !!id,
    refetchInterval: (q) =>
      q.state.data?.previews?.some((p) => p.status === "deploying" || p.status === "removing") ? 5_000 : false,
  });
}

export function useSaveAppPreviewSettings(id: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (body: AppPreviewSettings) => api.applications.previews.saveSettings(id, body),
    onSuccess: () => qc.invalidateQueries({ queryKey: queryKeys.applicationPreviews(id) }),
  });
}

export function useRemoveAppPreview(id: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (previewId: string) => api.applications.previews.remove(id, previewId),
    onSuccess: () => qc.invalidateQueries({ queryKey: queryKeys.applicationPreviews(id) }),
  });
}

// ── docs/APP_STORAGE.md: persistent disks ─────────────────────────────────

export function useAppStorage(id: string | null | undefined, envId?: string) {
  return useQuery({
    queryKey: queryKeys.applicationStorage(id ?? "", envId),
    queryFn: () => api.applications.storage.get(id!, envId),
    enabled: !!id,
  });
}

/**
 * Every storage write invalidates the whole application: a single-node disk
 * changes what the Scaling form may offer, so the two must re-read together.
 */
export function usePutAppVolume() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, name, body }: { id: string; name: string; body: PutVolumeInput }) =>
      api.applications.storage.put(id, name, body),
    onSuccess: () => qc.invalidateQueries({ queryKey: APPLICATIONS_ROOT }),
  });
}

export function useDetachAppVolume() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, name, query }: { id: string; name: string; query: VolumeEnvInput }) =>
      api.applications.storage.detach(id, name, query),
    onSuccess: () => qc.invalidateQueries({ queryKey: APPLICATIONS_ROOT }),
  });
}

export function useDeleteAppVolumeData() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, name, body }: { id: string; name: string; body: VolumeEnvInput & { confirmName: string } }) =>
      api.applications.storage.deleteData(id, name, body),
    onSuccess: () => qc.invalidateQueries({ queryKey: APPLICATIONS_ROOT }),
  });
}

// ── power: stop / start ───────────────────────────────────────────────────

export function useAppPower(id: string | null | undefined, envId?: string) {
  return useQuery({
    queryKey: queryKeys.applicationPower(id ?? "", envId),
    queryFn: () => api.applications.power.get(id!, envId),
    enabled: !!id,
  });
}

export function useSetAppPower() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, action, body }: { id: string; action: "stop" | "start"; body: AppPowerInput }) =>
      action === "stop" ? api.applications.power.stop(id, body) : api.applications.power.start(id, body),
    // scaling, metrics and the overview all read the same workload
    onSuccess: () => qc.invalidateQueries({ queryKey: APPLICATIONS_ROOT }),
  });
}

// ── A6: metrics (§21) + infrastructure summary (§20) ──────────────────────

/**
 * The seven series. Polls while the page is open at roughly the sampler's own
 * interval — asking faster than the backend samples only redraws the same points.
 */
export function useAppMetrics(
  id: string | null | undefined,
  query?: { environmentId?: string; range?: MetricRange },
) {
  return useQuery({
    queryKey: queryKeys.applicationMetrics(id ?? "", query),
    queryFn: () => api.applications.metrics(id!, query),
    enabled: !!id,
    refetchInterval: 60_000,
  });
}

/**
 * `useAppMetrics` for several applications at once (the workspace overview's rows) —
 * one query each, keyed exactly like the single hook, so opening an app reuses it.
 */
export function useAppMetricsList(ids: string[], query?: { range?: MetricRange }) {
  return useQueries({
    queries: ids.map((id) => ({
      queryKey: queryKeys.applicationMetrics(id, query),
      queryFn: () => api.applications.metrics(id, query),
      refetchInterval: 60_000,
    })),
  });
}

export function useInfrastructureSummary() {
  return useQuery({
    queryKey: queryKeys.applicationsSummary(),
    queryFn: () => api.applications.summary(),
    staleTime: 30_000,
  });
}

// ── A7: pipeline builder + templates (§10, §11, §12) ──────────────────────

export function useAppPipeline(id: string | null | undefined, envId?: string) {
  return useQuery({
    queryKey: queryKeys.applicationPipeline(id ?? "", envId),
    queryFn: () => api.applications.pipeline.get(id!, envId),
    enabled: !!id,
  });
}

export function useSaveAppPipeline() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, definition }: { id: string; definition: PipelineDefinition }) =>
      api.applications.pipeline.save(id, definition),
    onSuccess: () => qc.invalidateQueries({ queryKey: APPLICATIONS_ROOT }),
  });
}

/**
 * Template switch. A preview (`apply` unset) must NOT invalidate anything — it
 * changed nothing, and refetching would make the preview look like a commit.
 */
export function useSwitchTemplate() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, body }: { id: string; body: TemplateSwitchInput }) =>
      api.applications.pipeline.template(id, body),
    onSuccess: (result) => {
      if (result.applied) qc.invalidateQueries({ queryKey: APPLICATIONS_ROOT });
    },
  });
}

/** The YAML tier. Refetches with the app tree, so a canvas save moves its `hash` too. */
export function useAppPipelineSource(id: string | null | undefined, enabled = true) {
  return useQuery({
    queryKey: queryKeys.applicationPipelineSource(id ?? ""),
    queryFn: () => api.applications.pipeline.source(id!),
    enabled: !!id && enabled,
  });
}

/** Save — or with `dryRun`, only check — YAML. A dry run changed nothing and invalidates nothing. */
export function useSaveAppPipelineSource() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, body }: { id: string; body: { source: string; hash?: string; dryRun?: boolean } }) =>
      api.applications.pipeline.saveSource(id, body),
    onSuccess: (result) => {
      if (result.saved) qc.invalidateQueries({ queryKey: APPLICATIONS_ROOT });
    },
  });
}

/** "Manage in Ibrahim". A preview must not invalidate — same rule as a template switch. */
export function useTakeOverPipeline() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, body }: { id: string; body: { apply?: boolean; expectedSourceHash?: string } }) =>
      api.applications.pipeline.takeOver(id, body),
    onSuccess: (result) => {
      if (result.applied) qc.invalidateQueries({ queryKey: APPLICATIONS_ROOT });
    },
  });
}

export function useReturnPipelineToRepository() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => api.applications.pipeline.returnToRepository(id),
    onSuccess: () => qc.invalidateQueries({ queryKey: APPLICATIONS_ROOT }),
  });
}

export function useAppChanges(
  id: string | null | undefined,
  query?: { environmentId?: string; limit?: number; branch?: string },
) {
  return useQuery({
    queryKey: queryKeys.applicationChanges(id ?? "", query),
    queryFn: () => api.applications.changes(id!, query),
    enabled: !!id,
  });
}

/** A commit's diff, or `base`...`sha`. Commits are immutable, so it never goes stale. */
export function useAppCommitDiff(id: string | null | undefined, sha: string | null | undefined, base?: string | null) {
  return useQuery({
    queryKey: queryKeys.applicationCommitDiff(id ?? "", sha ?? "", base),
    queryFn: () => api.applications.commitDiff(id!, sha!, base ?? undefined),
    enabled: !!id && !!sha,
    staleTime: Infinity,
    retry: false,
  });
}

export function useAppApprovals(id: string | null | undefined, limit?: number) {
  return useQuery({
    queryKey: queryKeys.applicationApprovals(id ?? "", limit),
    queryFn: () => api.applications.approvals.list(id!, limit),
    enabled: !!id,
  });
}

/**
 * Approve or reject. Approving releases and so returns the deployment it
 * started; rejecting returns only the decided request — both are normalized to
 * one shape so the caller does not branch on which button was pressed.
 */
export function useDecideApproval() {
  const qc = useQueryClient();
  return useMutation<
    ApprovalDecisionResult,
    Error,
    { id: string; approvalId: string; decision: "approve" | "reject"; reason?: string }
  >({
    mutationFn: async ({ id, approvalId, decision, reason }) => {
      if (decision === "approve") return api.applications.approvals.approve(id, approvalId, reason);
      const approval = await api.applications.approvals.reject(id, approvalId, reason);
      return { approval, deploy: null, message: "Release rejected." };
    },
    // not returned: the caller opens the new attempt without waiting for refetches
    onSuccess: () => void qc.invalidateQueries({ queryKey: APPLICATIONS_ROOT }),
  });
}

export function useCreateAppEnvironment() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, body }: { id: string; body: CreateEnvironmentInput }) =>
      api.applications.environments.create(id, body),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: APPLICATIONS_ROOT });
      // the server re-syncs the project's branch rules from the environments
      qc.invalidateQueries({ queryKey: ["projects"] });
    },
  });
}

/** The wizard's settings step — waits for a source; the name only changes the suggestions. */
export function useAppEnvSetupPreview(
  id: string,
  fromEnvironmentId: string | undefined,
  name: string,
  enabled = true,
) {
  return useQuery({
    queryKey: queryKeys.applicationEnvSetupPreview(id, fromEnvironmentId, name),
    queryFn: () => api.applications.environments.setupPreview(id, { fromEnvironmentId, name }),
    enabled: !!id && enabled,
    placeholderData: (prev) => prev,
  });
}

export function useSetupAppEnvironment() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, body }: { id: string; body: EnvSetupInput }) => api.applications.environments.setup(id, body),
    onSuccess: () => {
      // environments, vars, domains, deployments — every one lives under the app's key
      qc.invalidateQueries({ queryKey: APPLICATIONS_ROOT });
      qc.invalidateQueries({ queryKey: ["projects"] });
    },
  });
}

export function useUpdateAppEnvironment() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, envId, body }: { id: string; envId: string; body: UpdateEnvironmentInput }) =>
      api.applications.environments.update(id, envId, body),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: APPLICATIONS_ROOT });
      // the server re-syncs the project's branch rules from the environments
      qc.invalidateQueries({ queryKey: ["projects"] });
    },
  });
}

export function useDeleteAppEnvironment() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, envId }: { id: string; envId: string }) =>
      api.applications.environments.remove(id, envId),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: APPLICATIONS_ROOT });
      // the server re-syncs the project's branch rules from the environments
      qc.invalidateQueries({ queryKey: ["projects"] });
    },
  });
}

// ---- docs/APPS.md — the application as a service home -----------------------------------------

/** The decision overview. Polls once a minute: it is the page somebody leaves open. */
/** Release readiness setup — the proposed pipeline change for one check. */
export function useSafetySetupPlan(id: string, check: SafetyCheck, level: ScanLevel | undefined, enabled: boolean) {
  return useQuery({
    queryKey: queryKeys.applicationSafetySetup(id, check, level),
    queryFn: () => api.applications.safetySetup(id, check, level),
    enabled: enabled && !!id,
    staleTime: 0,
  });
}

export function useApplySafetySetup(id: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ check, hash, level }: { check: SafetyCheck; hash: string; level?: ScanLevel }) =>
      api.applications.applySafetySetup(id, check, { hash, ...(level ? { level } : {}) }),
    // the overview row, the pipeline canvas and its YAML all read what this changed
    onSuccess: () => qc.invalidateQueries({ queryKey: APPLICATIONS_ROOT }),
  });
}

export function useLoadTestSetup(id: string, enabled: boolean) {
  return useQuery({
    queryKey: queryKeys.applicationLoadTestSetup(id),
    queryFn: () => api.applications.loadTestSetup(id),
    enabled: enabled && !!id,
    staleTime: 0,
  });
}

export function useLoadTestGate(id: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (body: { testId: string; environmentId: string; hash: string }) => api.applications.loadTestGate(id, body),
    onSuccess: () => qc.invalidateQueries({ queryKey: APPLICATIONS_ROOT }),
  });
}

export function useAppOverview(id: string | null | undefined, query?: { environmentId?: string; range?: MetricRange }) {
  return useQuery({
    queryKey: queryKeys.applicationOverview(id ?? "", query),
    queryFn: () => api.applications.overview(id!, query),
    enabled: !!id,
    refetchInterval: 60_000,
  });
}

export function useAppStory(
  id: string | null | undefined,
  query?: { environmentId?: string; range?: MetricRange; from?: string; to?: string },
) {
  return useQuery({
    queryKey: queryKeys.applicationStory(id ?? "", query),
    queryFn: () => api.applications.story(id!, query),
    enabled: !!id,
  });
}

export function useAppRelations(id: string | null | undefined, environmentId?: string) {
  return useQuery({
    queryKey: queryKeys.applicationRelations(id ?? "", environmentId),
    queryFn: () => api.applications.relations.list(id!, environmentId),
    enabled: !!id,
  });
}

/** Relationships feed the overview and the map, so every write refreshes the application. */
export function useAddAppRelation() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, body }: { id: string; body: CreateRelationInput }) => api.applications.relations.add(id, body),
    onSuccess: (_r, { id }) => qc.invalidateQueries({ queryKey: queryKeys.application(id) }),
  });
}

export function useRejectAppRelation() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, key }: { id: string; key: string }) => api.applications.relations.reject(id, key),
    onSuccess: (_r, { id }) => qc.invalidateQueries({ queryKey: queryKeys.application(id) }),
  });
}

export function useRemoveAppRelation() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, key }: { id: string; key: string }) => api.applications.relations.remove(id, key),
    onSuccess: (_r, { id }) => qc.invalidateQueries({ queryKey: queryKeys.application(id) }),
  });
}
