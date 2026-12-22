"use client";

// PLAN_7 T2 — the right-panel view of one log line.
//
// Deliberately not the generic ES document drawer: a telemetry document has a
// known shape (§4), so the identity fields get chips, the parsed fields get a
// table you can filter from, and `attributes` keeps whatever the parser could not
// map. **View Trace** is the whole reason the correlation fields exist.

import { useState } from "react";
import Link from "next/link";
import { Boxes, Container, Filter, GitBranch, Layers, ListTree, Server, Tag } from "lucide-react";

import { StatusPill, type Status } from "@/components/ops";
import { Button } from "@/components/ui/button";
import { JsonViewer } from "@/components/ui/json-viewer";
import { Separator } from "@/components/ui/separator";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { useApplications } from "@/hooks/api/useApplications";
import type { DiscoverDoc } from "@/lib/discover-driver";
import { newFilter, type FilterCond } from "@/lib/query-filter";
import { SurroundingLines, contextFieldsOf } from "./SurroundingLines";

/** Severity → the shipped status colours. FATAL reads as destructive, like an outage. */
export function severityClass(severity: unknown): string {
  switch (String(severity)) {
    case "FATAL":
    case "ERROR":
      return "border-destructive text-destructive";
    case "WARN":
      return "border-warn text-warn";
    case "DEBUG":
    case "TRACE":
      return "border-border/60 text-muted-foreground";
    default:
      return "border-ok text-ok";
  }
}

/** Severity → a StatusPill tone for the drawer header (the frame look's chip). */
export function severityTone(severity: unknown): Status {
  switch (String(severity)) {
    case "FATAL":
    case "ERROR":
      return "error";
    case "WARN":
      return "warn";
    case "DEBUG":
    case "TRACE":
      return "neutral";
    default:
      return "info";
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

  const [around, setAround] = useState(false);
  const canSurround = contextFieldsOf(source).length > 0 && !!str(source["@timestamp"]);

  const filterFor = (field: string, value: unknown) => {
    if (!onAddFilter) return;
    onAddFilter({ ...newFilter(field, "eq"), value: str(value) });
  };

  return (
    <div className="flex h-full flex-col p-4">
      <div className="shrink-0 space-y-3">
        <div className="flex items-center gap-2">
          <StatusPill status={severityTone(source.severity)}>
            {str(source.severity) || "INFO"}
          </StatusPill>
          <span className="truncate text-[11px] tabular-nums text-fg-subtle">
            {str(source["@timestamp"])}
          </span>
          {source.late === true && (
            <StatusPill status="warn" title="Timestamp was far from ingest time">
              late
            </StatusPill>
          )}
        </div>

        <p className="max-h-40 overflow-auto whitespace-pre-wrap break-words rounded-md bg-elev-2 p-3 font-mono text-xs leading-5 text-foreground">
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
                className="inline-flex items-center gap-1 rounded-md border border-border bg-elev-2 px-2 py-0.5 tabular-nums text-[11px] text-muted-foreground transition-colors hover:bg-elev-3 hover:text-foreground"
              >
                <Icon className="size-3 text-fg-subtle" />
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
              className="inline-flex min-w-0 items-center gap-1 rounded-md border border-border bg-elev-2 px-2 py-0.5 text-[11px] text-muted-foreground transition-colors hover:bg-elev-3 hover:text-foreground"
            >
              <Layers className="size-3 shrink-0 text-fg-subtle" />
              <span className="truncate">{app?.name ?? appId}</span>
            </button>
            <Link
              href={`/apps/${appId}/logs?mode=runtime`}
              className="shrink-0 text-[11px] text-fg-subtle underline underline-offset-2 transition-colors hover:text-foreground"
            >
              Open app
            </Link>
          </div>
        )}

        {/* the payoff of carrying trace_id on every log line (§4 correlation) */}
        {(traceId || canSurround) && (
          <div className="flex gap-2">
            {canSurround && (
              <Button variant="outline" size="sm" className="flex-1" onClick={() => setAround(true)}>
                <ListTree className="size-3.5" />
                Surrounding lines
              </Button>
            )}
            {traceId && (
              <Link href={`/traces/${traceId}`} className="flex-1">
                <Button variant="default" size="sm" className="w-full">
                  <GitBranch className="size-3.5" />
                  View Trace
                </Button>
              </Link>
            )}
          </div>
        )}
        {canSurround && <SurroundingLines anchor={{ id: doc.id, source }} open={around} onOpenChange={setAround} />}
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
              <p className="mb-1.5 mt-4 tabular-nums text-[11px] font-medium text-fg-subtle">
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
    return <p className="text-[13px] text-muted-foreground">Nothing here.</p>;
  }
  return (
    <div className="divide-y divide-border overflow-hidden rounded-md border border-border bg-elev-2">
      {entries.map(([field, value]) => (
        <div
          key={field}
          className={`group grid items-center gap-2 px-2 py-1.5 transition-colors hover:bg-elev-3 ${
            onFilter ? "grid-cols-[minmax(0,1fr)_minmax(0,1.4fr)_auto]" : "grid-cols-[minmax(0,1fr)_minmax(0,1.4fr)]"
          }`}
        >
          <span className="truncate tabular-nums text-[11px] text-fg-subtle" title={field}>
            {field}
          </span>
          <span className="truncate tabular-nums text-xs text-foreground" title={str(value)}>
            {str(value)}
          </span>
          {onFilter ? (
            <Button
              variant="ghost"
              size="icon-xs"
              onClick={() => onFilter(field, value)}
              title={`Filter by ${field}`}
              aria-label={`Filter by ${field}`}
              className="text-fg-subtle opacity-0 transition-opacity group-hover:opacity-100 focus-visible:opacity-100 hover:text-foreground"
            >
              <Filter className="size-3" />
            </Button>
          ) : null}
        </div>
      ))}
    </div>
  );
}
