"use client";

// PLAN_7 T2 — `/logs`. Platform telemetry, not a customer's Elasticsearch:
// `/elasticsearch/discover` keeps pointing at connected sources through the query
// proxy, and this page reads `ibrahim-logs`, which the agent's collectors ship.
//
// T6 adds the front door in front of it. A workspace that has never collected anything
// gets a search bar over an empty index and no way to tell whether that means "nothing
// matched" or "nothing was ever installed" — so before rendering the explorer, ask.

import { useState } from "react";
import { Loader2 } from "lucide-react";

import { DiscoverFrame } from "@/components/query/DiscoverFrame";
import { AddDataEmptyState } from "@/components/telemetry/AddDataWizard";
import { logsHrefForFilters, readLogsFilters } from "@/components/telemetry/LogScopeBar";
import { LogsExplorer } from "@/components/telemetry/LogsExplorer";
import { useTelemetryArrival, useTelemetryCollectors } from "@/hooks/api/useTelemetry";

export default function LogsPage() {
  const collectors = useTelemetryCollectors();
  // `?service=&node=&source=` — read once, not through `useSearchParams`, which would force
  // the page behind a Suspense boundary. They open as ordinary facet selections in the
  // explorer's "Filter by" panel (Service / Node / Source …), the same filter model as
  // Elasticsearch and Mongo Discover, and the URL follows whatever is picked there.
  const [initialFilters] = useState(readLogsFilters);
  // a Direct OTLP workspace ships logs with no collector row at all, so the second
  // question is needed: 30 days, because "we onboarded last month and it went quiet"
  // is a search result, not an onboarding problem
  const arrival = useTelemetryArrival([], !collectors.isLoading, "now-30d", 0);

  const configured = (collectors.data?.items ?? []).some((c) => c.version > 0);
  const everReceived = arrival.data?.received === true;
  const resolving = collectors.isLoading || (arrival.isLoading && !configured);

  return (
    <div className="flex h-full flex-col overflow-hidden">
      {resolving ? (
        <div className="flex h-full items-center justify-center">
          <Loader2 className="size-5 animate-spin text-fg-subtle" />
        </div>
      ) : configured || everReceived ? (
        // the explorer in window chrome — workspace / telemetry / logs
        <DiscoverFrame crumbs={["telemetry", "logs"]}>
          <LogsExplorer
            initialFilters={initialFilters}
            onFiltersChange={(filters) => window.history.replaceState(null, "", logsHrefForFilters(filters))}
          />
        </DiscoverFrame>
      ) : (
        <AddDataEmptyState />
      )}
    </div>
  );
}
