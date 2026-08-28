"use client";

import { useEffect } from "react";
import { Database } from "lucide-react";
import { useLayoutStore } from "@/lib/store";
import { useDiscoverTabs } from "@/lib/discover-tabs";
import { DiscoverTabBar } from "@/components/query/DiscoverTabBar";
import { EsConsole } from "@/components/elasticsearch/EsConsole";
import { esDiscoverDriver } from "@/lib/discover-driver";
import { toEsQuery } from "@/lib/query-filter";
import { Activity } from "lucide-react";
import { DiscoverView } from "./DiscoverView";

/**
 * Tab host. Picking an index in the sidebar opens a tab instead of replacing
 * the current view; every open tab stays mounted so its columns, filters,
 * paging and time range survive switching away and back.
 */
export default function DiscoverPage() {
  const { selectedSource, selectedSourceType, selectedIndex, closeRightPanel } = useLayoutStore();
  const tabs = useDiscoverTabs((s) => s.tabs.es);
  const activeId = useDiscoverTabs((s) => s.active.es);
  const { openTab, closeTab, setActive } = useDiscoverTabs();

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
      <div className="flex h-full items-center justify-center bg-background">
        <div className="flex flex-col items-center gap-3 text-center px-6">
          <div className="flex h-12 w-12 items-center justify-center rounded-full bg-muted">
            <Database className="h-6 w-6 text-muted-foreground" />
          </div>
          <div className="space-y-1">
            <p className="text-sm font-medium text-foreground">Select an Elasticsearch index from the sidebar</p>
            <p className="max-w-sm text-sm text-muted-foreground">
              Choose an Elasticsearch data source and index to start exploring documents. Each index you
              pick opens in its own tab.
            </p>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="flex h-full flex-col overflow-hidden bg-background">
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
      <div className="bg-card border border-border rounded-md p-4 flex-1 flex flex-col items-center justify-center text-muted-foreground">
        <Activity className="h-12 w-12 mb-4 opacity-20" />
        <p>Cluster health metrics will be displayed here.</p>
      </div>
    ),
  });
  driverCache.set(key, driver);
  return driver;
}
