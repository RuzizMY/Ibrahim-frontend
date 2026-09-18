"use client";

import { useEffect, useMemo, useState } from "react";
import NextLink from "next/link";
import { Database as DatabaseIcon, TriangleAlert, X } from "lucide-react";
import { isApiError, type DbFilterGroup, type DbFilterNode, type DbSort, type DbViewConfig } from "@/lib/api";
import { useCreateRow, useDatabase, useDatabaseStream, useUpdateView } from "@/hooks/api";
import { visibleProperties } from "@/lib/page-database/board";
import { completeFilter, toRootGroup } from "@/lib/page-database/filter-tree";
import { todayKey } from "@/lib/page-database/dates";
import { RowIcon } from "./cells/chips";
import { errorMessage } from "./errors";
import { BulkActionBar } from "./actions/BulkActionBar";
import { ToastProvider } from "./toast";
import { useRowSelection } from "./useRowSelection";
import { DatabaseViewProvider, type DatabaseViewContextValue } from "./context";
import { Toolbar } from "./Toolbar";
import { ViewTabs } from "./ViewTabs";
import { byPosition } from "./viewDefaults";
import { BoardView } from "./views/BoardView";
import { CalendarView } from "./views/CalendarView";
import { GalleryView } from "./views/GalleryView";
import { ListView } from "./views/ListView";
import { TableView } from "./views/TableView";
import { TimelineView } from "./views/TimelineView";
import { resolveDateProperties } from "./views/useDateProperty";

/** Unsaved filter/sorts for one view. Both are copied from the view when a draft starts. */
interface Draft {
  filter: DbFilterNode | null;
  sorts: DbSort[];
}

function useDebounced<T>(value: T, ms: number): T {
  const [v, setV] = useState(value);
  useEffect(() => {
    const t = setTimeout(() => setV(value), ms);
    return () => clearTimeout(t);
  }, [value, ms]);
  return v;
}

/**
 * A page database: view tabs, toolbar and the active view's renderer.
 * `inline` is the variant embedded in another page (the `database` block) —
 * it shows the database title linking to its host page and bounds its height;
 * the full-page variant lives under the host page's own header.
 */
