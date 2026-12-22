// Cloudflare connector hooks (CLOUDFLARE.md C0–C2).
//
// Credential CRUD is not here — a Cloudflare connection is a cloud account, so
// create/update/delete/test/reveal all go through `useCloudAccounts`. These hooks
// cover the Cloudflare-specific reads: capabilities and zones.
"use client";

import { useMutation, useQueries, useQuery, useQueryClient } from "@tanstack/react-query";
import { api } from "@/lib/api";
import type {
  AnalyticsQuery,
  CfAnalyticsRange,
  CfZone,
  CfZonePage,
  CfRulePhaseId,
  CreateAccessRuleInput,
  CreateDnsInput,
  ListAccessRulesQuery,
  ListDnsQuery,
  ListZonesQuery,
  PatchRuleInput,
  PatchSettingsInput,
  PurgeInput,
  ReplacePhaseInput,
  ThreatsQuery,
  UpdateDnsInput,
} from "@/lib/api/endpoints/cloudflare";
import { queryKeys } from "./queryKeys";

/**
 * Connected Cloudflare accounts. Cheap enough to run in the sidebar on every
 * page — it is the gate for the /cloudflare nav entry — so it is cached for a
 * minute and does not refetch on focus.
 */
export function useCloudflareAccounts() {
  return useQuery({
    queryKey: queryKeys.cloudflareAccounts(),
    queryFn: () => api.cloudflare.accounts(),
    staleTime: 60_000,
    refetchOnWindowFocus: false,
  });
}

/**
 * What the stored token can actually do. Each capability costs one Cloudflare
 * read, so this is deliberately not chatty: cached for the probe TTL, refetched
 * only when the caller asks.
 */
export function useCloudflareCapabilities(
  accountId: string,
  args?: { zoneId?: string; refresh?: boolean },
  enabled = true,
) {
  return useQuery({
    queryKey: queryKeys.cloudflareCaps(accountId, args),
    queryFn: () => api.cloudflare.verify(accountId, args),
    enabled: !!accountId && enabled,
    staleTime: 5 * 60_000,
    refetchOnWindowFocus: false,
    retry: false,
  });
}

export function useCloudflareZones(accountId: string, args?: ListZonesQuery, enabled = true) {
  return useQuery({
    queryKey: queryKeys.cloudflareZones(accountId, args),
    queryFn: () => api.cloudflare.zones(accountId, args),
    enabled: !!accountId && enabled,
    retry: false,
  });
}

export function useCloudflareZone(accountId: string, zoneId: string, enabled = true) {
  return useQuery({
    queryKey: queryKeys.cloudflareZone(accountId, zoneId),
    queryFn: () => api.cloudflare.zone(accountId, zoneId),
    enabled: !!accountId && !!zoneId && enabled,
    retry: false,
  });
}

/** What `useCloudflareZoneForHost` resolved, or why it resolved nothing. */
export interface HostZoneMatch {
  /** the hostname asked about, normalized (lowercase, no port, no trailing dot) */
  host: string | null;
  accountId: string | null;
  zone: CfZone | null;
  /** true while accounts or their zone lists are still loading */
  isLoading: boolean;
  /** a Cloudflare credential exists at all — a "connect Cloudflare" hint is only
   *  honest when this is false */
  hasAccounts: boolean;
}

/** `api.example.com` matches the zone `example.com`, not `notexample.com`. */
function zoneCoversHost(zoneName: string, host: string): boolean {
  const name = zoneName.toLowerCase();
  return host === name || host.endsWith(`.${name}`);
}

export function hostFromUrl(url: string | undefined | null): string | null {
  if (!url) return null;
  try {
    const h = new URL(url).hostname.toLowerCase().replace(/\.$/, "");
    return h || null;
  } catch {
    return null;
  }
}

/**
 * Which connected Cloudflare zone, if any, serves this hostname.
 *
 * Any surface holding a URL — a monitored service's probe target, a deploy
 * target — can ask this instead of storing a second binding. The workspace's
 * zone lists are the whole cost, and they are the same cached read `/cloudflare`
 * already makes; nothing zone-scoped or metered runs until a caller renders a
 * panel with the answer.
 *
 * The **longest** matching zone wins: with both `example.com` and
 * `staging.example.com` connected, `api.staging.example.com` belongs to the
 * latter.
 */
