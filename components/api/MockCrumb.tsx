"use client";

// Topbar scope on the mock-server editor and a server's home page:
//   workspace / Demo Mock ⌄ / GET List users ⌄
// The mock twin of ApiCrumb and DataCrumb: two click-to-open menus with a search
// box — the server, and the route on it.
//
// Which server and route a page shows is read, not stored here: the editor →
// the mock store's selection (with the editor's own fallback to the first
// server / first route); /api/mock/servers/<id> → the URL.

import { useState } from "react";
import { usePathname, useRouter } from "next/navigation";
import { Check, ChevronsUpDown, DatabaseZap, List, Server } from "lucide-react";
import { Popover } from "@/components/pages/database/ui/Popover";
import { CrumbSep, SearchMenu, crumbButton } from "@/components/layout/crumb-menu";
import { MethodLabel } from "@/components/api/method";
import { routeMode, useMockStore, type MockServer } from "@/lib/api-mock";
import {
  editorSelection,
  isMockPath,
  openMockRoute,
  openMockServer,
  routeLabel,
  serverHome,
  serverIdFromPath,
  useLastRoute,
} from "@/lib/mock-objects";
import { cn } from "@/lib/utils";

/** Routes that show a mock-server scope. */
export function mockCrumbKey(pathname: string): string | null {
  return isMockPath(pathname) ? pathname : null;
}

export function MockCrumb({ id: pathnameKey }: { id: string }) {
  const pathname = usePathname() ?? pathnameKey;
  const router = useRouter();
  const { servers, activeServerId, activeRouteId, select } = useMockStore();
  const [serverOpen, setServerOpen] = useState(false);
  const [routeOpen, setRouteOpen] = useState(false);

  const homeId = serverIdFromPath(pathname);
  const onEditor = homeId === null;
  const editor = editorSelection(servers, activeServerId, activeRouteId);
  const server = onEditor ? editor.server : (servers.find((s) => s.id === homeId) ?? null);
  const route = onEditor ? editor.route : null;

  const pickServer = (next: MockServer) => {
    setServerOpen(false);
    // The editor keeps its place: switch the server in place, on the route last
    // opened there (the editor falls back to its first route).
    if (onEditor) {
      const last = useLastRoute.getState().last[next.id];
      select(next.id, last && next.routes.some((r) => r.id === last) ? last : null);
      return;
    }
    openMockServer(router.push, next);
  };

  return (
    <>
      <Popover
        open={serverOpen}
        onOpenChange={setServerOpen}
        className="w-max min-w-72 max-w-[min(28rem,calc(100vw-1rem))] p-0"
        trigger={
          <button type="button" aria-label="Switch mock server" className={crumbButton}>
            <Server aria-hidden className="size-3.5 shrink-0 text-muted-foreground" />
            <span className={cn("truncate", !server && "font-normal text-muted-foreground")}>
              {server?.name ?? "Pick a mock server"}
            </span>
            <ChevronsUpDown aria-hidden className="size-3.5 shrink-0 opacity-50" />
          </button>
        }
      >
        <SearchMenu
          items={servers.map((s) => ({ key: s.id, label: s.name, group: null, server: s }))}
          placeholder="Find a mock server"
          empty="No mock server matches."
          onPick={(it) => pickServer(it.server)}
          render={(it) => (
            <>
              <Server aria-hidden className="size-3.5 shrink-0 text-muted-foreground" />
              <span className="min-w-0 flex-1 truncate">{it.label}</span>
              <span className="shrink-0 text-xs tabular-nums text-muted-foreground">{it.server.routes.length}</span>
              {it.key === server?.id && <Check aria-hidden className="size-4 shrink-0" />}
            </>
          )}
        />
      </Popover>

      {server && (
        <>
          <CrumbSep className="hidden sm:inline" />
          <Popover
            open={routeOpen}
            onOpenChange={setRouteOpen}
            className="w-80 p-0"
            trigger={
              <button type="button" aria-label="Switch route" className={cn(crumbButton, "hidden sm:flex")}>
                {route && <MethodLabel method={route.method} />}
                <span className={cn("truncate", !route && "font-normal text-muted-foreground")}>
                  {route ? routeLabel(route) : "Pick a route"}
                </span>
                <ChevronsUpDown aria-hidden className="size-3.5 shrink-0 opacity-50" />
              </button>
            }
          >
            <SearchMenu
              items={server.routes.map((r) => ({
                key: r.id,
                label: `${r.method} ${routeLabel(r)} ${r.path}`,
                group: null,
                route: r,
              }))}
              placeholder="Find a route"
              empty="No route matches."
              onPick={(it) => {
                setRouteOpen(false);
                openMockRoute(router.push, server.id, it.route.id);
              }}
              render={(it) => (
                <>
                  <MethodLabel method={it.route.method} className="w-11" />
                  <span className={cn("min-w-0 flex-1 truncate", !it.route.enabled && "opacity-50")}>
                    {routeLabel(it.route)}
                  </span>
                  {routeMode(it.route) === "sql" && <DatabaseZap aria-hidden className="size-3.5 shrink-0 text-muted-foreground" />}
                  {it.key === route?.id && <Check aria-hidden className="size-4 shrink-0" />}
                </>
              )}
              footer={
                <button
                  type="button"
                  onClick={() => {
                    setRouteOpen(false);
                    router.push(serverHome(server.id));
                  }}
                  className="flex h-8 w-full items-center gap-2 rounded-md px-2 text-sm hover:bg-accent"
                >
                  <List aria-hidden className="size-4" />
                  All routes on {server.name}
                </button>
              }
            />
          </Popover>
        </>
      )}
    </>
  );
}
