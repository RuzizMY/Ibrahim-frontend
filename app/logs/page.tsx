"use client";

// PLAN_7 T2 — `/logs`. Platform telemetry, not a customer's Elasticsearch:
// `/elasticsearch/discover` keeps pointing at connected sources through the query
// proxy, and this page reads `ibrahim-logs`, which the agent's collectors ship.
//
// T6 adds the front door in front of it. A workspace that has never collected anything
// gets a search bar over an empty index and no way to tell whether that means "nothing
// matched" or "nothing was ever installed" — so before rendering the explorer, ask.

import { Loader2 } from "lucide-react";

import { AddDataEmptyState } from "@/components/telemetry/AddDataWizard";
import { LogsExplorer } from "@/components/telemetry/LogsExplorer";
import { useTelemetryArrival, useTelemetryCollectors } from "@/hooks/api/useTelemetry";

export default function LogsPage() {
  const collectors = useTelemetryCollectors();
  // a Direct OTLP workspace ships logs with no collector row at all, so the second
  // question is needed: 30 days, because "we onboarded last month and it went quiet"
  // is a search result, not an onboarding problem
  const arrival = useTelemetryArrival([], !collectors.isLoading, "now-30d", 0);

  const configured = (collectors.data?.items ?? []).some((c) => c.version > 0);
  const everReceived = (arrival.data?.total ?? 0) > 0;
  const resolving = collectors.isLoading || (arrival.isLoading && !configured);

  return (
    <div className="flex h-full flex-col overflow-hidden bg-background">
      {resolving ? (
        <div className="flex h-full items-center justify-center">
          <Loader2 className="h-5 w-5 animate-spin text-muted-foreground" />
        </div>
      ) : configured || everReceived ? (
        <LogsExplorer />
      ) : (
        <AddDataEmptyState />
      )}
    </div>
  );
}
