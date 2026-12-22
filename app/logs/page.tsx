"use client";

// PLAN_7 T2 — `/logs`. Platform telemetry, not a customer's Elasticsearch:
// `/elasticsearch/discover` keeps pointing at connected sources through the query
// proxy, and this page reads `ibrahim-logs`, which the agent's collectors ship.
//
// Three tabs over the same store: **Basic** (the default — event volume and a paged
// table), **Review** (the newest warning or error per service, marked reviewed by
// hand, `?mode=review`) and **Advanced** (the Discover-style query explorer,
// `?mode=advanced`). Each keeps its own URL state, so switching starts the other tab
// from its defaults rather than translating one filter model into the other.
//
// T6 adds the front door in front of both. A workspace that has never collected anything
// gets a search bar over an empty index and no way to tell whether that means "nothing
// matched" or "nothing was ever installed" — so before rendering either tab, ask.

import { useEffect, useState } from "react";
import { Loader2 } from "lucide-react";

import { AddDataEmptyState } from "@/components/telemetry/AddDataWizard";
import { logsHrefForFilters, readLogsFilters, readLogsMode } from "@/components/telemetry/LogScopeBar";
import { DEFAULT_REVIEW_WINDOW, LogsBasic, LogsReview, useReviewQueue } from "@/components/telemetry/LogsBasic";
import { LogsExplorer } from "@/components/telemetry/LogsExplorer";
import { useTelemetryArrival, useTelemetryCollectors } from "@/hooks/api/useTelemetry";
import type { TimeRangeValue } from "@/lib/time-range";
import { cn } from "@/lib/utils";

type Mode = "basic" | "review" | "advanced";
const TABS: Array<{ id: Mode; label: string }> = [
  { id: "basic", label: "Basic" },
  { id: "review", label: "Review" },
  { id: "advanced", label: "Advanced" },
];
const MODE_HREF: Record<Mode, string> = { basic: "/logs", review: "/logs?mode=review", advanced: "/logs?mode=advanced" };

export default function LogsPage() {
  const collectors = useTelemetryCollectors();
  // read after mount (not through `useSearchParams`, which would force the page behind a
  // Suspense boundary), so the server render and the first client render agree
  const [mode, setMode] = useState<Mode | null>(null);
  // `?service=&node=&source=` — read once. They open as ordinary facet selections in the
  // explorer's "Filter by" panel, and the URL follows whatever is picked there.
  const [initialFilters] = useState(readLogsFilters);
  // Review's window lives here so the tab label counts the same window the tab shows
  const [reviewWindow, setReviewWindow] = useState<TimeRangeValue>(DEFAULT_REVIEW_WINDOW);
  const review = useReviewQueue(reviewWindow);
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
    window.history.replaceState(null, "", MODE_HREF[next]);
    setMode(next);
  };
  // a service on a Review card opens Basic filtered to it (Basic reads its filters from the URL)
  const openInLogs = (field: string, value: string) => {
    window.history.replaceState(null, "", `/logs?${new URLSearchParams({ [`f.${field}`]: value })}`);
    setMode("basic");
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

  const tabs = (
    <div role="tablist" aria-label="Logs view" className="inline-flex shrink-0 rounded-md border border-border bg-card p-0.5">
      {TABS.map((tab) => (
        <button
          key={tab.id}
          type="button"
          role="tab"
          aria-selected={mode === tab.id}
          onClick={() => switchTo(tab.id)}
          className={cn(
            "h-7 rounded px-3 text-xs transition-colors",
            mode === tab.id ? "bg-elev-3 font-medium text-foreground shadow-xs" : "text-muted-foreground hover:text-foreground",
          )}
        >
          {tab.label}
          {tab.id === "review" && review.cards.length > 0 && (
            <span className="ml-1.5 rounded-sm bg-warn/15 px-1 text-[11px] tabular-nums text-warn">{review.cards.length}</span>
          )}
        </button>
      ))}
    </div>
  );

  // Advanced is a desktop-app layout: no window chrome, no title, no source crumb —
  // the view switcher sits in the explorer's own toolbar beside the range, Alert,
  // Ask, Live tail and Refresh, so the rows go to the query and the results.
  if (mode === "advanced") {
    return (
      <div className="flex h-full min-h-0 flex-col overflow-hidden">
        <LogsExplorer
          initialFilters={initialFilters}
          onFiltersChange={(filters) => window.history.replaceState(null, "", logsHrefForFilters(filters))}
          toolbarLeft={tabs}
        />
      </div>
    );
  }

  return (
    <div className="flex h-full flex-col overflow-hidden">
      <div className="shrink-0 px-3 pt-3 sm:px-4 sm:pt-4">{tabs}</div>
      <div className="min-h-0 flex-1 overflow-y-auto">
        {mode === "review" ? (
          <LogsReview window={reviewWindow} queue={review} onWindow={setReviewWindow} onOpenInLogs={openInLogs} />
        ) : (
          <LogsBasic />
        )}
      </div>
    </div>
  );
}
