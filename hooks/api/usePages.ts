"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api } from "@/lib/api";
import type {
  CreatePageInput,
  ListQuery,
  MovePageInput,
  PageListQuery,
  UpdatePageInput,
} from "@/lib/api";
import { queryKeys } from "./queryKeys";

// Every mutation invalidates the coarse ["pages"] prefix, matching the
// convention in the other hook modules: one prefix covers list, tree, detail,
// versions and search variants without enumerating them.
const PAGES_PREFIX = ["pages"] as const;

export function usePages(args?: PageListQuery) {
  return useQuery({
    queryKey: queryKeys.pages(args),
    queryFn: () => api.pages.list(args),
  });
}

export function usePageTree(args?: { rootId?: string; depth?: number; archived?: boolean }) {
  return useQuery({
    queryKey: queryKeys.pageTree(args),
    queryFn: () => api.pages.tree(args),
  });
}

export function usePage(id: string | undefined, opts?: { includeDoc?: boolean }) {
  return useQuery({
    queryKey: queryKeys.page(id ?? ""),
    queryFn: () => api.pages.get(id!, opts),
    enabled: Boolean(id),
    // The editor owns the document after first load; refetching under the user
    // would fight in-flight autosaves.
    refetchOnWindowFocus: false,
  });
}

export function usePageBlocks(id: string | undefined) {
  return useQuery({
    queryKey: queryKeys.pageBlocks(id ?? ""),
    queryFn: () => api.pages.blocks.list(id!),
    enabled: Boolean(id),
    refetchOnWindowFocus: false,
  });
}

export function usePageSearch(q: string, args?: { limit?: number; parentId?: string }) {
  const term = q.trim();
  return useQuery({
    queryKey: queryKeys.pageSearch(term, args),
    queryFn: () => api.pages.search({ q: term, ...args }),
    enabled: term.length > 0,
    // a quick switcher re-queries on every keystroke; keep the previous hits
    // visible instead of flashing empty between requests
    placeholderData: (prev) => prev,
  });
}

export function usePageVersions(id: string | undefined, args?: ListQuery) {
  return useQuery({
    queryKey: queryKeys.pageVersions(id ?? "", args),
    queryFn: () => api.pages.versions.list(id!, args),
    enabled: Boolean(id),
  });
}

export function usePageVersion(id: string | undefined, versionId: string | undefined) {
  return useQuery({
    queryKey: queryKeys.pageVersion(id ?? "", versionId ?? ""),
    queryFn: () => api.pages.versions.get(id!, versionId!),
    enabled: Boolean(id && versionId),
  });
}

export function usePageAttachments(id: string | undefined, args?: ListQuery) {
  return useQuery({
    queryKey: queryKeys.pageAttachments(id ?? "", args),
    queryFn: () => api.pages.attachments.list(id!, args),
    enabled: Boolean(id),
  });
}

export function usePagePresence(id: string | undefined) {
  return useQuery({
    queryKey: queryKeys.pagePresence(id ?? ""),
    queryFn: () => api.pages.presence.list(id!),
    enabled: Boolean(id),
    refetchInterval: 20_000,
  });
}

export function useCreatePage() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (body: CreatePageInput) => api.pages.create(body),
    onSuccess: () => qc.invalidateQueries({ queryKey: PAGES_PREFIX }),
  });
}

export function useUpdatePage() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, body }: { id: string; body: UpdatePageInput }) => api.pages.update(id, body),
    onSuccess: () => qc.invalidateQueries({ queryKey: PAGES_PREFIX }),
  });
}

export function useMovePage() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, body }: { id: string; body: MovePageInput }) => api.pages.move(id, body),
    onSuccess: () => qc.invalidateQueries({ queryKey: PAGES_PREFIX }),
  });
}

export function useDuplicatePage() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, includeChildren }: { id: string; includeChildren?: boolean }) =>
      api.pages.duplicate(id, { includeChildren }),
    onSuccess: () => qc.invalidateQueries({ queryKey: PAGES_PREFIX }),
  });
}

export function useDeletePage() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, permanent }: { id: string; permanent?: boolean }) =>
      api.pages.remove(id, { permanent }),
    onSuccess: () => qc.invalidateQueries({ queryKey: PAGES_PREFIX }),
  });
}

export function useRestorePage() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => api.pages.restore(id),
    onSuccess: () => qc.invalidateQueries({ queryKey: PAGES_PREFIX }),
  });
}

export function useCreatePageVersion() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, label }: { id: string; label?: string }) =>
      api.pages.versions.create(id, { label }),
    onSuccess: () => qc.invalidateQueries({ queryKey: PAGES_PREFIX }),
  });
}

export function useRestorePageVersion() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, versionId }: { id: string; versionId: string }) =>
      api.pages.versions.restore(id, versionId),
    onSuccess: () => qc.invalidateQueries({ queryKey: PAGES_PREFIX }),
  });
}

export function useUploadPageAttachment() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ pageId, file }: { pageId: string; file: File }) => {
      const fd = new FormData();
      fd.append("file", file);
      return api.pages.attachments.upload(pageId, fd);
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: PAGES_PREFIX }),
  });
}

export function useDeletePageAttachment() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (attachmentId: string) => api.pages.attachments.remove(attachmentId),
    onSuccess: () => qc.invalidateQueries({ queryKey: PAGES_PREFIX }),
  });
}
