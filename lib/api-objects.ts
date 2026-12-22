"use client";

// The requests inside an API collection and the two ways to open them — the API
// twin of lib/data-objects.ts. One module so the sidebar, the collection home
// page, the topbar switcher and ⌘K read the same list and land in the same place.
//
// Opening a COLLECTION lands on the request last opened there (remembered per
// browser), else on the collection home page (/api/collections/<id>) listing
// its requests. It never guesses "the first request": opening one is not free —
// a SQL request lands on the mock-server editor, an HTTP one opens a tab.

import { create } from "zustand";
import { persist } from "zustand/middleware";
import type { ApiCollection, ApiRequest } from "@/lib/api-collections";
import { useApiRequestTabs } from "@/lib/api-request-tabs";
import { useLayoutStore } from "@/lib/store";

export interface ApiObject {
  /** the request id */
  id: string;
  name: string;
  /** the folder it sits in; null = the collection root */
  group: string | null;
  request: ApiRequest;
}

/** A collection's requests, flattened: root requests first, then each folder's. */
export function collectionRequests(col: ApiCollection): ApiObject[] {
  const root: ApiObject[] = [];
  const nested: ApiObject[] = [];
  for (const item of col.items) {
    if (item.type === "folder") {
      for (const r of item.requests) nested.push({ id: r.id, name: r.name, group: item.name, request: r });
    } else {
      root.push({ id: item.id, name: item.name, group: null, request: item });
    }
  }
  return [...root, ...nested];
}

/** The collection holding a request, if any. */
export function collectionOf(requestId: string | null | undefined, collections: ApiCollection[]): ApiCollection | null {
  if (!requestId) return null;
  return collections.find((c) => collectionRequests(c).some((o) => o.id === requestId)) ?? null;
}

/** A page that shows one collection or one of its requests. */
export function isApiCollectionPath(pathname: string): boolean {
  return pathname.startsWith("/api/collections/") || pathname === "/api/request";
}

// ── last opened, per collection ─────────────────────────────────────────────

interface LastRequestStore {
  last: Record<string, string>;
  remember: (collectionId: string, requestId: string) => void;
}

export const useLastRequest = create<LastRequestStore>()(
  persist(
    (set) => ({
      last: {},
      remember: (collectionId, requestId) => set((s) => ({ last: { ...s.last, [collectionId]: requestId } })),
    }),
    { name: "ibrahim-api-last-request", version: 1 },
  ),
);

// ── opening ─────────────────────────────────────────────────────────────────

type Push = (href: string) => void;

/**
 * Where opening one request lands, and the state to set first. Split so ⌘K
 * (which runs `onSelect` and then pushes a fixed href) and a click share one
 * rule. An HTTP request opens in its own tab — or focuses the tab it already
 * has, keeping that tab's unsaved draft; a SQL request opens on the mock-server
 * editor, which imports the selection.
 */
export function requestTarget(collectionId: string, req: ApiRequest) {
  const sql = req.source === "sql";
  return {
    href: sql ? "/api/mock" : "/api/request",
    prepare: () => {
      if (!sql) useApiRequestTabs.getState().openTab(req);
      useLayoutStore.getState().setApiRequest(req);
      useLastRequest.getState().remember(collectionId, req.id);
    },
  };
}

/** Where opening a collection lands: its last request if it still exists, else its home page. */
export function collectionTarget(col: ApiCollection, last = useLastRequest.getState().last[col.id]) {
  const req = last ? collectionRequests(col).find((o) => o.id === last)?.request : undefined;
  if (req) return requestTarget(col.id, req);
  return { href: `/api/collections/${col.id}`, prepare: () => {} };
}

export function openApiRequest(push: Push, collectionId: string, req: ApiRequest) {
  const t = requestTarget(collectionId, req);
  t.prepare();
  push(t.href);
}

export function openCollection(push: Push, col: ApiCollection) {
  const t = collectionTarget(col);
  t.prepare();
  push(t.href);
}
