"use client";

import { Button } from "@/components/ui/button";
import { Save } from "lucide-react";
import { EsConsole } from "@/components/elasticsearch/EsConsole";
import { PageHeader } from "@/components/ops";
import { DiscoverFrame, useSourceCrumb } from "@/components/query/DiscoverFrame";
import { useLayoutStore } from "@/lib/store";

export default function QueryConsolePage() {
  const { selectedSource } = useLayoutStore();
  const sourceName = useSourceCrumb(selectedSource);

  return (
    <div className="flex h-full flex-col overflow-hidden">
      <div className="flex shrink-0 flex-wrap items-end justify-between gap-3 px-4 pt-4">
        <PageHeader
          className="w-full"
          title="Query Console"
          description={
            selectedSource
              ? "Send any request to the cluster — method, path and a JSON body."
              : "Pick an Elasticsearch connection in the topbar"
          }
          empty={!selectedSource}
          actions={
            <Button variant="outline" size="sm">
              <Save className="size-3.5" />
              Save
            </Button>
          }
        />
      </div>

      <DiscoverFrame
        crumbs={["elasticsearch", sourceName || "no source", "Console"]}
        right={
          <span className="text-[11px] text-fg-subtle">
            <kbd className="rounded border border-border bg-elev-2 px-1 py-px text-[11px]">Ctrl</kbd>
            {" + "}
            <kbd className="rounded border border-border bg-elev-2 px-1 py-px text-[11px]">Enter</kbd> to run
          </span>
        }
      >
        <EsConsole sourceId={selectedSource} className="flex-1" />
      </DiscoverFrame>
    </div>
  );
}
