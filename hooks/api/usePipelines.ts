// Pipeline hooks: projects, runs, git connections, firewall rules, analytics.
"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api } from "@/lib/api";
import type {
  AnalyticsRange,
  ConnectProviderId,
  CreateProjectInput,
  PipelineRunStatus,
  Release,
  UpdateProjectInput,
} from "@/lib/api/endpoints/pipelines";
import type { ListQuery } from "@/lib/api/types";
import { queryKeys } from "./queryKeys";

export function useProjects(args?: ListQuery) {
  return useQuery({ queryKey: queryKeys.projects(args), queryFn: () => api.pipelines.projects.list(args) });
}

export function useProject(id: string) {
  return useQuery({
    queryKey: queryKeys.projects({ id }),
    queryFn: () => api.pipelines.projects.get(id),
    enabled: !!id,
  });
}

/** The repo webhook as the provider reports it — a provider call, so not refetched on focus. */
export function useProjectWebhook(id: string) {
  return useQuery({
    queryKey: queryKeys.projectWebhook(id),
    queryFn: () => api.pipelines.projects.webhook(id),
    enabled: !!id,
    refetchOnWindowFocus: false,
    staleTime: 60_000,
  });
}

export function useInstallProjectWebhook() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => api.pipelines.projects.installWebhook(id),
    onSuccess: (status, id) => {
      qc.setQueryData(queryKeys.projectWebhook(id), status);
      qc.invalidateQueries({ queryKey: ["git-connections"] });
    },
  });
}

export function useProjectRuns(id: string, args?: ListQuery & { status?: PipelineRunStatus; branch?: string }) {
  return useQuery({
    queryKey: queryKeys.projects({ id, runs: true, ...args }),
    queryFn: () => api.pipelines.projects.runs(id, args),
    enabled: !!id,
  });
}

/**
 * PLAN_11 R6 §30 — the asset bundles this project still serves. Read from the
 * object store's own index, so it cannot claim a bundle that is not resolvable.
 */
export function useProjectStaticAssets(id: string | null | undefined) {
  return useQuery({
    queryKey: queryKeys.projectStaticAssets(id ?? ""),
    queryFn: () => api.pipelines.projects.staticAssets(id!),
    enabled: !!id,
  });
}

export function useCreateProject() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (body: CreateProjectInput) => api.pipelines.projects.create(body),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["projects"] }),
  });
}

export function useUpdateProject() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, body }: { id: string; body: UpdateProjectInput }) =>
      api.pipelines.projects.update(id, body),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["projects"] }),
  });
}

export function useDeleteProject() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => api.pipelines.projects.remove(id),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["projects"] }),
  });
}

export function useDispatchRun() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, branch, sha }: { id: string; branch?: string; sha?: string }) =>
      api.pipelines.projects.dispatchRun(id, { branch, sha }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["projects"] }),
  });
}

export function useProjectBranches(id: string) {
  return useQuery({
    queryKey: queryKeys.projects({ id, branches: true }),
    queryFn: () => api.pipelines.projects.branches(id),
    enabled: !!id,
  });
}

export function useProjectCommits(
  id: string,
  branch?: string,
  opts?: { limit?: number; enabled?: boolean },
) {
  return useQuery({
    queryKey: queryKeys.projects({ id, commits: true, branch, limit: opts?.limit }),
    queryFn: () => api.pipelines.projects.commits(id, { branch, limit: opts?.limit }),
    // a closed picker should cost nothing, so the caller can gate the fetch
    enabled: !!id && (opts?.enabled ?? true),
  });
}

export function useCancelRun() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (runId: string) => api.pipelines.runs.cancel(runId),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["projects"] }),
  });
}

export function useRetryRun() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (arg: string | { runId: string; noCache?: boolean }) =>
      typeof arg === "string" ? api.pipelines.runs.retry(arg) : api.pipelines.runs.retry(arg.runId, { noCache: arg.noCache }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["projects"] }),
  });
}

export function useRunArtifacts(runId: string | null | undefined) {
  return useQuery({
    queryKey: queryKeys.projects({ runId, artifacts: true }),
    queryFn: () => api.pipelines.runs.artifacts(runId!),
    enabled: !!runId,
  });
}

