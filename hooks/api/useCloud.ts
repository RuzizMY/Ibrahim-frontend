// Cloud workspace hooks (docs/CLOUD.md): the cross-account overview and the
// Vantage reference catalogue. The catalogue answers 503 `catalog_loading`
// while the server downloads it, so those queries poll until it is ready.
"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api } from "@/lib/api";
import { isApiError } from "@/lib/api/errors";
import type {
  CatalogAlternativesQuery,
  CatalogInstancesQuery,
  CatalogKind,
  CloudFilter,
  CloudReviewInput,
  CloudReviewStateName,
  CloudSavedViewInput,
} from "@/lib/api/endpoints/cloud";
import { queryKeys } from "./queryKeys";

/** Only the overview's own fields — `problemsOnly` is a canvas setting and must not refetch. */
const overviewKeyOf = (f?: CloudFilter) => ({
  accountIds: f?.accountIds,
  regions: f?.regions,
  types: f?.types,
  tags: f?.tags,
});

export function useCloudOverview(filter?: CloudFilter) {
  const key = overviewKeyOf(filter);
  return useQuery({
    queryKey: queryKeys.cloudOverview(key),
    queryFn: () => api.cloud.overview(key),
    staleTime: 60_000,
    refetchOnWindowFocus: false,
    placeholderData: (prev) => prev,
  });
}

/** Re-reads every account past the server's inventory cache. */
export function useRefreshCloudOverview(filter?: CloudFilter) {
  const qc = useQueryClient();
  const key = overviewKeyOf(filter);
  return useMutation({
    mutationFn: () => api.cloud.overview(key, true),
    onSuccess: (data) => qc.setQueryData(queryKeys.cloudOverview(key), data),
  });
}

/** Searches every account's cached inventory; nothing is asked of a provider per keystroke. */
export function useCloudSearch(q: string, filter?: CloudFilter) {
  const key = overviewKeyOf(filter);
  return useQuery({
    queryKey: queryKeys.cloudOverview({ search: q, ...key }),
    queryFn: () => api.cloud.search(q, key),
    enabled: q.trim().length >= 2,
    staleTime: 60_000,
    placeholderData: (prev) => prev,
  });
}

// --- saved views ---------------------------------------------------------------

export function useCloudViews() {
  return useQuery({ queryKey: queryKeys.cloudViews(), queryFn: () => api.cloud.views.list() });
}

export function useSaveCloudView() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, body }: { id?: string; body: CloudSavedViewInput & { name: string } }) =>
      id ? api.cloud.views.update(id, body) : api.cloud.views.create(body),
    onSuccess: () => qc.invalidateQueries({ queryKey: queryKeys.cloudViews() }),
  });
}

export function useDeleteCloudView() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => api.cloud.views.remove(id),
    onSuccess: () => qc.invalidateQueries({ queryKey: queryKeys.cloudViews() }),
  });
}

// --- review state ------------------------------------------------------------------

export function useCloudReviews(query?: { state?: CloudReviewStateName; assignee?: string }) {
  return useQuery({
    queryKey: queryKeys.cloudOverview({ reviews: true, ...query }),
    queryFn: () => api.cloud.recommendations.list(query),
  });
}

/** A decision changes which findings count, so the overview is refetched after it. */
export function useSetCloudReview() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ fingerprint, body }: { fingerprint: string; body: CloudReviewInput }) =>
      api.cloud.recommendations.set(fingerprint, body),
    // prefix match: `cloudOverview()` would carry a literal undefined and match nothing
    onSuccess: () => qc.invalidateQueries({ queryKey: ["cloud-overview"] }),
  });
}

const isLoadingCatalog = (err: unknown) => isApiError(err) && err.code === "catalog_loading";

/** Keep retrying while the server is still downloading the feed; anything else is a real error. */
const catalogRetry = (count: number, err: unknown) => isLoadingCatalog(err) && count < 40;
const catalogRetryDelay = () => 5_000;

export function useCatalogStatus(enabled = true) {
  return useQuery({
    queryKey: queryKeys.cloudCatalog({ status: true }),
    queryFn: () => api.cloud.catalog.status(),
    enabled,
    refetchInterval: (q) =>
      q.state.data?.kinds.some((k) => k.state === "loading") ? 5_000 : false,
  });
}

export function useRefreshCatalog() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (kind?: CatalogKind) => api.cloud.catalog.refresh(kind),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["cloud-catalog"] }),
  });
}

export function useCatalogFacets(kind: CatalogKind) {
  return useQuery({
    queryKey: queryKeys.cloudCatalog({ kind, facets: true }),
    queryFn: () => api.cloud.catalog.facets(kind),
    retry: catalogRetry,
    retryDelay: catalogRetryDelay,
    staleTime: 10 * 60_000,
  });
}

export function useCatalogInstances(kind: CatalogKind, query: CatalogInstancesQuery, enabled = true) {
  return useQuery({
    queryKey: queryKeys.cloudCatalog({ kind, instances: true, ...query }),
    queryFn: () => api.cloud.catalog.instances(kind, query),
    enabled,
    retry: catalogRetry,
    retryDelay: catalogRetryDelay,
    staleTime: 10 * 60_000,
    placeholderData: (prev) => prev,
  });
}

export function useCatalogCompare(kind: CatalogKind, query: { region: string; variant?: string; types: string }) {
  return useQuery({
    queryKey: queryKeys.cloudCatalog({ kind, compare: true, ...query }),
    queryFn: () => api.cloud.catalog.compare(kind, query),
    enabled: query.types.length > 0,
    retry: catalogRetry,
    retryDelay: catalogRetryDelay,
    staleTime: 10 * 60_000,
  });
}

export function useCatalogAlternatives(kind: CatalogKind, query: CatalogAlternativesQuery | null) {
  return useQuery({
    queryKey: queryKeys.cloudCatalog({ kind, alternatives: true, ...query }),
    queryFn: () => api.cloud.catalog.alternatives(kind, query!),
    enabled: !!query,
    retry: catalogRetry,
    retryDelay: catalogRetryDelay,
    staleTime: 10 * 60_000,
  });
}
