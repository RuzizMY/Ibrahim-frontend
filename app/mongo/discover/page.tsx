"use client";

import { useEffect } from "react";
import { Leaf } from "lucide-react";
import { useLayoutStore } from "@/lib/store";
import { useDiscoverTabs } from "@/lib/discover-tabs";
import { DiscoverTabBar } from "@/components/query/DiscoverTabBar";
import { MongoDiscoverView } from "./MongoDiscoverView";

/**
 * Tab host. Picking a collection in the sidebar opens a tab instead of
 * replacing the current view; open tabs stay mounted so their filters, page
 * and pending edits survive switching away and back.
 */
export default function MongoDiscoverPage() {
  const { selectedSource, selectedSourceType, selectedIndex, closeRightPanel } = useLayoutStore();
  const tabs = useDiscoverTabs((s) => s.tabs.mongo);
  const activeId = useDiscoverTabs((s) => s.active.mongo);
  const { openTab, closeTab, setActive } = useDiscoverTabs();

  const isValid = !!selectedSource && selectedSourceType === "mongodb" && !!selectedIndex;

  useEffect(() => {
    if (!isValid) return;
    openTab("mongo", {
      sourceId: selectedSource!,
      sourceType: selectedSourceType!,
      index: selectedIndex!,
    });
  }, [isValid, selectedSource, selectedSourceType, selectedIndex, openTab]);

  if (tabs.length === 0) {
    return (
      <div className="flex h-full flex-col items-center justify-center gap-3 text-center p-6">
        <div className="flex h-12 w-12 items-center justify-center rounded-full bg-primary/10">
          <Leaf className="h-6 w-6 text-primary" />
        </div>
        <h2 className="text-lg font-semibold">No MongoDB collection selected</h2>
        <p className="text-sm text-muted-foreground max-w-sm">
          Pick a MongoDB source in the sidebar and choose a collection to browse its documents.
          Each collection opens in its own tab.
        </p>
      </div>
    );
  }

  return (
    <div className="flex h-full flex-col overflow-hidden">
      <DiscoverTabBar
        tabs={tabs}
        activeId={activeId}
        icon={Leaf}
        onSelect={(id) => {
          closeRightPanel();
          setActive("mongo", id);
        }}
        onClose={(id) => {
          closeRightPanel();
          closeTab("mongo", id);
        }}
      />
      {tabs.map((t) => (
        // Hidden, not unmounted — unmounting is what used to lose the state.
        <div key={t.id} className={`flex-1 min-h-0 ${t.id === activeId ? "flex" : "hidden"}`}>
          <MongoDiscoverView sourceId={t.sourceId} collection={t.index} />
        </div>
      ))}
    </div>
  );
}
