"use client";

// PLAN_7 T2 — the right-panel view of one log line.
//
// Deliberately not the generic ES document drawer: a telemetry document has a
// known shape (§4), so the identity fields get chips, the parsed fields get a
// table you can filter from, and `attributes` keeps whatever the parser could not
// map. **View Trace** is the whole reason the correlation fields exist.

import Link from "next/link";
import { Boxes, Container, GitBranch, Layers, Server, Tag } from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { JsonViewer } from "@/components/ui/json-viewer";
import { Separator } from "@/components/ui/separator";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { useApplications } from "@/hooks/api/useApplications";
import type { DiscoverDoc } from "@/lib/discover-driver";
import { newFilter, type FilterCond } from "@/lib/query-filter";

/** Severity → the shipped status colours. FATAL reads as destructive, like an outage. */
export function severityClass(severity: unknown): string {
  switch (String(severity)) {
    case "FATAL":
    case "ERROR":
      return "border-destructive text-destructive";
    case "WARN":
      return "border-amber-500 text-amber-500";
    case "DEBUG":
    case "TRACE":
      return "border-border/60 text-muted-foreground";
    default:
      return "border-emerald-500 text-emerald-500";
  }
}

/** The §4 identity block, in the order an operator narrows down: what → where → which. */
const CHIPS: Array<{ field: string; icon: typeof Server; label: string }> = [
  { field: "service.name", icon: Tag, label: "service" },
  { field: "host.name", icon: Server, label: "host" },
  { field: "container.name", icon: Container, label: "container" },
  { field: "k8s.namespace.name", icon: Boxes, label: "namespace" },
  { field: "k8s.pod.name", icon: Boxes, label: "pod" },
];

/** Fields shown as a table above `attributes` — everything the §4 contract promises. */
const PARSED_FIELDS = [
  "@timestamp",
  "severity",
  "source",
  "sourceId",
  "sourcePath",
  "environment",
  "service.version",
  "container.image",
  "k8s.cluster.name",
  "k8s.container.name",
  "nodeId",
  "appId",
  "trace_id",
  "span_id",
  "late",
];

const str = (v: unknown): string =>
  v === null || v === undefined ? "" : typeof v === "object" ? JSON.stringify(v) : String(v);

