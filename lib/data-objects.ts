"use client";

// The browsable objects inside a data connection — an Elasticsearch index, a
// SQL `schema.table`, a Mongo collection — and the two ways to open them. One
// module so the sidebar, the connection home page, the topbar switcher and ⌘K
// all read the same list and land in the same place.
//
// Opening a CONNECTION lands on the object last opened there (remembered per
// browser), else on the connection home page (/data-sources/<id>) listing its
// objects. It never guesses "the first table": alphabetically first is usually
// `_migrations` or a system index, and opening it would run a query nobody asked
// for.

import { create } from "zustand";
import { persist } from "zustand/middleware";
import { useEsIndices, useMongoCollections, useSqlSchemas } from "@/hooks/api/useDataSources";
import { useDiscoverTabs, type DiscoverSurface } from "@/lib/discover-tabs";
import { useLayoutStore } from "@/lib/store";
import { isSqlSourceType } from "@/lib/sql-introspect";

export type DataSurface = DiscoverSurface;

/** Which Discover surface a connection type browses on; null = not browsable here. */
export function surfaceOf(type: string | null | undefined): DataSurface | null {
  if (!type) return null;
  if (type === "elasticsearch") return "es";
  if (type === "mongodb") return "mongo";
  if (type === "sql" || isSqlSourceType(type)) return "sql";
  return null;
}

export const SURFACE_LABEL: Record<DataSurface, { one: string; many: string; type: string }> = {
  es: { one: "index", many: "indices", type: "Elasticsearch" },
  sql: { one: "table", many: "tables", type: "SQL" },
  mongo: { one: "collection", many: "collections", type: "MongoDB" },
};

const DISCOVER_ROUTE: Record<DataSurface, string> = {
  es: "/elasticsearch/discover",
  sql: "/sql/discover",
  mongo: "/mongo/discover",
};

export interface DataObject {
  /** what Discover opens: an index pattern, `schema.table`, a collection */
  id: string;
  /** the bare name shown in a list */
  name: string;
  /** a heading to group under — the SQL schema/database; null = ungrouped */
  group: string | null;
}

/** A page that browses one connection (the sidebar marks that connection's row). */
export function isDataPath(pathname: string): boolean {
  return (
    pathname.startsWith("/data-sources/") ||
    ["/elasticsearch", "/sql", "/mongo"].some((r) => pathname === r || pathname.startsWith(`${r}/`))
  );
}

// ── payload parsers (the introspection routes return loosely-shaped items) ──

function nameOf(it: unknown, keys: string[]): string {
  if (typeof it === "string") return it;
  if (it && typeof it === "object") {
    const o = it as Record<string, unknown>;
    for (const k of keys) if (o[k] != null) return String(o[k]);
    return "";
  }
  return String(it);
}

export function parseIndexNames(items: unknown[]): string[] {
  return items.map((it) => nameOf(it, ["name", "index"])).filter(Boolean);
}

export function parseCollectionNames(items: unknown[]): string[] {
  return items.map((it) => nameOf(it, ["name", "collection"])).filter(Boolean);
}

export interface SqlSchemaEntry {
  name: string;
  tables: string[];
}

export function parseSqlSchemaEntries(items: unknown[]): SqlSchemaEntry[] {
  return items
    .map((it): SqlSchemaEntry => {
      if (typeof it === "string") return { name: it, tables: [] };
      if (it && typeof it === "object") {
        const o = it as Record<string, unknown>;
        return {
          name: String(o.name ?? o.schema ?? o.database ?? ""),
          tables: Array.isArray(o.tables) ? o.tables.map(String) : [],
        };
      }
      return { name: String(it), tables: [] };
    })
    .filter((s) => s.name);
}

/**
 * A connection's objects, flattened. Every introspection hook is called (hooks
 * cannot be conditional) but only the one matching the surface is enabled.
 */
