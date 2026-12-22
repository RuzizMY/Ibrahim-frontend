"use client";

import { useEffect } from "react";
import { Leaf } from "lucide-react";
import { EmptyState } from "@/components/ops";
import { DiscoverFrame, useSourceCrumb } from "@/components/query/DiscoverFrame";
import { useLayoutStore } from "@/lib/store";
import { useDiscoverTabs } from "@/lib/discover-tabs";
import { DiscoverTabBar } from "@/components/query/DiscoverTabBar";
import { MongoDiscoverView } from "./MongoDiscoverView";

/**
 * Tab host. Opening a collection (sidebar, topbar or a connection's home) opens a tab instead of
 * replacing the current view; open tabs stay mounted so their filters, page
 * and pending edits survive switching away and back.
 */
export default function MongoDiscoverPage() {
  const { selectedSource, selectedSourceType, selectedIndex, closeRightPanel } = useLayoutStore();
  const tabs = useDiscoverTabs((s) => s.tabs.mongo);
  const activeId = useDiscoverTabs((s) => s.active.mongo);
  const { openTab, closeTab, setActive } = useDiscoverTabs();
  const active = tabs.find((t) => t.id === activeId) ?? null;
  const sourceName = useSourceCrumb(active?.sourceId);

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
      <div className="flex h-full items-center justify-center p-6">
        <EmptyState
          icon={<Leaf />}
          title="No MongoDB collection selected"
          description="Open a MongoDB connection from the sidebar, or pick a collection with the switcher in the topbar. Each collection opens in its own tab."
        />
      </div>
    );
  }

  return (
    <div className="flex h-full flex-col overflow-hidden">
      {/* workspace / mongodb / source / target */}
      <DiscoverFrame crumbs={["mongodb", sourceName, active?.index ?? ""]}>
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
      </DiscoverFrame>
    </div>
  );
}
