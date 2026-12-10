"use client";

// The routes inside a mock server and the two ways to open them — the mock
// twin of lib/api-objects.ts and lib/data-objects.ts. One module so the sidebar,
// the server home page, the topbar switcher and ⌘K read the same list and land
// in the same place.
//
// Opening a SERVER lands on the route last opened there (remembered per
// browser), else on the server home page (/api/mock/servers/<id>) listing its
// routes. The editor (/api/mock) reads its selection from the mock store, so
// opening a route is one store write and a push.

import { create } from "zustand";
import { persist } from "zustand/middleware";
import { useMockStore, type MockRoute, type MockServer } from "@/lib/api-mock";

export const MOCK_EDITOR = "/api/mock";

export function serverHome(id: string): string {
  return `/api/mock/servers/${encodeURIComponent(id)}`;
}

/** The server id a server home path names, if it is one. */
export function serverIdFromPath(pathname: string): string | null {
  const m = /^\/api\/mock\/servers\/([^/]+)/.exec(pathname);
  return m ? decodeURIComponent(m[1]!) : null;
}

/** A page that shows one mock server or one of its routes. */
export function isMockPath(pathname: string): boolean {
  return pathname === MOCK_EDITOR || serverIdFromPath(pathname) !== null;
}

/**
 * The server and route the editor shows. Same fallback the editor applies: no
 * selection → the first server, no route → its first route.
 */
export function editorSelection(
  servers: MockServer[],
  activeServerId: string | null,
  activeRouteId: string | null,
): { server: MockServer | null; route: MockRoute | null } {
  const server = servers.find((s) => s.id === activeServerId) ?? servers[0] ?? null;
  const route = server?.routes.find((r) => r.id === activeRouteId) ?? server?.routes[0] ?? null;
  return { server, route };
}

/** A route's label in a list: its name, else its path. */
export function routeLabel(r: MockRoute): string {
  return r.name || r.path;
}

// ── last opened, per server ─────────────────────────────────────────────────

interface LastRouteStore {
  last: Record<string, string>;
  remember: (serverId: string, routeId: string) => void;
}

export const useLastRoute = create<LastRouteStore>()(
  persist(
    (set) => ({
      last: {},
      remember: (serverId, routeId) =>
        set((s) => (s.last[serverId] === routeId ? s : { last: { ...s.last, [serverId]: routeId } })),
    }),
    { name: "ibrahim-mock-last-route", version: 1 },
  ),
);

// ── opening ─────────────────────────────────────────────────────────────────

type Push = (href: string) => void;

/** Where opening one route lands, and the state to set first (shared by a click and ⌘K). */
export function routeTarget(serverId: string, routeId: string) {
  return {
    href: MOCK_EDITOR,
    prepare: () => {
      useMockStore.getState().select(serverId, routeId);
      useLastRoute.getState().remember(serverId, routeId);
    },
  };
}

/** Where opening a server lands: its last route if it still exists, else its home page. */
export function serverTarget(server: MockServer, last = useLastRoute.getState().last[server.id]) {
  if (last && server.routes.some((r) => r.id === last)) return routeTarget(server.id, last);
  return { href: serverHome(server.id), prepare: () => {} };
}

export function openMockRoute(push: Push, serverId: string, routeId: string) {
  const t = routeTarget(serverId, routeId);
  t.prepare();
  push(t.href);
}

export function openMockServer(push: Push, server: MockServer) {
  const t = serverTarget(server);
  t.prepare();
  push(t.href);
}