// ---- PLAN_11 §17 test results / §22 releases --------------------------------------

/** Every `test-report` step of one run, plus the roll-up the header shows. */
export function useRunTests(runId: string | null | undefined) {
  return useQuery({
    queryKey: queryKeys.runTests(runId ?? ""),
    queryFn: () => api.pipelines.runs.tests(runId!),
    enabled: !!runId,
  });
}

/**
 * The release a run produced. A run that failed produced none, so a 404 here is
 * an answer, not an error — it is not retried and it does not surface as one.
 */
export function useRunRelease(runId: string | null | undefined) {
  return useQuery({
    queryKey: queryKeys.runRelease(runId ?? ""),
    queryFn: () => api.pipelines.runs.release(runId!),
    enabled: !!runId,
    retry: false,
  });
}

/** PLAN_11 R2 §12 — the build's security scans. */
export function useRunScans(runId: string | null | undefined) {
  return useQuery({
    queryKey: queryKeys.runScans(runId ?? ""),
    queryFn: () => api.pipelines.runs.scans(runId!),
    enabled: !!runId,
  });
}

/** PLAN_11 R2 §42 — whether a cosign key is stored. Never the key itself. */
export function useSigningKeyStatus() {
  return useQuery({
    queryKey: queryKeys.signingKey(),
    queryFn: () => api.pipelines.signingKey.status(),
  });
}

export function useSetSigningKey() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (body: { privateKey: string; password?: string }) => api.pipelines.signingKey.set(body),
    onSuccess: () => qc.invalidateQueries({ queryKey: queryKeys.signingKey() }),
  });
}

/** "Create a signing key" — generated by cosign on the server, stored in the vault. */
export function useGenerateSigningKey() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (body: { replace?: boolean } = {}) => api.pipelines.signingKey.generate(body),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: queryKeys.signingKey() });
      qc.invalidateQueries({ queryKey: ["applications"] });
    },
  });
}

export function useRemoveSigningKey() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: () => api.pipelines.signingKey.remove(),
    onSuccess: () => qc.invalidateQueries({ queryKey: queryKeys.signingKey() }),
  });
}

export function useReleases(args?: {
  projectId?: string;
  status?: Release["status"];
  limit?: number;
  before?: string;
}) {
  return useQuery({
    queryKey: queryKeys.releases(args),
    queryFn: () => api.pipelines.releases.list(args),
    // a release list is only interesting once the project exists
    enabled: args?.projectId !== null,
  });
}

export function useRelease(id: string | null | undefined) {
  return useQuery({
    queryKey: queryKeys.release(id ?? ""),
    queryFn: () => api.pipelines.releases.get(id!),
    enabled: !!id,
  });
}

export function useReleaseArtifacts(id: string | null | undefined) {
  return useQuery({
    queryKey: queryKeys.releaseArtifacts(id ?? ""),
    queryFn: () => api.pipelines.releases.artifacts(id!),
    enabled: !!id,
  });
}

export function useRevokeRelease() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, notes }: { id: string; notes?: string }) =>
      api.pipelines.releases.revoke(id, { notes }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["releases"] }),
  });
}

/** Build-time secrets — project scoped, distinct from an app's runtime vars. */
export function useProjectSecrets(id: string | null | undefined) {
  return useQuery({
    queryKey: queryKeys.projects({ id, secrets: true }),
    queryFn: () => api.pipelines.projects.listSecrets(id!),
    enabled: !!id,
  });
}

export function useSetProjectSecret() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, key, value }: { id: string; key: string; value: string }) =>
      api.pipelines.projects.setSecret(id, { key, value }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["projects"] }),
  });
}

export function useDeleteProjectSecret() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, key }: { id: string; key: string }) =>
      api.pipelines.projects.deleteSecret(id, key),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["projects"] }),
  });
}

export function useGitConnections(args?: ListQuery) {
  return useQuery({
    queryKey: queryKeys.gitConnections(args),
    queryFn: () => api.pipelines.gitConnections.list(args),
  });
}

export function useCreateGitConnection() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (body: {
      provider: "github" | "gitlab" | "bitbucket";
      authType: "oauth" | "pat";
      token: string;
      username?: string;
      baseUrl?: string;
    }) => api.pipelines.gitConnections.create(body),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["git-connections"] }),
  });
}

