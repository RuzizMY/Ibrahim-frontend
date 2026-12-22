import { del, get, patch, post } from "../client";
import type { ListQuery, Page } from "../types";

// Notion-like pages (backend plan 18). Blocks are stored as rows; the editor
// document is materialized server-side and cached on the page row.

/** A BlockNote block as it travels over the wire. `children` is nesting; rows carry parentId. */
export interface DocBlock {
  id: string;
  type: string;
  props: Record<string, unknown>;
  content: unknown;
  children: DocBlock[];
}

/** One persisted block row — the exact shape the autosave diff snapshots. */
export interface BlockRow {
  id: string;
  parentId: string | null;
  type: string;
  props: Record<string, unknown>;
  content: unknown;
  position: string;
}

export type PageIcon =
  | { kind: "emoji"; value: string }
  | { kind: "image"; attachmentId: string; url: string };

export interface PageCover {
  attachmentId: string;
  url: string;
  offsetY: number;
}

export interface PageSummary {
  id: string;
  workspaceId: string;
  parentId: string | null;
  position: string;
  title: string;
  icon: PageIcon | null;
  cover: PageCover | null;
  properties: Record<string, unknown>;
  version: number;
  blockCount: number;
  archivedAt: string | null;
  createdBy: string | null;
  lastEditedBy: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface PageCrumb {
  id: string;
  title: string;
  icon: PageIcon | null;
}

export interface PageDetail extends PageSummary {
  doc?: DocBlock[];
  breadcrumb: PageCrumb[];
}

export interface PageNode extends PageSummary {
  children: PageNode[];
  hasChildren: boolean;
}

export interface PageSearchHit {
  id: string;
  title: string;
  icon: PageIcon | null;
  parentId: string | null;
  /** Contains <mark> delimiters and no other markup — split on them, never innerHTML. */
  snippet: string;
  score: number;
  updatedAt: string;
}

export interface PageVersionSummary {
  id: string;
  pageId: string;
  version: number;
  kind: "auto" | "manual" | "restore";
  label: string | null;
  title: string;
  icon: PageIcon | null;
  cover: PageCover | null;
  blockCount: number;
  createdBy: string | null;
  createdAt: string;
}

export interface PageVersionDetail extends PageVersionSummary {
  doc: DocBlock[];
  plainText: string;
}

export interface PageAttachment {
  id: string;
  pageId: string;
  blockId: string | null;
  filename: string;
  contentType: string;
  sizeBytes: number;
  kind: "image" | "file";
  /** Stable self-authenticating URL that 302s to a fresh signed S3 URL. */
  url: string;
  createdBy: string | null;
  createdAt: string;
}

export interface BlockUpsert {
  id: string;
  parentId: string | null;
  type: string;
  props: Record<string, unknown>;
  content: unknown;
  position: string;
}

export interface BlockMove {
  id: string;
  parentId: string | null;
  position: string;
}

export interface BlockBatchBody {
  baseVersion: number | null;
  force?: boolean;
  clientId: string;
  ops: {
    upserts: BlockUpsert[];
    moves: BlockMove[];
    deletes: string[];
  };
}

export interface BlockBatchResult {
  version: number;
  /** Server-rewritten positions — apply these to the local snapshot. */
  rebalanced: Array<{ id: string; position: string }>;
  serverTime: string;
}

export interface PageListQuery extends ListQuery {
  parentId?: string;
  scope?: "all" | "root";
  archived?: boolean;
}

export interface CreatePageInput {
  title?: string;
  icon?: PageIcon | null;
  cover?: PageCover | null;
  parentId?: string | null;
  beforeId?: string;
  afterId?: string;
}

export interface UpdatePageInput {
  title?: string;
  icon?: PageIcon | null;
  cover?: PageCover | null;
  properties?: Record<string, unknown>;
}

export interface MovePageInput {
  parentId: string | null;
  beforeId?: string;
  afterId?: string;
}

export const pages = {
  list: (query?: PageListQuery) => get<Page<PageSummary>>("/pages", { query }),

  tree: (query?: { rootId?: string; depth?: number; archived?: boolean }) =>
    get<{ items: PageNode[]; truncated: boolean }>("/pages/tree", { query }),

  search: (query: { q: string; limit?: number; parentId?: string; includeArchived?: boolean }) =>
    get<{ items: PageSearchHit[]; nextCursor: null }>("/pages/search", { query }),

  get: (id: string, query?: { includeDoc?: boolean }) => get<PageDetail>(`/pages/${id}`, { query }),

  create: (body: CreatePageInput) => post<PageDetail>("/pages", { body }),
  update: (id: string, body: UpdatePageInput) => patch<PageSummary>(`/pages/${id}`, { body }),
  move: (id: string, body: MovePageInput) => post<PageSummary>(`/pages/${id}/move`, { body }),
  duplicate: (id: string, body?: { parentId?: string | null; includeChildren?: boolean }) =>
    post<PageSummary>(`/pages/${id}/duplicate`, { body: body ?? {} }),
  remove: (id: string, opts?: { permanent?: boolean }) =>
    del<void>(`/pages/${id}`, { query: opts?.permanent ? { permanent: 1 } : undefined }),
  restore: (id: string) => post<PageSummary>(`/pages/${id}/restore`, { body: {} }),

  blocks: {
    list: (pageId: string) => get<{ version: number; items: BlockRow[] }>(`/pages/${pageId}/blocks`),
    /**
     * `idempotencyKey` must be client-unique and monotonic
     * (`<clientId>:<pageId>:<seq>`) — keying on `<pageId>:<baseVersion>` would
     * collide whenever a retry carries a different payload at the same version.
     */
    batch: (pageId: string, body: BlockBatchBody, idempotencyKey?: string) =>
      patch<BlockBatchResult>(`/pages/${pageId}/blocks`, { body, idempotencyKey }),
  },

  versions: {
    list: (pageId: string, query?: ListQuery) =>
      get<Page<PageVersionSummary>>(`/pages/${pageId}/versions`, { query }),
    get: (pageId: string, versionId: string) =>
      get<PageVersionDetail>(`/pages/${pageId}/versions/${versionId}`),
    create: (pageId: string, body?: { label?: string }) =>
      post<PageVersionSummary>(`/pages/${pageId}/versions`, { body: body ?? {} }),
    restore: (pageId: string, versionId: string) =>
      post<PageDetail>(`/pages/${pageId}/versions/${versionId}/restore`, { body: {} }),
  },

  attachments: {
    list: (pageId: string, query?: ListQuery) =>
      get<Page<PageAttachment>>(`/pages/${pageId}/attachments`, { query }),
    upload: (pageId: string, file: FormData) =>
      post<PageAttachment>(`/pages/${pageId}/attachments`, { body: file }),
    remove: (attachmentId: string) => del<void>(`/attachments/${attachmentId}`),
  },

  presence: {
    heartbeat: (pageId: string, body?: { name?: string }) =>
      post<{ ok: boolean }>(`/pages/${pageId}/presence`, { body: body ?? {} }),
    list: (pageId: string) =>
      get<{ items: Array<{ userId: string; name: string; at: number }> }>(`/pages/${pageId}/presence`),
  },
};
