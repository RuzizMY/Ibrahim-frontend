"use client";

import { useEffect } from "react";
import { Activity, Database } from "lucide-react";
import { EmptyState } from "@/components/ops";
import { DiscoverFrame, useSourceCrumb } from "@/components/query/DiscoverFrame";
import { useLayoutStore } from "@/lib/store";
import { useDiscoverTabs } from "@/lib/discover-tabs";
import { DiscoverTabBar } from "@/components/query/DiscoverTabBar";
import { EsConsole } from "@/components/elasticsearch/EsConsole";
import { esDiscoverDriver } from "@/lib/discover-driver";
import { toEsQuery } from "@/lib/query-filter";
import { DiscoverView } from "./DiscoverView";

/**
 * Tab host. Opening an index (sidebar, topbar or a connection's home) opens a tab instead of replacing
 * the current view; every open tab stays mounted so its columns, filters,
 * paging and time range survive switching away and back.
 */
export default function DiscoverPage() {
  const { selectedSource, selectedSourceType, selectedIndex, closeRightPanel } = useLayoutStore();
  const tabs = useDiscoverTabs((s) => s.tabs.es);
  const activeId = useDiscoverTabs((s) => s.active.es);
  const { openTab, closeTab, setActive } = useDiscoverTabs();

  const active = tabs.find((t) => t.id === activeId) ?? null;
  const sourceName = useSourceCrumb(active?.sourceId);

  const isEs = !!selectedSource && selectedSourceType === "elasticsearch";

  useEffect(() => {
    if (!isEs) return;
    openTab("es", {
      sourceId: selectedSource!,
      sourceType: selectedSourceType!,
      // No index selected → the all-indices pattern, same as before tabs.
      index: selectedIndex ?? "*",
    });
  }, [isEs, selectedSource, selectedSourceType, selectedIndex, openTab]);

  // The right panel is global, so a document drawer from one tab would hang
  // over the next one.
  const switchTo = (id: string) => {
    closeRightPanel();
    setActive("es", id);
  };

  if (tabs.length === 0) {
    return (
      <div className="flex h-full items-center justify-center p-6">
        <EmptyState
          icon={<Database />}
          title="No index open"
          description="Open an Elasticsearch connection from the sidebar, or pick an index with the switcher in the topbar. Each index opens in its own tab."
        />
      </div>
    );
  }

  return (
    <div className="flex h-full flex-col overflow-hidden">
      {/* workspace / elasticsearch / source / index */}
      <DiscoverFrame crumbs={["elasticsearch", sourceName, active?.index ?? ""]}>
        <DiscoverTabBar
          tabs={tabs}
          activeId={activeId}
          icon={Database}
          onSelect={switchTo}
          onClose={(id) => {
            closeRightPanel();
            closeTab("es", id);
          }}
        />
        {tabs.map((t) => (
          // Hidden, not unmounted — unmounting is what used to lose the state.
          <div key={t.id} className={`flex-1 min-h-0 ${t.id === activeId ? "flex" : "hidden"}`}>
            <DiscoverView driver={esDriverFor(t.sourceId, t.index)} visible={t.id === activeId} />
          </div>
        ))}
      </DiscoverFrame>
    </div>
  );
}

/**
 * The Console and Health tabs are Elasticsearch-specific, so they are supplied by
 * this page rather than living inside the shared Discover component. Memoised by
 * (source, index) so switching tabs does not rebuild a driver and invalidate every
 * query key with it.
 */
const driverCache = new Map<string, ReturnType<typeof esDiscoverDriver>>();

function esDriverFor(sourceId: string, index: string) {
  const key = `${sourceId}::${index}`;
  const existing = driverCache.get(key);
  if (existing) return existing;
  const driver = esDiscoverDriver({
    sourceId,
    index,
    renderConsole: (query, ctx) => {
      const text = query.text.trim();
      const esQuery = toEsQuery(
        query.filters,
        ctx.fields,
        text ? { query_string: { query: text } } : { match_all: {} },
      );
      return (
        <EsConsole
          sourceId={sourceId}
          defaultEndpoint={`/${index}/_search`}
          initialQuery={JSON.stringify({ query: esQuery }, null, 2)}
          className="flex-1"
        />
      );
    },
    renderHealth: () => (
      <div className="surface-highlight flex flex-1 flex-col justify-center rounded-lg border border-border bg-card">
        <EmptyState
          icon={<Activity />}
          title="Cluster health"
          description="Cluster health metrics will be displayed here."
        />
      </div>
    ),
  });
  driverCache.set(key, driver);
  return driver;
}
