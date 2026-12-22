"use client";

// PLAN_7 T2 — the log explorer, pointed at telemetry we own.
//
// This is a thin shell: `DiscoverView` does the work, and the only thing this adds
// is the telemetry driver, the live-tail toggle and the telemetry document drawer.
// That is the entire point of the driver seam (decision D7) — the query bar, field
// list, filters, sorts, histogram, paging and tabs are inherited, not rebuilt.
//
// Reused by `/logs` and by the node drawer's Logs tab, which passes a `scope`.

import { useMemo, useState, type ReactNode } from "react";
import { BellPlus, Radio } from "lucide-react";

import { DiscoverView } from "@/app/elasticsearch/discover/DiscoverView";
import { ExplainWithAssistant } from "@/components/assistant/ExplainWithAssistant";
import { LogDocDrawer } from "@/components/telemetry/LogDocDrawer";
import { QuerySyntaxHelp } from "@/components/telemetry/QuerySyntaxHelp";
import { useNodeNames } from "@/components/telemetry/LogScopeBar";
import { AlertRuleSheetHost, type AlertTarget } from "@/components/alerts/AlertRuleLauncher";
import { StatusDot } from "@/components/ops";
import { Button } from "@/components/ui/button";
import { useLogTail } from "@/hooks/api/useTelemetry";
import type { TelemetryFilter } from "@/lib/api/endpoints/telemetry";
import { telemetryDiscoverDriver, telemetryScope } from "@/lib/discover-driver";
import type { FilterCond } from "@/lib/query-filter";

export function LogsExplorer({
  scope,
  scopeAnyOf,
  scopeLabel,
  visible = true,
  initialFilters,
  onFiltersChange,
  toolbarLeft,
}: {
  /** pinned filters — e.g. the node drawer's `nodeId`, an app's `appId` */
  scope?: TelemetryFilter[];
  /** a pinned OR, ANDed with `scope` — an app's id OR the services linked to it */
  scopeAnyOf?: TelemetryFilter[][];
  scopeLabel?: string;
  visible?: boolean;
  /** removable filters to open with — `/logs?service=` */
  initialFilters?: FilterCond[];
  onFiltersChange?: (filters: FilterCond[]) => void;
  /** Drawn at the left of the explorer's toolbar in place of the source crumb. */
  toolbarLeft?: ReactNode;
}) {
  const nodeName = useNodeNames();
  const [tailing, setTailing] = useState(false);
  const tail = useLogTail(tailing);
  /** the rule being built from the search on screen */
  const [alertTarget, setAlertTarget] = useState<AlertTarget | null>(null);

  const driver = useMemo(
    () =>
      telemetryDiscoverDriver({
        scope,
        scopeAnyOf,
        scopeLabel,
        liveDocs: tail.docs,
        // the Node facet buckets are ids; the filter keeps the id, the panel shows the name
        facetValueLabel: (field, value) => (field === "nodeId" ? nodeName(value) : value),
        initialFilters,
        onFiltersChange,
        savedViews: true,
        queryHelp: <QuerySyntaxHelp signal="logs" />,
        renderDoc: (doc, ctx) => <LogDocDrawer doc={doc} onAddFilter={ctx.addFilter} />,
        renderToolbar: ({ query }) => (
          <>
            {/* PLAN_7 × alerts — the condition IS this search: the query bar
                text and the structured filters are carried into the rule
                unchanged, pinned scope included, so what fires is what is on
                screen rather than something retyped from memory. */}
            <Button
              variant="outline"
              size="sm"
              className="h-7 text-xs"
              // an alert condition is a flat filter list: carrying an OR scope into
              // it would drop the scope and count the whole workspace instead
              disabled={!!scopeAnyOf?.length}
              title={
                scopeAnyOf?.length
                  ? "Alert rules cannot follow linked services yet — alert from /logs with the service filter"
                  : "Create an alert rule that counts what this search matches"
              }
              onClick={() =>
                setAlertTarget({
                  telemetry: "logs",
                  preset: {
                    q: query.text.trim() || undefined,
                    filters: [...(scope ?? []), ...telemetryScope(query.filters)],
                    label: scopeLabel ? `the ${scopeLabel} log search` : "the search on screen",
                  },
                })
              }
            >
              <BellPlus className="size-3.5" />
              Alert on this search
            </Button>
            {/* PLAN_9 N7 — the log-scoped drawer. It reads the log store itself
                rather than being handed the rows on screen, so it can widen or
                narrow the search while answering. */}
            <ExplainWithAssistant
              scope={{ kind: "log", label: scopeLabel ? `Logs — ${scopeLabel}` : "Log search" }}
              seed="Summarize what these logs are saying"
              label="Ask"
              className="h-7 text-xs"
            />
            <Button
              variant={tailing ? "default" : "outline"}
              size="sm"
              className="h-7 text-xs"
              onClick={() => setTailing((v) => !v)}
              title="Stream new lines as they arrive (sampled)"
            >
              {tailing && tail.connected ? (
                <StatusDot status="ok" />
              ) : (
                <Radio className="size-3.5" />
              )}
              {tailing ? (tail.connected ? "Live" : "Connecting…") : "Live tail"}
            </Button>
          </>
        ),
      }),
    // the driver id is derived from `scope`, so rebuilding it on tail changes keeps
    // the same query keys — only `liveDocs` and the toolbar closure move
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [JSON.stringify(scope), JSON.stringify(scopeAnyOf), scopeLabel, tailing, tail.connected, tail.docs, nodeName],
  );

  return (
    <>
      <DiscoverView driver={driver} visible={visible} toolbarLeft={toolbarLeft} />
      <AlertRuleSheetHost
        target={alertTarget}
        rule={null}
        open={!!alertTarget}
        onOpenChange={(o) => {
          if (!o) setAlertTarget(null);
        }}
      />
    </>
  );
}