export function useCloudflareZoneForHost(host: string | null | undefined): HostZoneMatch {
  const normalized = host ? host.toLowerCase().replace(/\.$/, "").replace(/:\d+$/, "") : null;
  const accountsQuery = useCloudflareAccounts();
  const accounts = accountsQuery.data?.items ?? [];

  // One list per connected account. `useQueries` because the account count is
  // data, not a constant — a hook per account would break the rules of hooks.
  const zoneQueries = useQueries({
    queries: accounts.map((account) => ({
      queryKey: queryKeys.cloudflareZones(account.id, { perPage: 200 }),
      queryFn: () => api.cloudflare.zones(account.id, { perPage: 200 }),
      enabled: !!normalized,
      staleTime: 5 * 60_000,
      refetchOnWindowFocus: false,
      retry: false,
    })),
  });

  let accountId: string | null = null;
  let zone: CfZone | null = null;
  if (normalized) {
    for (let i = 0; i < zoneQueries.length; i += 1) {
      const page = zoneQueries[i].data as CfZonePage | undefined;
      for (const candidate of page?.items ?? []) {
        if (!zoneCoversHost(candidate.name, normalized)) continue;
        if (zone !== null && zone.name.length >= candidate.name.length) continue;
        zone = candidate;
        accountId = accounts[i].id;
      }
    }
  }

  return {
    host: normalized,
    accountId,
    zone,
    isLoading:
      accountsQuery.isLoading || (!!normalized && zoneQueries.some((q) => q.isLoading)),
    hasAccounts: accounts.length > 0,
  };
}

/**
 * Re-measure capabilities against Cloudflare, bypassing both our read cache and
 * the query cache. This is the "Re-check" button in Settings — the only way a
 * user can see the effect of widening a token's permissions without waiting out
 * the TTL.
 */
export function useRecheckCloudflare() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ accountId, zoneId }: { accountId: string; zoneId?: string }) =>
      api.cloudflare.verify(accountId, { zoneId, refresh: true }),
    onSuccess: () => {
      // Prefix invalidation: the per-args capability keys carry an args object at
      // the tail, so a key built without args would not prefix-match them.
      qc.invalidateQueries({ queryKey: ["cloudflare"] });
      // verify() refreshes the cloud account's health fields as a side effect
      qc.invalidateQueries({ queryKey: ["cloud-accounts"] });
    },
  });
}

// ── C1: DNS ───────────────────────────────────────────────────────────────

export function useCloudflareDns(
  accountId: string,
  zoneId: string,
  args?: ListDnsQuery,
  enabled = true,
) {
  return useQuery({
    queryKey: queryKeys.cloudflareZone(accountId, zoneId, "dns", args),
    queryFn: () => api.cloudflare.dns.list(accountId, zoneId, args),
    enabled: !!accountId && !!zoneId && enabled,
    retry: false,
  });
}

/**
 * Cloudflare is the source of truth and we hold no mirror, so every mutation
 * invalidates the whole Cloudflare tree rather than patching a cached row — a
 * record edit can change fields the server derived (ttl on a proxied record).
 */
function useCloudflareMutation<TArgs, TResult>(fn: (args: TArgs) => Promise<TResult>) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: fn,
    onSuccess: () => qc.invalidateQueries({ queryKey: ["cloudflare"] }),
  });
}

export function useCreateDnsRecord(accountId: string, zoneId: string) {
  return useCloudflareMutation((body: CreateDnsInput) =>
    api.cloudflare.dns.create(accountId, zoneId, body),
  );
}

export function useUpdateDnsRecord(accountId: string, zoneId: string) {
  return useCloudflareMutation(({ recordId, body }: { recordId: string; body: UpdateDnsInput }) =>
    api.cloudflare.dns.update(accountId, zoneId, recordId, body),
  );
}

export function useDeleteDnsRecord(accountId: string, zoneId: string) {
  return useCloudflareMutation((recordId: string) =>
    api.cloudflare.dns.remove(accountId, zoneId, recordId),
  );
}

// ── C1: SSL ───────────────────────────────────────────────────────────────

export function useCloudflareSsl(accountId: string, zoneId: string, enabled = true) {
  return useQuery({
    queryKey: queryKeys.cloudflareZone(accountId, zoneId, "ssl"),
    queryFn: () => api.cloudflare.ssl(accountId, zoneId),
    enabled: !!accountId && !!zoneId && enabled,
    retry: false,
  });
}

// ── C2: zone settings + cache ─────────────────────────────────────────────

export function useCloudflareSettings(accountId: string, zoneId: string, enabled = true) {
  return useQuery({
    queryKey: queryKeys.cloudflareZone(accountId, zoneId, "settings"),
    queryFn: () => api.cloudflare.settings.get(accountId, zoneId),
    enabled: !!accountId && !!zoneId && enabled,
    retry: false,
  });
}

