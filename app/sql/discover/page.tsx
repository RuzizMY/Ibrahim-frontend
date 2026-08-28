"use client";

import { useEffect } from "react";
import { Database } from "lucide-react";
import { useLayoutStore } from "@/lib/store";
import { useDiscoverTabs } from "@/lib/discover-tabs";
import { DiscoverTabBar } from "@/components/query/DiscoverTabBar";
import { SqlDiscoverView } from "./SqlDiscoverView";

/**
 * Tab host. Picking a table in the sidebar opens a tab instead of replacing the
 * current view; open tabs stay mounted so their rows, paging, filters and
 * uncommitted dirty rows survive switching away and back.
 */
export default function SQLDiscoverPage() {
  const { selectedSource, selectedSourceType, selectedIndex, closeRightPanel } = useLayoutStore();
  const tabs = useDiscoverTabs((s) => s.tabs.sql);
  const activeId = useDiscoverTabs((s) => s.active.sql);
  const { openTab, closeTab, setActive } = useDiscoverTabs();

  const isSqlSource =
    !!selectedSource &&
    (selectedSourceType === "sql" || selectedSourceType === "postgresql" || selectedSourceType === "mysql");
  // The sidebar reports tables as `schema.table`; a bare source click has no table.
  const isTable = isSqlSource && !!selectedIndex && selectedIndex.includes(".");

  useEffect(() => {
    if (!isTable) return;
    openTab("sql", {
      sourceId: selectedSource!,
      sourceType: selectedSourceType!,
      index: selectedIndex!,
    });
  }, [isTable, selectedSource, selectedSourceType, selectedIndex, openTab]);

  if (tabs.length === 0) {
    return (
      <div className="flex h-full flex-col items-center justify-center gap-3 bg-background text-muted-foreground">
        <Database className="h-16 w-16 opacity-10" />
        <p className="text-sm">Select a SQL table from the sidebar</p>
        <p className="text-xs opacity-70">Each table opens in its own tab.</p>
      </div>
    );
  }

  return (
    <div className="flex h-full flex-col overflow-hidden bg-background">
      <DiscoverTabBar
        tabs={tabs}
        activeId={activeId}
        icon={Database}
        onSelect={(id) => {
          closeRightPanel();
          setActive("sql", id);
        }}
        onClose={(id) => {
          closeRightPanel();
          closeTab("sql", id);
        }}
      />
      {tabs.map((t) => (
        // Hidden, not unmounted — unmounting is what used to lose the state.
        <div key={t.id} className={`flex-1 min-h-0 ${t.id === activeId ? "flex" : "hidden"}`}>
          <SqlDiscoverView
            sourceId={t.sourceId}
            sourceType={t.sourceType}
            target={t.index}
            onDropped={() => {
              closeRightPanel();
              closeTab("sql", t.id);
            }}
          />
        </div>
      ))}
    </div>
  );
}
