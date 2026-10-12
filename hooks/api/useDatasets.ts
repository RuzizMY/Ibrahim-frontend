// Dataset hooks.
"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api } from "@/lib/api";
import type { CreateDatasetInput, DatasetSource, UpdateDatasetInput } from "@/lib/api/endpoints/datasets";
import type { ListQuery } from "@/lib/api/types";
import { queryKeys } from "./queryKeys";

export function useDatasets(args?: ListQuery) {
  return useQuery({
    queryKey: queryKeys.datasets(args),
    queryFn: () => api.datasets.list(args),
  });
}

export function useDataset(id: string) {
  return useQuery({
    queryKey: queryKeys.datasets({ id }),
    queryFn: () => api.datasets.get(id),
    enabled: !!id,
  });
}

export function useCreateDataset() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (body: CreateDatasetInput) => api.datasets.create(body),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["datasets"] }),
  });
}

export function useUpdateDataset() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, body }: { id: string; body: UpdateDatasetInput }) =>
      api.datasets.update(id, body),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["datasets"] }),
  });
}

export function useDeleteDataset() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => api.datasets.remove(id),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["datasets"] }),
  });
}

export function useUploadDatasetFile() {
  return useMutation({
    mutationFn: (file: File) => {
      const body = new FormData();
      body.set("file", file);
      return api.datasets.upload(body);
    },
  });
}

/**
 * The Google Drive file picker. A dataset stores a file ID and nobody knows
 * one, so this is how "that sheet of last quarter's orders" becomes one. The
 * listing is the service account's own view of Drive — only what has been
 * shared with it — so an empty list means nothing was shared, not that the
 * connection is broken.
 */
export function useDriveFiles(connectorId: string, search: string, enabled = true) {
  return useQuery({
    queryKey: queryKeys.driveFiles(connectorId, search),
    queryFn: () => api.datasets.driveFiles({ connectorId, ...(search ? { search } : {}) }),
    enabled: enabled && !!connectorId,
  });
}

/** The tabs of one spreadsheet, so the editor offers them instead of asking for a name. */
export function useDriveSheets(connectorId: string, fileId: string, enabled = true) {
  return useQuery({
    queryKey: queryKeys.driveSheets(connectorId, fileId),
    queryFn: () => api.datasets.driveSheets({ connectorId, fileId }),
    enabled: enabled && !!connectorId && !!fileId,
  });
}

/** Builder preview — an unsaved (sourceId, query) pair, hard row cap, no cache. */
export function usePreviewDataset() {
  return useMutation({
    mutationFn: (body: {
      sourceId?: string;
      query?: string;
      source?: DatasetSource;
      variables?: Record<string, unknown>;
    }) =>
      api.datasets.preview(body),
  });
}

export function useRunDataset() {
  return useMutation({
    mutationFn: ({ id, variables }: { id: string; variables?: Record<string, unknown> }) =>
      api.datasets.run(id, { variables }),
  });
}

/**
 * A dataset's rows as it returns them now. The Lab reads both sides of a
 * would-be join this way: which columns line up can only be told from values.
 */
export function useDatasetRows(id: string, enabled = true) {
  return useQuery({
    queryKey: queryKeys.datasetRows(id),
    queryFn: () => api.datasets.run(id),
    enabled: enabled && !!id,
    staleTime: 60_000,
    retry: false,
  });
}

/** The same read on demand — one click needs both sides before it can decide anything. */
export function useLoadDatasetRows() {
  const qc = useQueryClient();
  return (id: string) =>
    qc.fetchQuery({
      queryKey: queryKeys.datasetRows(id),
      queryFn: () => api.datasets.run(id),
      staleTime: 60_000,
    });
}
