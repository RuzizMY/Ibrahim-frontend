"use client";

import { keepPreviousData, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api } from "@/lib/api";
import type {
  CreatePageFromTemplateInput,
  CreatePageTemplateVersionInput,
  PageTemplateListQuery,
  SavePageAsTemplateInput,
  UpdatePageTemplateInput,
} from "@/lib/api";
import { queryKeys } from "./queryKeys";

// Template mutations invalidate the coarse ["page-templates"] prefix (list,
// previews, versions); instantiating also invalidates ["pages"], because it
// writes a whole new subtree into the sidebar.
const TEMPLATES_PREFIX = ["page-templates"] as const;
const PAGES_PREFIX = ["pages"] as const;

export function usePageTemplates(args?: PageTemplateListQuery) {
  return useQuery({
    queryKey: queryKeys.pageTemplates(args),
    queryFn: () => api.pageTemplates.list(args),
    // the gallery re-queries on every keystroke and chip click; keep the grid
    // populated instead of flashing empty between requests
    placeholderData: keepPreviousData,
  });
}

export function usePageTemplate(id: string | undefined, version?: number) {
  return useQuery({
    queryKey: queryKeys.pageTemplate(id ?? "", version),
    queryFn: () => api.pageTemplates.get(id!, version ? { version } : undefined),
    enabled: Boolean(id),
  });
}

export function usePageTemplateVersions(id: string | undefined, enabled = true) {
  return useQuery({
    queryKey: queryKeys.pageTemplateVersions(id ?? ""),
    queryFn: () => api.pageTemplates.versions.list(id!),
    enabled: Boolean(id) && enabled,
  });
}

/**
 * Build a page tree from a template. The caller mints `idempotencyKey` once per
 * click (not per mutation attempt) so a retried request replays the original
 * 201 instead of creating a second tree.
 */
export function useCreateFromTemplate() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({
      templateId,
      body,
      idempotencyKey,
    }: {
      templateId: string;
      body: CreatePageFromTemplateInput;
      idempotencyKey: string;
    }) => api.pageTemplates.instantiate(templateId, body, idempotencyKey),
    onSuccess: () => qc.invalidateQueries({ queryKey: PAGES_PREFIX }),
  });
}

export function useSavePageAsTemplate() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (body: SavePageAsTemplateInput) => api.pageTemplates.create(body),
    onSuccess: () => qc.invalidateQueries({ queryKey: TEMPLATES_PREFIX }),
  });
}

export function useUpdatePageTemplate() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, body }: { id: string; body: UpdatePageTemplateInput }) =>
      api.pageTemplates.update(id, body),
    onSuccess: () => qc.invalidateQueries({ queryKey: TEMPLATES_PREFIX }),
  });
}

export function useDeletePageTemplate() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => api.pageTemplates.remove(id),
    onSuccess: () => qc.invalidateQueries({ queryKey: TEMPLATES_PREFIX }),
  });
}

/** Re-capture a page as the next version of a workspace template. */
export function useCreatePageTemplateVersion() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, body }: { id: string; body: CreatePageTemplateVersionInput }) =>
      api.pageTemplates.versions.create(id, body),
    onSuccess: () => qc.invalidateQueries({ queryKey: TEMPLATES_PREFIX }),
  });
}
