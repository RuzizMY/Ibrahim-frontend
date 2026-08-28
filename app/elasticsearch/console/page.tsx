"use client";

import { Button } from "@/components/ui/button";
import { Save } from "lucide-react";
import { EsConsole } from "@/components/elasticsearch/EsConsole";
import { useLayoutStore } from "@/lib/store";

export default function QueryConsolePage() {
  const { selectedSource } = useLayoutStore();

  return (
    <div className="flex flex-col h-full">
      <div className="bg-card border-b border-border p-4 flex items-center justify-between shrink-0">
        <div className="flex items-center gap-2">
          <h1 className="text-lg font-bold tracking-tight mr-4">Query Console</h1>
          <Button variant="outline" size="sm" className="h-8">
            <Save className="mr-2 h-4 w-4" />
            Save
          </Button>
          {!selectedSource && (
            <span className="text-xs text-muted-foreground ml-2">
              Select an Elasticsearch source from the sidebar
            </span>
          )}
        </div>
        <div className="text-xs text-muted-foreground">
          Press <kbd className="px-1.5 py-0.5 bg-muted rounded-md font-mono border border-border">Ctrl</kbd> + <kbd className="px-1.5 py-0.5 bg-muted rounded-md font-mono border border-border">Enter</kbd> to run
        </div>
      </div>

      <EsConsole sourceId={selectedSource} className="flex-1" />
    </div>
  );
}