export function useDeleteGitConnection() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => api.pipelines.gitConnections.remove(id),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["git-connections"] }),
  });
}

/** Is a GitHub App registered on this deployment (docs/CONNECT_APPS.md §3)? */
export function useGithubApp() {
  return useQuery({
    queryKey: queryKeys.githubApp(),
    queryFn: () => api.pipelines.githubApp.status(),
    staleTime: 60_000,
  });
}

export function useGithubAppManifest() {
  return useMutation({
    mutationFn: (body: { org?: string; public?: boolean }) => api.pipelines.githubApp.manifest(body),
  });
}

export function useRemoveGithubApp() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: () => api.pipelines.githubApp.remove(),
    onSuccess: () => qc.invalidateQueries({ queryKey: queryKeys.githubApp() }),
  });
}

export function useGithubAppInstall() {
  return useMutation({
    mutationFn: (body: { returnTo?: string }) => api.pipelines.githubApp.install(body),
  });
}

/** Which providers offer "Connect with X" here, and how to register one (docs/CONNECT_APPS.md §4). */
export function useConnectProviders() {
  return useQuery({
    queryKey: queryKeys.connectProviders(),
    queryFn: () => api.pipelines.connect.providers(),
    staleTime: 60_000,
  });
}

export function useRegisterConnectApp() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ provider, ...body }: { provider: ConnectProviderId; clientId: string; clientSecret?: string; host?: string; scopes?: string[] }) =>
      api.pipelines.connect.register(provider, body),
    onSuccess: () => qc.invalidateQueries({ queryKey: queryKeys.connectProviders() }),
  });
}

export function useRemoveConnectApp() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (provider: ConnectProviderId) => api.pipelines.connect.remove(provider),
    onSuccess: () => qc.invalidateQueries({ queryKey: queryKeys.connectProviders() }),
  });
}

/** The choices a parked sign-in offers (several Jira sites). Never retried: a pick is short-lived. */
export function useConnectPickChoices(provider: ConnectProviderId, pick: string | null) {
  return useQuery({
    queryKey: queryKeys.connectPick(provider, pick ?? ""),
    queryFn: () => api.pipelines.connect.pickChoices(provider, pick!),
    enabled: Boolean(pick),
    retry: false,
    staleTime: Infinity,
  });
}

export function useConnectPick() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ provider, pick, choice }: { provider: ConnectProviderId; pick: string; choice: string }) =>
      api.pipelines.connect.pick(provider, pick, choice),
    onSuccess: (r) =>
      r.accountId
        ? Promise.all([
            qc.invalidateQueries({ queryKey: ["cloud-accounts"] }),
            qc.invalidateQueries({ queryKey: queryKeys.cloudflareAccounts() }),
          ])
        : qc.invalidateQueries({ queryKey: ["data-sources"] }),
  });
}

export function useConnectStart() {
  return useMutation({
    mutationFn: ({ provider, returnTo }: { provider: ConnectProviderId; returnTo?: string }) =>
      api.pipelines.connect.start(provider, { returnTo }),
  });
}

/** One provider call per project on the connection, so it runs only when asked for. */
export function useGitConnectionWebhooks(connectionId: string, enabled: boolean) {
  return useQuery({
    queryKey: queryKeys.gitConnectionWebhooks(connectionId),
    queryFn: () => api.pipelines.gitConnections.webhooks(connectionId),
    enabled: enabled && !!connectionId,
    refetchOnWindowFocus: false,
  });
}

export function useGitRepos(connectionId: string, search?: string) {
  return useQuery({
    queryKey: queryKeys.gitConnections({ id: connectionId, repos: true, search }),
    queryFn: () => api.pipelines.gitConnections.repos(connectionId, { search }),
    enabled: !!connectionId,
  });
}

/** Branches of a repo before it is a project — PLAN_6 A1 source picker. */
export function useGitBranches(connectionId: string, repo: string) {
  return useQuery({
    queryKey: queryKeys.gitConnections({ id: connectionId, branches: repo }),
    queryFn: () => api.pipelines.gitConnections.branches(connectionId, repo),
    enabled: !!connectionId && !!repo,
  });
}

