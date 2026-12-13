"use client";

// Topbar scope on the data pages (Discover, consoles, a connection's home):
//   workspace / prod-pg ● ⌄ / public.orders ⌄
// Two click-to-open menus, each with a search box: the connection (grouped by
// kind) and the object inside it (an index, a `schema.table`, a collection —
// grouped by schema). Not hover cascades: a hover submenu of four hundred tables
// cannot hold a search box, and touch has no hover.
//
// Which connection and object a page is showing is read, not stored here:
// Discover → its active tab; the consoles, the ES dashboard and the rest → the
// layout store's selection; /data-sources/<id> and the ES cluster page → the URL.

import { useMemo, useState } from "react";
import { usePathname, useRouter } from "next/navigation";
import { Check, ChevronsUpDown, Database, List, Table2 } from "lucide-react";
import { CrumbSep as Sep, SearchMenu, crumbButton } from "@/components/layout/crumb-menu";
import { Popover } from "@/components/pages/database/ui/Popover";
import { StatusDot, statusTone } from "@/components/ops";
import { useDataSources } from "@/hooks/api/useDataSources";
import type { Source } from "@/lib/api/endpoints/data-sources";
import { useDiscoverTabs } from "@/lib/discover-tabs";
import {
  SURFACE_LABEL,
  isDataPath,
  openConnection,
  openDataObject,
  surfaceOf,
  useSourceObjects,
  type DataObject,
  type DataSurface,
} from "@/lib/data-objects";
import { LAB_ENGINES, labEngineOf } from "@/lib/query-labs";
import { useLayoutStore } from "@/lib/store";
import { cn } from "@/lib/utils";

/** Routes that show a data scope. `/data-sources` itself (the list) does not. */
export function dataCrumbKey(pathname: string): string | null {
  if (pathname === "/data-sources") return null;
  return isDataPath(pathname) ? pathname : null;
}

const DISCOVER: Record<string, DataSurface> = {
  "/elasticsearch/discover": "es",
  "/sql/discover": "sql",
  "/mongo/discover": "mongo",
};

/** Which connection and object the current page shows, and how a pick applies. */
function useDataScope(pathname: string) {
  const tabs = useDiscoverTabs((s) => s.tabs);
  const active = useDiscoverTabs((s) => s.active);
  const { selectedSource, selectedIndex } = useLayoutStore();

  const discover = DISCOVER[pathname];
  if (discover) {
    const tab = tabs[discover].find((t) => t.id === active[discover]) ?? null;
    return { sourceId: tab?.sourceId ?? null, objectId: tab?.index ?? null, mode: "discover" as const, surface: discover };
  }
  const home = /^\/data-sources\/([^/]+)/.exec(pathname);
  if (home) return { sourceId: decodeURIComponent(home[1]!), objectId: null, mode: "home" as const, surface: null };
  const cluster = /^\/elasticsearch\/connections\/([^/]+)/.exec(pathname);
  if (cluster) return { sourceId: decodeURIComponent(cluster[1]!), objectId: null, mode: "cluster" as const, surface: "es" as const };
  // Query Labs queries any lab connection (SQL · ES · Mongo · Sheets) in place
  if (pathname === "/sql/console")
    return { sourceId: selectedSource, objectId: null, mode: "console" as const, surface: null };
  if (pathname.startsWith("/elasticsearch/dashboard"))
    return { sourceId: selectedSource, objectId: selectedIndex, mode: "es-dashboard" as const, surface: "es" as const };
  const surface: DataSurface | null = pathname.startsWith("/elasticsearch")
    ? "es"
    : pathname.startsWith("/sql")
      ? "sql"
      : pathname.startsWith("/mongo")
        ? "mongo"
        : null;
  return { sourceId: selectedSource, objectId: null, mode: "selection" as const, surface };
}

const TYPE_GROUP: Record<DataSurface, string> = { es: "Elasticsearch", sql: "SQL", mongo: "MongoDB" };

