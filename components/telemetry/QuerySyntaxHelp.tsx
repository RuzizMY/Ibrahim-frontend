"use client";

// docs/CLICKHOUSE.md §5.1 — the "?" beside the platform telemetry query bar. Lists what IQL
// accepts, and what it refuses, so a refusal is never the first time somebody learns the rules.

import { CircleHelp } from "lucide-react";

import { DropdownMenu, DropdownMenuContent, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";

export type QuerySignal = "logs" | "traces" | "events";

const TEXT_FIELDS: Record<QuerySignal, string> = {
  logs: "the log message (body)",
  traces: "span names and status messages",
  events: "kind, resource type, resource id and actor",
};

const EXAMPLES: Record<QuerySignal, Array<[string, string]>> = {
  logs: [
    ["connection refused", "every word appears in the message"],
    ['"connection refused"', "the exact phrase"],
    ["service.name:payments", "a field equals a value"],
    ["service.name:(payments OR billing)", "any of several values"],
    ["service.name:pay*", "starts with"],
    ["body:*timeout*", "contains — slower, not indexed"],
    ["attributes.http.status_code:>=500", "comparison"],
    ["_exists_:attributes.user_id", "the field is present"],
    ["severity:error AND NOT host.name:web-1", "AND · OR · NOT · -x · ( )"],
  ],
  traces: [
    ["checkout", "the word appears in a span name or status message"],
    ["durationMs:>500", "comparison"],
    ["durationMs:[100 TO 500]", "range, inclusive ({ } excludes the ends)"],
    ["status:error AND kind:server", "AND · OR · NOT · -x · ( )"],
    ["attributes.http.route:/api/*", "starts with"],
    ["trace_id:4bf92f*", "an id by prefix (ids take no leading *)"],
  ],
  events: [
    ["kind:node.*", "starts with"],
    ['kind:"alert.incident_failed"', "an exact value"],
    ["resourceType:node AND NOT actor:system", "AND · OR · NOT · -x · ( )"],
    ["payload.reason:*disk*", "contains — slower, not indexed"],
    ["_exists_:payload.version", "the field is present"],
  ],
};

/** `compact` matches an h-8 toolbar (`/traces`); the default matches DiscoverView's h-10 bar. */
export function QuerySyntaxHelp({ signal, compact = false }: { signal: QuerySignal; compact?: boolean }) {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        className={`inline-flex ${compact ? "size-8" : "size-10"} shrink-0 items-center justify-center rounded-md border border-border bg-elev-2 text-fg-subtle outline-none transition-colors hover:bg-elev-3 hover:text-foreground focus-visible:ring-1 focus-visible:ring-ring`}
        title="Query syntax"
        aria-label="Query syntax"
      >
        <CircleHelp className="size-4" />
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-[26rem] max-w-[calc(100vw-2rem)] p-3">
        <div className="space-y-3 text-xs">
          <p className="text-muted-foreground">
            Words without a field search {TEXT_FIELDS[signal]}. Words side by side must all match.
          </p>
          <dl className="grid grid-cols-[minmax(0,1fr)_minmax(0,1fr)] gap-x-3 gap-y-1.5">
            {EXAMPLES[signal].map(([q, meaning]) => (
              <div key={q} className="contents">
                <dt>
                  <code className="break-all font-mono text-[11px] text-foreground">{q}</code>
                </dt>
                <dd className="text-muted-foreground">{meaning}</dd>
              </div>
            ))}
          </dl>
          <p className="border-t border-border pt-2 text-muted-foreground">
            Not supported: fuzzy (<code className="font-mono">~</code>), regular expressions (
            <code className="font-mono">/…/</code>), boosts (<code className="font-mono">^</code>), a{" "}
            <code className="font-mono">?</code> or mid-word <code className="font-mono">*</code>. Results are always
            sorted by time. Quote a value that contains spaces or <code className="font-mono">: ( ) &quot;</code>.
          </p>
        </div>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
