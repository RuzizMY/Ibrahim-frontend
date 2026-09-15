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

import { AddDataEmptyState } from "@/components/telemetry/AddDataWizard";
import {
  LogScopeBar,
  logScopeFor,
  logsHref,
  readLogsSelection,
  useNodeNames,
  type LogScopeSelection,
} from "@/components/telemetry/LogScopeBar";
import { LogsExplorer } from "@/components/telemetry/LogsExplorer";
import { useTelemetryArrival, useTelemetryCollectors } from "@/hooks/api/useTelemetry";

export default function LogsPage() {
  const collectors = useTelemetryCollectors();
  // `?node=&source=` — read once, not through `useSearchParams`, which would force the
  // page behind a Suspense boundary. The first render is the spinner either way.
  const [selection, setSelectionState] = useState<LogScopeSelection>(readLogsSelection);
  const setSelection = (next: LogScopeSelection) => {
    setSelectionState(next);
    window.history.replaceState(null, "", logsHref(next));
  };
  const nodeName = useNodeNames();
  const { scope, scopeLabel } = logScopeFor(selection, nodeName);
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
          <Loader2 className="h-5 w-5 animate-spin text-muted-foreground" />
        </div>
      ) : configured || everReceived ? (
        <>
          <LogScopeBar value={selection} onChange={setSelection} nodeName={nodeName} />
          <div className="min-h-0 flex-1 overflow-hidden">
            <LogsExplorer scope={scope} scopeLabel={scopeLabel} />
          </div>
        </>
      ) : (
        <AddDataEmptyState />
      )}
    </div>
  );
}