export function useDomains(projectId: string) {
  return useQuery({
    queryKey: queryKeys.projects({ id: projectId, domains: true }),
    queryFn: () => api.pipelines.domains.list(projectId),
    enabled: !!projectId,
  });
}

export function useAddDomain() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ projectId, domain, branch }: { projectId: string; domain: string; branch?: string }) =>
      api.pipelines.domains.add(projectId, { domain, branch }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["projects"] }),
  });
}

export function useRemoveDomain() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => api.pipelines.domains.remove(id),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["projects"] }),
  });
}

export function useFirewallRules(args?: ListQuery) {
  return useQuery({
    queryKey: queryKeys.firewallRules(args),
    queryFn: () => api.pipelines.firewallRules.list(args),
  });
}

export function useCreateFirewallRule() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (body: Parameters<typeof api.pipelines.firewallRules.create>[0]) =>
      api.pipelines.firewallRules.create(body),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["firewall-rules"] }),
  });
}

export function useUpdateFirewallRule() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, body }: { id: string; body: Parameters<typeof api.pipelines.firewallRules.update>[1] }) =>
      api.pipelines.firewallRules.update(id, body),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["firewall-rules"] }),
  });
}

export function useDeleteFirewallRule() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => api.pipelines.firewallRules.remove(id),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["firewall-rules"] }),
  });
}

export function useAnalyticsSummary(projectId: string, range?: AnalyticsRange) {
  return useQuery({
    queryKey: queryKeys.projects({ id: projectId, analytics: "summary", range }),
    queryFn: () => api.pipelines.analytics.summary(projectId, { range }),
    enabled: !!projectId,
  });
}

export function useAnalyticsTimeseries(projectId: string, range?: AnalyticsRange) {
  return useQuery({
    queryKey: queryKeys.projects({ id: projectId, analytics: "timeseries", range }),
    queryFn: () => api.pipelines.analytics.timeseries(projectId, { range }),
    enabled: !!projectId,
  });
}

export function useAnalyticsPages(projectId: string, range?: AnalyticsRange) {
  return useQuery({
    queryKey: queryKeys.projects({ id: projectId, analytics: "pages", range }),
    queryFn: () => api.pipelines.analytics.pages(projectId, { range }),
    enabled: !!projectId,
  });
}

export function useAnalyticsReferrers(projectId: string, range?: AnalyticsRange) {
  return useQuery({
    queryKey: queryKeys.projects({ id: projectId, analytics: "referrers", range }),
    queryFn: () => api.pipelines.analytics.referrers(projectId, { range }),
    enabled: !!projectId,
  });
}

export function useAnalyticsDevices(projectId: string, range?: AnalyticsRange) {
  return useQuery({
    queryKey: queryKeys.projects({ id: projectId, analytics: "devices", range }),
    queryFn: () => api.pipelines.analytics.devices(projectId, { range }),
    enabled: !!projectId,
  });
}

export function useAnalyticsGeo(projectId: string, range?: AnalyticsRange) {
  return useQuery({
    queryKey: queryKeys.projects({ id: projectId, analytics: "geo", range }),
    queryFn: () => api.pipelines.analytics.geo(projectId, { range }),
    enabled: !!projectId,
  });
}

// ---- docs/CI_GAPS.md G8 — workspace step library ------------------------------------

export function usePipelineLibrary() {
  return useQuery({ queryKey: queryKeys.pipelineLibrary(), queryFn: () => api.pipelines.library.list() });
}

export function usePipelineLibraryItem(id: string | null) {
  return useQuery({
    queryKey: queryKeys.pipelineLibraryItem(id ?? ""),
    queryFn: () => api.pipelines.library.get(id!),
    enabled: !!id,
  });
}

export function usePipelineLibraryUsage(id: string | null) {
  return useQuery({
    queryKey: queryKeys.pipelineLibraryUsage(id ?? ""),
    queryFn: () => api.pipelines.library.usage(id!),
    enabled: !!id,
  });
}

export function usePipelineLibraryDiff(id: string | null, from: number | null, to: number | null) {
  return useQuery({
    queryKey: queryKeys.pipelineLibraryDiff(id ?? "", from ?? 0, to ?? 0),
    queryFn: () => api.pipelines.library.diff(id!, from!, to!),
    enabled: !!id && !!from && !!to && from !== to,
  });
}

