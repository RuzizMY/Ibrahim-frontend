import { del, get, patch, post } from "../client";
import type { PageSummary } from "./pages";

// Page templates (NOTION_STYLE.md M1 + M3). Built-ins are code fixtures on the
// server (slug ids); workspace templates are captured from a live page tree
// (uuid ids) and versioned.

export type PageTemplateSource = "builtin" | "workspace";

export interface PageTemplateVariable {
  key: string;
  label: string;
  defaultValue?: string;
  required?: boolean;
}

export interface PageTemplateSummary {
  /** slug for built-ins ("startup-os"), uuid for workspace templates */
  id: string;
  source: PageTemplateSource;
  /** built-in fixture version, or the latest version of a workspace template */
  version: number;
  name: string;
  category: string;
  description: string;
  icon: { kind: "emoji"; value: string } | null;
  tags: string[];
  /** may contain {{placeholders}} */
  rootTitle: string;
  variables: PageTemplateVariable[];
  pageCount: number;
  createdBy?: string | null;
  updatedAt?: string;
}

export interface PageTemplatePreviewNode {
  key: string;
  title: string;
  icon: unknown;
  blockCount: number;
  blockTypes: string[];
  isDatabase: boolean;
  children: PageTemplatePreviewNode[];
}

export interface PageTemplatePreview extends PageTemplateSummary {
  blockCount: number;
  tree: PageTemplatePreviewNode;
}

export interface PageTemplateVersion {
  id: string;
  version: number;
  pageCount: number;
  blockCount: number;
  note: string | null;
  createdBy: string | null;
  createdAt: string;
}

export interface PageTemplateListQuery {
  q?: string;
  category?: string;
}

export interface CreatePageFromTemplateInput {
  parentId?: string | null;
  /** overrides the root page title (after variable substitution) */
  title?: string;
  variables?: Record<string, string>;
  /** workspace templates only; defaults to the latest */
  version?: number;
}

export interface CreatePageFromTemplateResult {
  rootPage: PageSummary;
  createdPages: Array<{ id: string; parentId: string | null; title: string; icon: unknown }>;
  blockCount: number;
  databaseCount: number;
}

export interface SavePageAsTemplateInput {
  pageId: string;
  name: string;
  description?: string;
  /** slug; the server defaults to "custom" */
  category?: string;
  icon?: { kind: "emoji"; value: string } | null;
  tags?: string[];
  includeChildren?: boolean;
  includeRows?: boolean;
  note?: string;
}

export interface UpdatePageTemplateInput {
  name?: string;
  description?: string;
  category?: string;
  icon?: { kind: "emoji"; value: string } | null;
  tags?: string[];
}

export interface CreatePageTemplateVersionInput {
  pageId?: string;
  includeChildren?: boolean;
  includeRows?: boolean;
  note?: string;
}

export const pageTemplates = {
  list: (query?: PageTemplateListQuery) =>
    get<{ items: PageTemplateSummary[]; categories: string[] }>("/page-templates", { query }),

  get: (id: string, query?: { version?: number }) =>
    get<PageTemplatePreview>(`/page-templates/${id}`, { query }),

  /**
   * `idempotencyKey` is minted once per click by the caller, so a network
   * retry replays the original 201 instead of building a second tree.
   */
  instantiate: (id: string, body: CreatePageFromTemplateInput, idempotencyKey?: string) =>
    post<CreatePageFromTemplateResult>(`/page-templates/${id}/create`, { body, idempotencyKey }),

  create: (body: SavePageAsTemplateInput) => post<PageTemplateSummary>("/page-templates", { body }),
  update: (id: string, body: UpdatePageTemplateInput) =>
    patch<PageTemplateSummary>(`/page-templates/${id}`, { body }),
  /** archives; built-ins 404 */
  remove: (id: string) => del<void>(`/page-templates/${id}`),

  versions: {
    list: (id: string) => get<{ items: PageTemplateVersion[] }>(`/page-templates/${id}/versions`),
    create: (id: string, body: CreatePageTemplateVersionInput) =>
      post<PageTemplateVersion>(`/page-templates/${id}/versions`, { body }),
  },
};