export function useSourceObjects(
  sourceId: string | null | undefined,
  type: string | null | undefined,
  enabled = true,
): { items: DataObject[]; isLoading: boolean; isError: boolean; error: unknown; refetch: () => void } {
  const surface = surfaceOf(type);
  const id = sourceId ?? "";
  const es = useEsIndices(id, enabled && surface === "es");
  const sql = useSqlSchemas(id, enabled && surface === "sql");
  const mongo = useMongoCollections(id, enabled && surface === "mongo");

  if (surface === "es") {
    return {
      items: parseIndexNames(es.data?.items ?? [])
        .sort((a, b) => Number(a.startsWith(".")) - Number(b.startsWith(".")) || a.localeCompare(b))
        .map((n) => ({ id: n, name: n, group: null })),
      isLoading: es.isLoading,
      isError: es.isError,
      error: es.error,
      refetch: () => void es.refetch(),
    };
  }
  if (surface === "sql") {
    return {
      items: parseSqlSchemaEntries(sql.data?.items ?? []).flatMap((s) =>
        s.tables.map((t) => ({ id: `${s.name}.${t}`, name: t, group: s.name })),
      ),
      isLoading: sql.isLoading,
      isError: sql.isError,
      error: sql.error,
      refetch: () => void sql.refetch(),
    };
  }
  if (surface === "mongo") {
    return {
      items: parseCollectionNames(mongo.data?.items ?? [])
        .sort((a, b) => a.localeCompare(b))
        .map((n) => ({ id: n, name: n, group: null })),
      isLoading: mongo.isLoading,
      isError: mongo.isError,
      error: mongo.error,
      refetch: () => void mongo.refetch(),
    };
  }
  return { items: [], isLoading: false, isError: false, error: null, refetch: () => {} };
}

// ── last opened, per connection ─────────────────────────────────────────────

interface LastObjectStore {
  last: Record<string, string>;
  remember: (sourceId: string, objectId: string) => void;
  forget: (sourceId: string) => void;
}

export const useLastObject = create<LastObjectStore>()(
  persist(
    (set) => ({
      last: {},
      remember: (sourceId, objectId) => set((s) => ({ last: { ...s.last, [sourceId]: objectId } })),
      forget: (sourceId) =>
        set((s) => {
          const next = { ...s.last };
          delete next[sourceId];
          return { last: next };
        }),
    }),
    { name: "ibrahim-data-last-object", version: 1 },
  ),
);

// ── opening ─────────────────────────────────────────────────────────────────

type Push = (href: string) => void;
type SourceRef = { id: string; type: string };

/**
 * Where opening one object lands, and the state to set first. Split so ⌘K (which
 * runs `onSelect` and then pushes a fixed href) and a click share one rule.
 * `replaceActive` swaps the open tab's target (the topbar switcher: "show me a
 * different table here"); otherwise the object gets its own tab, or its existing
 * tab is focused.
 */
export function objectTarget(source: SourceRef, objectId: string, opts?: { replaceActive?: boolean }) {
  const surface = surfaceOf(source.type);
  return {
    href: surface ? DISCOVER_ROUTE[surface] : `/data-sources/${source.id}`,
    prepare: () => {
      if (!surface) return;
      useLayoutStore.getState().setSelection(source.id, source.type, objectId);
      const tab = { sourceId: source.id, sourceType: source.type, index: objectId };
      const tabs = useDiscoverTabs.getState();
      if (opts?.replaceActive) tabs.replaceActive(surface, tab);
      else tabs.openTab(surface, tab);
      useLastObject.getState().remember(source.id, objectId);
    },
  };
}

/** Where opening a connection lands: its last object if there is one, else its home page. */
export function connectionTarget(source: SourceRef, last = useLastObject.getState().last[source.id]) {
  if (last && surfaceOf(source.type)) return objectTarget(source, last);
  return {
    href: `/data-sources/${source.id}`,
    prepare: () => useLayoutStore.getState().setSelection(source.id, source.type),
  };
}

export function openDataObject(push: Push, source: SourceRef, objectId: string, opts?: { replaceActive?: boolean }) {
  const t = objectTarget(source, objectId, opts);
  t.prepare();
  push(t.href);
}

export function openConnection(push: Push, source: SourceRef) {
  const t = connectionTarget(source);
  t.prepare();
  push(t.href);
}
