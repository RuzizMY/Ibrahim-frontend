"use client";

import { useEffect } from "react";
import { Database } from "lucide-react";
import { EmptyState } from "@/components/ops";
import { DiscoverFrame, useSourceCrumb } from "@/components/query/DiscoverFrame";
import { useLayoutStore } from "@/lib/store";
import { useDiscoverTabs } from "@/lib/discover-tabs";
import { DiscoverTabBar } from "@/components/query/DiscoverTabBar";
import { SqlDiscoverView } from "./SqlDiscoverView";
import { isSqlSourceType } from "@/lib/sql-introspect";

/**
 * Tab host. Opening a table (sidebar, topbar or a connection's home) opens a tab instead of replacing the
 * current view; open tabs stay mounted so their rows, paging, filters and
 * uncommitted dirty rows survive switching away and back.
 */
export default function SQLDiscoverPage() {
  const { selectedSource, selectedSourceType, selectedIndex, closeRightPanel } = useLayoutStore();
  const tabs = useDiscoverTabs((s) => s.tabs.sql);
  const activeId = useDiscoverTabs((s) => s.active.sql);
  const { openTab, closeTab, setActive } = useDiscoverTabs();
  const active = tabs.find((t) => t.id === activeId) ?? null;
  const sourceName = useSourceCrumb(active?.sourceId);

  const isSqlSource =
    !!selectedSource && (selectedSourceType === "sql" || isSqlSourceType(selectedSourceType));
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
      <div className="flex h-full items-center justify-center p-6">
        <EmptyState
          icon={<Database />}
          title="No table open"
          description="Open a SQL connection from the sidebar, or pick a table with the switcher in the topbar. Each table opens in its own tab."
        />
      </div>
    );
  }

  return (
    <div className="flex h-full flex-col overflow-hidden">
      {/* workspace / sql / source / target */}
      <DiscoverFrame crumbs={["sql", sourceName, active?.index ?? ""]}>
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
      </DiscoverFrame>
    </div>
  );
}