export function useUpdateCloudflareSettings(accountId: string, zoneId: string) {
  return useCloudflareMutation((body: PatchSettingsInput) =>
    api.cloudflare.settings.update(accountId, zoneId, body),
  );
}

/**
 * Purge does not change any state this app caches — but it does change what the
 * zone serves, and the settings screen shows development mode beside it, so the
 * shared invalidation keeps the two honest.
 */
export function usePurgeCloudflareCache(accountId: string, zoneId: string) {
  return useCloudflareMutation((body: PurgeInput) => api.cloudflare.purge(accountId, zoneId, body));
}

// ── C3: analytics + threats ───────────────────────────────────────────────

/**
 * Each call is one Cloudflare GraphQL query, which is metered far more tightly
 * than the REST API — so analytics never polls on focus, and a dimension switch
 * is a new key rather than a refetch of the same one.
 */
export function useCloudflareAnalytics(
  accountId: string,
  zoneId: string,
  args?: AnalyticsQuery,
  enabled = true,
) {
  return useQuery({
    queryKey: queryKeys.cloudflareZone(accountId, zoneId, "analytics", args),
    queryFn: () => api.cloudflare.analytics(accountId, zoneId, args),
    enabled: !!accountId && !!zoneId && enabled,
    staleTime: 60_000,
    refetchOnWindowFocus: false,
    retry: false,
  });
}

export function useCloudflareThreats(
  accountId: string,
  zoneId: string,
  args?: ThreatsQuery,
  enabled = true,
) {
  return useQuery({
    queryKey: queryKeys.cloudflareZone(accountId, zoneId, "threats", args),
    queryFn: () => api.cloudflare.threats(accountId, zoneId, args),
    enabled: !!accountId && !!zoneId && enabled,
    staleTime: 60_000,
    refetchOnWindowFocus: false,
    retry: false,
  });
}

// ── C4: firewall + access rules ───────────────────────────────────────────

/**
 * All three rule phases. Not cached long: this is the read an edit is made
 * against, and a stale `version` means the save comes back 409.
 */
export function useCloudflareRules(accountId: string, zoneId: string, enabled = true) {
  return useQuery({
    queryKey: queryKeys.cloudflareZone(accountId, zoneId, "rules"),
    queryFn: () => api.cloudflare.rules.list(accountId, zoneId),
    enabled: !!accountId && !!zoneId && enabled,
    retry: false,
  });
}

/** Replaces a whole phase. The caller must pass the `version` it read. */
export function useReplaceRulePhase(accountId: string, zoneId: string) {
  return useCloudflareMutation(
    ({ phase, body }: { phase: CfRulePhaseId; body: ReplacePhaseInput }) =>
      api.cloudflare.rules.replace(accountId, zoneId, phase, body),
  );
}

/** One rule in place — no version needed; Cloudflare does not touch its neighbours. */
export function usePatchRule(accountId: string, zoneId: string) {
  return useCloudflareMutation(
    ({ phase, ruleId, body }: { phase: CfRulePhaseId; ruleId: string; body: PatchRuleInput }) =>
      api.cloudflare.rules.patch(accountId, zoneId, phase, ruleId, body),
  );
}

export function useCloudflareAccessRules(
  accountId: string,
  zoneId: string,
  args?: ListAccessRulesQuery,
  enabled = true,
) {
  return useQuery({
    queryKey: queryKeys.cloudflareZone(accountId, zoneId, "access-rules", args),
    queryFn: () => api.cloudflare.accessRules.list(accountId, zoneId, args),
    enabled: !!accountId && !!zoneId && enabled,
    retry: false,
  });
}

export function useCreateAccessRule(accountId: string, zoneId: string) {
  return useCloudflareMutation((body: CreateAccessRuleInput) =>
    api.cloudflare.accessRules.create(accountId, zoneId, body),
  );
}

export function useDeleteAccessRule(accountId: string, zoneId: string) {
  return useCloudflareMutation((ruleId: string) =>
    api.cloudflare.accessRules.remove(accountId, zoneId, ruleId),
  );
}

/** Account-scoped, not zone-scoped — a Worker can serve several zones or none. */
export function useCloudflareWorkers(
  accountId: string,
  args?: { range?: CfAnalyticsRange; limit?: number },
  enabled = true,
) {
  return useQuery({
    queryKey: queryKeys.cloudflareWorkers(accountId, args),
    queryFn: () => api.cloudflare.workers(accountId, args),
    enabled: !!accountId && enabled,
    staleTime: 60_000,
    refetchOnWindowFocus: false,
    retry: false,
  });
}