export function LogDocDrawer({
  doc,
  onAddFilter,
}: {
  doc: DiscoverDoc;
  /** absent = a read-only drawer (the trace page reuses this without a query bar) */
  onAddFilter?: (filter: FilterCond) => void;
}) {
  const source = doc.source;
  const traceId = str(source.trace_id);
  const attributes = (source.attributes ?? {}) as Record<string, unknown>;
  // `appId` is a uuid on the document and a NAME to a human. The list is already
  // cached by the apps screens, so resolving it here costs nothing and turns the
  // correlation the deploy path stamped on into a link back to the application.
  const appId = str(source.appId);
  const apps = useApplications();
  const app = appId ? apps.data?.items.find((item) => item.id === appId) : undefined;

  const filterFor = (field: string, value: unknown) => {
    if (!onAddFilter) return;
    onAddFilter({ ...newFilter(field, "eq"), value: str(value) });
  };

  return (
    <div className="flex h-full flex-col p-4">
      <div className="shrink-0 space-y-3">
        <div className="flex items-center gap-2">
          <Badge variant="outline" className={severityClass(source.severity)}>
            {str(source.severity) || "INFO"}
          </Badge>
          <span className="font-mono text-xs text-muted-foreground">{str(source["@timestamp"])}</span>
          {source.late === true && (
            <Badge variant="outline" className="border-amber-500 text-amber-500" title="Timestamp was far from ingest time">
              late
            </Badge>
          )}
        </div>

        <p className="max-h-40 overflow-auto whitespace-pre-wrap break-words rounded-md border border-border/60 bg-muted/50 p-2 font-mono text-xs">
          {str(source.body)}
        </p>

        <div className="flex flex-wrap gap-1.5">
          {CHIPS.filter((c) => str(source[c.field])).map((chip) => {
            const Icon = chip.icon;
            const value = str(source[chip.field]);
            return (
              <button
                key={chip.field}
                type="button"
                onClick={() => filterFor(chip.field, value)}
                title={onAddFilter ? `Filter by ${chip.field}` : chip.field}
                className="inline-flex items-center gap-1 rounded-md border border-border/60 bg-muted/40 px-2 py-0.5 font-mono text-[11px] hover:border-primary hover:text-primary"
              >
                <Icon className="h-3 w-3 text-muted-foreground" />
                {value}
              </button>
            );
          })}
        </div>

        {/* the PLAN_6 seam: this line came out of an application we deploy */}
        {appId && (
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => filterFor("appId", appId)}
              title={onAddFilter ? "Filter by appId" : "appId"}
              className="inline-flex min-w-0 items-center gap-1 rounded-md border border-border/60 bg-muted/40 px-2 py-0.5 text-[11px] hover:border-primary hover:text-primary"
            >
              <Layers className="h-3 w-3 shrink-0 text-muted-foreground" />
              <span className="truncate">{app?.name ?? appId}</span>
            </button>
            <Link
              href={`/apps/${appId}/logs?mode=runtime`}
              className="shrink-0 text-[11px] text-muted-foreground underline hover:text-foreground"
            >
              Open app
            </Link>
          </div>
        )}

        {/* the payoff of carrying trace_id on every log line (§4 correlation) */}
        {traceId && (
          <Link href={`/traces/${traceId}`} className="block">
            <Button variant="default" size="sm" className="w-full">
              <GitBranch className="mr-1.5 h-3.5 w-3.5" />
              View Trace
            </Button>
          </Link>
        )}
      </div>

      <Separator className="my-3 shrink-0" />

      <Tabs defaultValue="parsed" className="flex min-h-0 flex-1 flex-col">
        <TabsList className="h-8 shrink-0 bg-transparent p-0">
          <TabsTrigger value="parsed" className="h-8 rounded-md px-3 text-xs">
            Parsed
          </TabsTrigger>
          <TabsTrigger value="raw" className="h-8 rounded-md px-3 text-xs">
            Raw JSON
          </TabsTrigger>
        </TabsList>

        <TabsContent value="parsed" className="mt-3 min-h-0 flex-1 overflow-y-auto">
          <FieldTable
            entries={PARSED_FIELDS.filter((f) => str(source[f]) !== "").map((f) => [f, source[f]])}
            onFilter={onAddFilter ? filterFor : undefined}
          />
          {Object.keys(attributes).length > 0 && (
            <>
              <p className="mb-1 mt-4 text-[11px] uppercase tracking-wide text-muted-foreground">
                Attributes
              </p>
              <FieldTable
                entries={Object.entries(attributes).map(([k, v]) => [`attributes.${k}`, v])}
                onFilter={onAddFilter ? filterFor : undefined}
              />
            </>
          )}
        </TabsContent>

        <TabsContent value="raw" className="mt-3 min-h-0 flex-1 overflow-y-auto">
          <JsonViewer data={source} />
        </TabsContent>
      </Tabs>
    </div>
  );
}

function FieldTable({
  entries,
  onFilter,
}: {
  entries: Array<[string, unknown]>;
  onFilter?: (field: string, value: unknown) => void;
}) {
  if (entries.length === 0) {
    return <p className="text-xs text-muted-foreground">Nothing here.</p>;
  }
  return (
    <div className="divide-y divide-border/60 rounded-md border border-border/60">
      {entries.map(([field, value]) => (
        <div key={field} className="grid grid-cols-[minmax(0,1fr)_minmax(0,1.4fr)] gap-2 px-2 py-1.5">
          <span className="truncate font-mono text-[11px] text-muted-foreground" title={field}>
            {field}
          </span>
          <button
            type="button"
            disabled={!onFilter}
            onClick={() => onFilter?.(field, value)}
            title={onFilter ? `Filter by ${field}` : undefined}
            className="truncate text-left font-mono text-[11px] enabled:hover:text-primary"
          >
            {str(value)}
          </button>
        </div>
      ))}
    </div>
  );
}
