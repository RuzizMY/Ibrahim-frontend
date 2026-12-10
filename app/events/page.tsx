"use client";

// DATADOG_IMPLT_2 O7 — `/events`. What the platform recorded: alert firings, deployments,
// audit entries and the agent lifecycle (`node.agent_connected`, `node.host_reboot`, …),
// all from `ibrahim-events`. The same explorer as `/logs` with an events driver (PLAN_7 D7 —
// a driver, not a fork); a time range is always set, because the plane refuses to scan all
// of history.

import { useMemo } from "react";

import { DiscoverView } from "@/app/elasticsearch/discover/DiscoverView";
import { DiscoverFrame } from "@/components/query/DiscoverFrame";
import { QuerySyntaxHelp } from "@/components/telemetry/QuerySyntaxHelp";
import { eventsDiscoverDriver } from "@/lib/discover-driver";

export default function EventsPage() {
  const driver = useMemo(() => eventsDiscoverDriver({ queryHelp: <QuerySyntaxHelp signal="events" /> }), []);
  return (
    <div className="flex h-full flex-col overflow-hidden">
      {/* the explorer in window chrome — workspace / telemetry / events */}
      <DiscoverFrame crumbs={["telemetry", "Events"]}>
        <DiscoverView driver={driver} visible />
      </DiscoverFrame>
    </div>
  );
}