export default function DatabaseView({
  databaseId,
  inline = false,
  editable,
  initialViewId,
}: {
  databaseId: string;
  inline?: boolean;
  editable: boolean;
  /** open on this view first (a `database` block pinned to one view) */
  initialViewId?: string;
}) {
  const { data: database, isLoading, error } = useDatabase(databaseId);
  useDatabaseStream(databaseId, database?.pageId);
  const updateView = useUpdateView(databaseId);
  const createRow = useCreateRow(databaseId);

  const [activeViewId, setActiveViewId] = useState<string | null>(initialViewId ?? null);
  const [drafts, setDrafts] = useState<Record<string, Draft>>({});
  // viewers' visibility/width/layout tweaks — never saved
  const [local, setLocal] = useState<Record<string, Partial<DbViewConfig>>>({});
  const [search, setSearch] = useState("");
  const [banner, setBanner] = useState<string | null>(null);
  const selection = useRowSelection(editable);

  const views = useMemo(() => [...(database?.views ?? [])].sort(byPosition), [database?.views]);
  const properties = useMemo(() => [...(database?.properties ?? [])].sort(byPosition), [database?.properties]);
  const view = views.find((v) => v.id === activeViewId) ?? views[0];
  const draft = view ? drafts[view.id] : undefined;

  const debouncedSearch = useDebounced(search.trim(), 250);
  // The filter rows are filtered by right now. Debounced for the query, and
  // tagged with its view so a lagging value from another tab is never sent.
  // Serialized so the debounce compares by content, not by object identity.
  const effectiveFilter = draft ? completeFilter(draft.filter, properties) : (view?.config.filter ?? null);
  const filterKey = JSON.stringify([view?.id ?? null, effectiveFilter]);
  const debouncedKey = useDebounced(filterKey, 300);
  const [debouncedView, debouncedFilter] = JSON.parse(debouncedKey) as [string | null, DbFilterNode | null];
  const queryFilter = debouncedView === (view?.id ?? null) ? debouncedFilter : effectiveFilter;

  if (isLoading) {
    return <div className="h-40 animate-pulse rounded-lg bg-muted/40" aria-busy="true" aria-label="Loading database" />;
  }
  if (error || !database || !view) {
    return (
      <div className="flex items-center gap-2 rounded-md border border-dashed border-border p-4 text-sm text-muted-foreground">
        <DatabaseIcon className="h-4 w-4" />
        {isApiError(error) && error.status === 404 ? "This database no longer exists." : "Could not load this database."}
      </div>
    );
  }

  const schema = { ...database, properties, views };
  const localConfig = local[view.id] ?? {};
  const config: DbViewConfig = {
    ...view.config,
    ...localConfig,
    filter: draft ? draft.filter : view.config.filter,
    sorts: draft ? draft.sorts : view.config.sorts,
  };

  const setConfig = (change: Partial<DbViewConfig>) => {
    if (editable) {
      updateView.mutate(
        { viewId: view.id, body: { config: { ...view.config, ...change } } },
        { onError: (err) => setBanner(errorMessage(err)) },
      );
    } else {
      setLocal((l) => ({ ...l, [view.id]: { ...l[view.id], ...change } }));
    }
  };

  const startDraft = (): Draft => draft ?? { filter: view.config.filter ?? null, sorts: view.config.sorts ?? [] };
  const setDraft = (next: Draft) => setDrafts((d) => ({ ...d, [view.id]: next }));
  const clearDraft = () =>
    setDrafts((d) => {
      const rest = { ...d };
      delete rest[view.id];
      return rest;
    });

  const ctx: DatabaseViewContextValue = {
    database: schema,
    view,
    config,
    editable,
    inline,
    visible: visibleProperties(properties, { config }),
    queryBase: {
      viewId: view.id,
      search: debouncedSearch || undefined,
      // a draft overrides the saved filter/sorts; `null` = explicitly no filter
      ...(draft ? { filter: queryFilter, sorts: draft.sorts } : {}),
    },
    effectiveFilter,
    setConfig,
    reportError: (err) => setBanner(errorMessage(err)),
    selection,
  };

  const onNew = () => {
    const { date } = resolveDateProperties(schema, config);
    const dated = (view.type === "calendar" || view.type === "timeline") && date;
    createRow.mutate(
      { properties: dated ? { [date.id]: { start: todayKey() } } : {} },
      { onError: (err) => setBanner(errorMessage(err)) },
    );
  };

  return (
    <ToastProvider>
      <DatabaseViewProvider value={ctx}>
        <section className="flex flex-col gap-2" aria-label={database.title || "Database"}>
          {inline && (
            <NextLink
              href={`/pages/${database.pageId}`}
              className="flex w-fit items-center gap-2 rounded-md px-1 text-lg font-semibold hover:bg-muted/60"
            >
              <RowIcon icon={database.icon} className="text-lg" />
              {database.title || "Untitled database"}
            </NextLink>
          )}

          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border/60 pb-1">
            <ViewTabs
              database={schema}
              views={views}
              activeId={view.id}
              onSelect={(id) => {
                setActiveViewId(id);
                selection.clear();
              }}
              editable={editable}
              onError={(err) => setBanner(errorMessage(err))}
            />
            <Toolbar
              database={schema}
              view={view}
              config={config}
              filterRoot={toRootGroup(config.filter)}
              sorts={config.sorts ?? []}
              onFilterChange={(next: DbFilterGroup) => setDraft({ ...startDraft(), filter: next })}
              onSortsChange={(sorts) => setDraft({ ...startDraft(), sorts })}
              dirty={Boolean(draft)}
              onResetDraft={clearDraft}
              onSaveDraft={() => {
                if (!draft) return;
                updateView.mutate(
                  {
                    viewId: view.id,
                    body: { config: { ...view.config, filter: completeFilter(draft.filter, properties), sorts: draft.sorts } },
                  },
                  { onSuccess: clearDraft, onError: (err) => setBanner(errorMessage(err)) },
                );
              }}
              search={search}
              onSearchChange={setSearch}
              setConfig={setConfig}
              editable={editable}
              onNew={onNew}
              creating={createRow.isPending}
            />
          </div>

          {banner && (
            <div role="alert" className="flex items-center gap-2 rounded-md border border-destructive/40 bg-destructive/10 px-3 py-1.5 text-xs text-destructive">
              <TriangleAlert className="h-3.5 w-3.5 shrink-0" />
              <span className="flex-1">{banner}</span>
              <button type="button" aria-label="Dismiss" onClick={() => setBanner(null)}>
                <X className="h-3.5 w-3.5" />
              </button>
            </div>
          )}

          <ViewBody key={view.id} type={view.type} />
          {editable && <BulkActionBar searching={Boolean(debouncedSearch)} />}
        </section>
      </DatabaseViewProvider>
    </ToastProvider>
  );
}

function ViewBody({ type }: { type: DatabaseViewContextValue["view"]["type"] }) {
  switch (type) {
    case "board":
      return <BoardView />;
    case "calendar":
      return <CalendarView />;
    case "timeline":
      return <TimelineView />;
    case "list":
      return <ListView />;
    case "gallery":
      return <GalleryView />;
    default:
      return <TableView />;
  }
}
