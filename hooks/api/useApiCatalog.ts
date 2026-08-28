// API catalog hooks (PLAN_4): specification store + observability overlay.
"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api } from "@/lib/api";
import type {
  CreateCatalogApiInput,
  ImportSpecInput,
  OverlayQuery,
  UpdateCatalogApiInput,
} from "@/lib/api/endpoints/api-catalog";
import type { ListQuery } from "@/lib/api/types";
import { queryKeys } from "./queryKeys";

/** Overlay data goes stale fast — it is live operational state, not documentation. */
const OVERLAY_STALE_MS = 30_000;

// ---- APIs ------------------------------------------------------------------

export function useCatalogApis(args?: ListQuery) {
  return useQuery({
    queryKey: queryKeys.catalogApis(args),
    queryFn: () => api.apiCatalog.apis.list(args),
  });
}

/** `ref` is a slug or an id. */
export function useCatalogApi(ref: string) {
  return useQuery({
    queryKey: queryKeys.catalogApi(ref),
    queryFn: () => api.apiCatalog.apis.get(ref),
    enabled: !!ref,
  });
}

/** Every catalog read hangs off an API, so a write invalidates the whole domain. */
function useInvalidateCatalog() {
  const qc = useQueryClient();
  return () => {
    for (const domain of [
      "catalog-apis",
      "catalog-api",
      "catalog-versions",
      "catalog-version",
      "catalog-version-raw",
      "catalog-endpoints",
      "catalog-endpoint",
      "catalog-schemas",
      "catalog-schema",
      "catalog-events",
      "catalog-api-metrics",
      "catalog-endpoint-metrics",
    ]) {
      void qc.invalidateQueries({ queryKey: [domain] });
    }
  };
}

export function useCreateCatalogApi() {
  const invalidate = useInvalidateCatalog();
  return useMutation({
    mutationFn: (body: CreateCatalogApiInput) => api.apiCatalog.apis.create(body),
    onSuccess: invalidate,
  });
}

export function useUpdateCatalogApi() {
  const invalidate = useInvalidateCatalog();
  return useMutation({
    mutationFn: ({ id, body }: { id: string; body: UpdateCatalogApiInput }) =>
      api.apiCatalog.apis.update(id, body),
    onSuccess: invalidate,
  });
}

export function useDeleteCatalogApi() {
  const invalidate = useInvalidateCatalog();
  return useMutation({
    mutationFn: (id: string) => api.apiCatalog.apis.remove(id),
    onSuccess: invalidate,
  });
}

// ---- ingest ----------------------------------------------------------------

export function useImportSpec() {
  const invalidate = useInvalidateCatalog();
  return useMutation({
    mutationFn: (body: ImportSpecInput) => api.apiCatalog.import(body),
    onSuccess: invalidate,
  });
}

export function useResyncSpec() {
  const invalidate = useInvalidateCatalog();
  return useMutation({
    mutationFn: ({ id, version }: { id: string; version?: string }) =>
      api.apiCatalog.resync(id, version),
    onSuccess: invalidate,
  });
}

// ---- versions --------------------------------------------------------------

export function useSpecVersions(ref: string, args?: ListQuery) {
  return useQuery({
    queryKey: queryKeys.catalogVersions(ref),
    queryFn: () => api.apiCatalog.versions.list(ref, args),
    enabled: !!ref,
  });
}

export function useSpecVersion(id: string) {
  return useQuery({
    queryKey: queryKeys.catalogVersion(id),
    queryFn: () => api.apiCatalog.versions.get(id),
    enabled: !!id,
  });
}

/** The untouched source document (JSON or YAML) — for the editor / diff view. */
export function useSpecVersionRaw(id: string, enabled = true) {
  return useQuery({
    queryKey: queryKeys.catalogVersionRaw(id),
    queryFn: () => api.apiCatalog.versions.raw(id),
    enabled: !!id && enabled,
    // an immutable revision's bytes never change — never refetch them
    staleTime: Infinity,
  });
}

export function usePromoteSpecVersion() {
  const invalidate = useInvalidateCatalog();
  return useMutation({
    mutationFn: (id: string) => api.apiCatalog.versions.promote(id),
    onSuccess: invalidate,
  });
}

export function useDeleteSpecVersion() {
  const invalidate = useInvalidateCatalog();
  return useMutation({
    mutationFn: (id: string) => api.apiCatalog.versions.remove(id),
    onSuccess: invalidate,
  });
}

// ---- normalized children ---------------------------------------------------

export function useCatalogEndpoints(ref: string, args?: ListQuery & { version?: string }) {
  return useQuery({
    queryKey: queryKeys.catalogEndpoints(ref, args),
    queryFn: () => api.apiCatalog.endpoints.list(ref, args),
    enabled: !!ref,
  });
}

export function useCatalogEndpoint(id: string) {
  return useQuery({
    queryKey: queryKeys.catalogEndpoint(id),
    queryFn: () => api.apiCatalog.endpoints.get(id),
    enabled: !!id,
  });
}

export function useCatalogSchemas(ref: string, args?: ListQuery & { version?: string }) {
  return useQuery({
    queryKey: queryKeys.catalogSchemas(ref, args),
    queryFn: () => api.apiCatalog.schemas.list(ref, args),
    enabled: !!ref,
  });
}

export function useCatalogSchema(id: string) {
  return useQuery({
    queryKey: queryKeys.catalogSchema(id),
    queryFn: () => api.apiCatalog.schemas.get(id),
    enabled: !!id,
  });
}

export function useCatalogEvents(ref: string, args?: ListQuery & { version?: string }) {
  return useQuery({
    queryKey: queryKeys.catalogEvents(ref, args),
    queryFn: () => api.apiCatalog.events.list(ref, args),
    enabled: !!ref,
  });
}

// ---- observability overlay (P3) --------------------------------------------

/** Live metrics for every documented operation of one revision. */
export function useCatalogApiMetrics(ref: string, args?: OverlayQuery) {
  return useQuery({
    queryKey: queryKeys.catalogApiMetrics(ref, args),
    queryFn: () => api.apiCatalog.metrics(ref, args),
    enabled: !!ref,
    staleTime: OVERLAY_STALE_MS,
  });
}

/** Latency/error/volume detail plus a trend series for one operation. */
export function useCatalogEndpointMetrics(id: string, args?: OverlayQuery) {
  return useQuery({
    queryKey: queryKeys.catalogEndpointMetrics(id, args),
    queryFn: () => api.apiCatalog.endpoints.metrics(id, args),
    enabled: !!id,
    staleTime: OVERLAY_STALE_MS,
  });
}