export function useCreateLibraryItem() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: api.pipelines.library.create,
    onSuccess: () => qc.invalidateQueries({ queryKey: queryKeys.pipelineLibrary() }),
  });
}

export function useLibraryStarters() {
  return useQuery({ queryKey: queryKeys.pipelineLibraryStarters(), queryFn: () => api.pipelines.library.starters() });
}

export function useAddLibraryStarter() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ starterId, name }: { starterId: string; name?: string }) =>
      api.pipelines.library.addStarter(starterId, name ? { name } : {}),
    onSuccess: () => qc.invalidateQueries({ queryKey: queryKeys.pipelineLibrary() }),
  });
}

export function useLibraryDuplicates() {
  return useQuery({ queryKey: queryKeys.pipelineLibraryDuplicates(), queryFn: () => api.pipelines.library.duplicates() });
}

/** Makes the item and swaps it into the ticked pipelines — so the pipelines' own views move too. */
export function useApplyLibraryDuplicate() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, ...body }: { id: string; name: string; description?: string; replace: string[] }) =>
      api.pipelines.library.applyDuplicate(id, body),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: queryKeys.pipelineLibrary() });
      qc.invalidateQueries({ queryKey: ["projects"] });
      qc.invalidateQueries({ queryKey: ["applications"] });
    },
  });
}

/** A preview only — nothing is written. */
export function useExtractLibraryItem() {
  return useMutation({ mutationFn: api.pipelines.library.extract });
}

export function useUpgradeLibraryPins(id: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (body: { projectIds: string[]; to?: number }) => api.pipelines.library.upgrade(id, body),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: queryKeys.pipelineLibrary() });
      qc.invalidateQueries({ queryKey: ["projects"] });
      qc.invalidateQueries({ queryKey: ["applications"] });
    },
  });
}

export function usePublishLibraryVersion(id: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (body: { source: string; changelog?: string }) => api.pipelines.library.publish(id, body),
    // the list, the item and its usage ("behind by") all move
    onSuccess: () => qc.invalidateQueries({ queryKey: queryKeys.pipelineLibrary() }),
  });
}

export function useDeleteLibraryItem() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => api.pipelines.library.remove(id),
    onSuccess: () => qc.invalidateQueries({ queryKey: queryKeys.pipelineLibrary() }),
  });
}

// ---- docs/CI_GAPS.md G7 — debug a failed job ----------------------------------------

export function useStartDebugSession() {
  return useMutation({
    mutationFn: ({ runId, jobId }: { runId: string; jobId: string }) => api.pipelines.debug.start(runId, jobId),
  });
}

export function useDebugSession(id: string | null) {
  return useQuery({
    queryKey: queryKeys.debugSession(id ?? ""),
    queryFn: () => api.pipelines.debug.get(id!),
    enabled: !!id,
    // the countdown and "ended because…" are read off this
    refetchInterval: 15_000,
  });
}

export function useEndDebugSession() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => api.pipelines.debug.end(id),
    onSuccess: (_d, id) => qc.invalidateQueries({ queryKey: queryKeys.debugSession(id) }),
  });
}

// ---- docs/CI_GAPS.md G10 / G11 --------------------------------------------------------

export function useProjectPlacements(projectId: string | null) {
  return useQuery({
    queryKey: queryKeys.projectPlacements(projectId ?? ""),
    queryFn: () => api.pipelines.placements.list(projectId!),
    enabled: !!projectId,
  });
}

export function useApprovePlacement(projectId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (jobId: string) => api.pipelines.placements.approve(projectId, jobId),
    onSuccess: () => qc.invalidateQueries({ queryKey: queryKeys.projectPlacements(projectId) }),
  });
}

export function useRevokePlacement(projectId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (jobId: string) => api.pipelines.placements.revoke(projectId, jobId),
    onSuccess: () => qc.invalidateQueries({ queryKey: queryKeys.projectPlacements(projectId) }),
  });
}

export function usePipelineOidc() {
  return useQuery({ queryKey: queryKeys.pipelineOidc(), queryFn: () => api.pipelines.oidc(), staleTime: 5 * 60_000 });
}
