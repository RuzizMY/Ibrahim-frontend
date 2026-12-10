"use client";

// PLAN_7 T2 — `/logs`. Platform telemetry, not a customer's Elasticsearch:
// `/elasticsearch/discover` keeps pointing at connected sources through the query
// proxy, and this page reads `ibrahim-logs`, which the agent's collectors ship.
//
// Two tabs over the same store: **Basic** (the default — event volume, what needs a
// look, a paged table) and **Advanced** (the Discover-style query explorer,
// `?mode=advanced`). Each keeps its own URL state, so switching starts the other tab
// from its defaults rather than translating one filter model into the other.
//
// T6 adds the front door in front of both. A workspace that has never collected anything
// gets a search bar over an empty index and no way to tell whether that means "nothing
// matched" or "nothing was ever installed" — so before rendering either tab, ask.

import { useEffect, useState } from "react";
import { Loader2 } from "lucide-react";

import { DiscoverFrame } from "@/components/query/DiscoverFrame";
import { AddDataEmptyState } from "@/components/telemetry/AddDataWizard";
import { logsHrefForFilters, readLogsFilters, readLogsMode } from "@/components/telemetry/LogScopeBar";
import { LogsBasic } from "@/components/telemetry/LogsBasic";
import { LogsExplorer } from "@/components/telemetry/LogsExplorer";
import { useTelemetryArrival, useTelemetryCollectors } from "@/hooks/api/useTelemetry";
import { cn } from "@/lib/utils";

type Mode = "basic" | "advanced";
const TABS: Array<{ id: Mode; label: string }> = [
  { id: "basic", label: "Basic" },
  { id: "advanced", label: "Advanced" },
];

export default function LogsPage() {
  const collectors = useTelemetryCollectors();
  // read after mount (not through `useSearchParams`, which would force the page behind a
  // Suspense boundary), so the server render and the first client render agree
  const [mode, setMode] = useState<Mode | null>(null);
  // `?service=&node=&source=` — read once. They open as ordinary facet selections in the
  // explorer's "Filter by" panel, and the URL follows whatever is picked there.
  const [initialFilters] = useState(readLogsFilters);
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- one-time hydration from the URL
    setMode(readLogsMode());
  }, []);
  // a Direct OTLP workspace ships logs with no collector row at all, so the second
  // question is needed: 30 days, because "we onboarded last month and it went quiet"
  // is a search result, not an onboarding problem
  const arrival = useTelemetryArrival([], !collectors.isLoading, "now-30d", 0);

  const configured = (collectors.data?.items ?? []).some((c) => c.version > 0);
  const everReceived = arrival.data?.received === true;
  const resolving = !mode || collectors.isLoading || (arrival.isLoading && !configured);

  const switchTo = (next: Mode) => {
    if (next === mode) return;
    // each tab owns its own query params — carrying Basic's `f.severity` into the
    // explorer (or the reverse) would be read as nothing at all
    window.history.replaceState(null, "", next === "advanced" ? "/logs?mode=advanced" : "/logs");
    setMode(next);
  };

  if (resolving) {
    return (
      <div className="flex h-full items-center justify-center">
        <Loader2 className="size-5 animate-spin text-fg-subtle" />
      </div>
    );
  }
  if (!configured && !everReceived) {
    return (
      <div className="flex h-full flex-col overflow-hidden">
        <AddDataEmptyState />
      </div>
    );
  }

  return (
    <div className="flex h-full flex-col overflow-hidden">
      <div className="shrink-0 px-3 pt-3 sm:px-4 sm:pt-4">
        <div role="tablist" aria-label="Logs view" className="inline-flex rounded-md border border-border bg-card p-0.5">
          {TABS.map((tab) => (
            <button
              key={tab.id}
              type="button"
              role="tab"
              aria-selected={mode === tab.id}
              onClick={() => switchTo(tab.id)}
              className={cn(
                "h-7 rounded px-3 text-xs transition-colors",
                mode === tab.id
                  ? "bg-elev-3 font-medium text-foreground shadow-xs"
                  : "text-muted-foreground hover:text-foreground",
              )}
            >
              {tab.label}
            </button>
          ))}
        </div>
      </div>

      {mode === "basic" ? (
        <div className="min-h-0 flex-1 overflow-y-auto">
          <LogsBasic />
        </div>
      ) : (
        // the explorer in window chrome — workspace / telemetry / logs
        <div className="flex min-h-0 flex-1 flex-col overflow-hidden">
          <DiscoverFrame crumbs={["telemetry", "Logs"]}>
            <LogsExplorer
              initialFilters={initialFilters}
              onFiltersChange={(filters) => window.history.replaceState(null, "", logsHrefForFilters(filters))}
            />
          </DiscoverFrame>
        </div>
      )}
    </div>
  );
}