export function DataCrumb({ id: pathnameKey }: { id: string }) {
  const pathname = usePathname() ?? pathnameKey;
  const router = useRouter();
  const scope = useDataScope(pathname);
  const setSelection = useLayoutStore((s) => s.setSelection);
  const [sourceOpen, setSourceOpen] = useState(false);
  const [objectOpen, setObjectOpen] = useState(false);

  const sourcesQ = useDataSources();
  const sources = useMemo(() => sourcesQ.data?.items ?? [], [sourcesQ.data]);
  const source = sources.find((s) => s.id === scope.sourceId) ?? null;
  const surface = surfaceOf(source?.type);
  const objects = useSourceObjects(source?.id, source?.type, objectOpen);

  const pickSource = (next: Source) => {
    setSourceOpen(false);
    const nextSurface = surfaceOf(next.type);
    if (scope.mode === "console") {
      setSelection(next.id, next.type);
      return;
    }
    // A console or a page over the current selection keeps its place when the
    // new connection is the same kind; anything else opens the connection.
    if (scope.mode === "selection" && nextSurface && nextSurface === scope.surface) {
      setSelection(next.id, next.type);
      return;
    }
    if (scope.mode === "cluster" && nextSurface === "es") {
      router.push(`/elasticsearch/connections/${next.id}`);
      return;
    }
    openConnection(router.push, next);
  };

  const pickObject = (o: DataObject) => {
    setObjectOpen(false);
    if (!source) return;
    if (scope.mode === "es-dashboard") {
      setSelection(source.id, source.type, o.id);
      return;
    }
    openDataObject(router.push, source, o.id, { replaceActive: scope.mode === "discover" });
  };

  const labGroup = (type: string) => LAB_ENGINES.find((g) => g.engine === labEngineOf(type))?.label ?? null;
  const sourceItems =
    scope.mode === "console"
      ? sources
          .filter((s) => labEngineOf(s.type))
          .sort((a, b) => LAB_ENGINES.findIndex((g) => g.engine === labEngineOf(a.type)) - LAB_ENGINES.findIndex((g) => g.engine === labEngineOf(b.type)))
          .map((s) => ({ key: s.id, label: s.name, group: labGroup(s.type), source: s }))
      : sources
          .filter((s) => surfaceOf(s.type))
          .map((s) => ({ key: s.id, label: s.name, group: TYPE_GROUP[surfaceOf(s.type)!], source: s }));

  // The object menu belongs where an object is shown or can be opened.
  const showObject =
    !!source && !!surface && scope.mode !== "selection" && scope.mode !== "cluster" && scope.mode !== "console";
  const words = surface ? SURFACE_LABEL[surface] : null;

  return (
    <>
      <Popover
        open={sourceOpen}
        onOpenChange={setSourceOpen}
        className="w-max min-w-72 max-w-[min(28rem,calc(100vw-1rem))] p-0"
        trigger={
          <button type="button" aria-label="Switch connection" className={crumbButton}>
            {source ? <StatusDot status={statusTone(source.status)} /> : <Database className="size-3.5 text-muted-foreground" />}
            <span className="truncate">{source?.name ?? "Pick a connection"}</span>
            <ChevronsUpDown aria-hidden className="size-3.5 shrink-0 opacity-50" />
          </button>
        }
      >
        <SearchMenu
          items={sourceItems}
          placeholder="Find a connection"
          isLoading={sourcesQ.isLoading}
          empty="No connection matches."
          onPick={(it) => pickSource(it.source)}
          render={(it) => (
            <>
              <StatusDot status={statusTone(it.source.status)} />
              <span className="min-w-0 flex-1 truncate">{it.label}</span>
              {it.key === source?.id && <Check aria-hidden className="size-4 shrink-0" />}
            </>
          )}
          footer={
            <button
              type="button"
              onClick={() => {
                setSourceOpen(false);
                router.push("/data-sources");
              }}
              className="flex h-8 w-full items-center gap-2 rounded-md px-2 text-sm hover:bg-accent"
            >
              <List aria-hidden className="size-4" />
              All connections
            </button>
          }
        />
      </Popover>

      {showObject && words && (
        <>
          <Sep className="hidden sm:inline" />
          <Popover
            open={objectOpen}
            onOpenChange={setObjectOpen}
            className="w-80 p-0"
            trigger={
              <button type="button" aria-label={`Switch ${words.one}`} className={cn(crumbButton, "hidden sm:flex")}>
                <Table2 aria-hidden className="size-3.5 shrink-0 text-muted-foreground" />
                <span className={cn("truncate", !scope.objectId && "font-normal text-muted-foreground")}>
                  {scope.objectId ?? `Pick ${words.one === "index" ? "an" : "a"} ${words.one}`}
                </span>
                <ChevronsUpDown aria-hidden className="size-3.5 shrink-0 opacity-50" />
              </button>
            }
          >
            <SearchMenu
              items={objects.items.map((o) => ({ key: o.id, label: o.name, group: o.group, object: o }))}
              placeholder={`Find ${words.one === "index" ? "an" : "a"} ${words.one}`}
              isLoading={objects.isLoading}
              empty={objects.isError ? `Could not list ${words.many}.` : `No ${words.one} matches.`}
              onPick={(it) => pickObject(it.object)}
              render={(it) => (
                <>
                  <span className="min-w-0 flex-1 truncate font-mono text-[13px]">{it.label}</span>
                  {it.key === scope.objectId && <Check aria-hidden className="size-4 shrink-0" />}
                </>
              )}
              footer={
                <button
                  type="button"
                  onClick={() => {
                    setObjectOpen(false);
                    router.push(`/data-sources/${source!.id}`);
                  }}
                  className="flex h-8 w-full items-center gap-2 rounded-md px-2 text-sm hover:bg-accent"
                >
                  <List aria-hidden className="size-4" />
                  All {words.many} in {source!.name}
                </button>
              }
            />
          </Popover>
        </>
      )}
    </>
  );
}
