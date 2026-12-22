"use client";

// "Surrounding lines" — the lines written just before and just after one log line by
// the same pod, container, host or service, in time order, with the line itself
// marked. It is the first thing anybody does with an error line: what happened right
// before it. Two ordinary searches through the telemetry query guard (newest-first up
// to the line, oldest-first from it), an hour either side, merged and de-duplicated.

import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { ChevronDown, ChevronUp, Loader2 } from "lucide-react";

import { StatusPill } from "@/components/ops";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { useLogSearch } from "@/hooks/api/useTelemetry";
import type { LogHit } from "@/lib/api/endpoints/telemetry";
import { cn } from "@/lib/utils";
import { severityTone } from "./LogDocDrawer";

/** What "the same place" can mean, narrowest first. Only those the line carries are offered. */
const CONTEXTS: Array<{ field: string; label: string }> = [
  { field: "k8s.pod.name", label: "Same pod" },
  { field: "container.name", label: "Same container" },
  { field: "sourceId", label: "Same source" },
  { field: "host.name", label: "Same host" },
  { field: "service.name", label: "Same service" },
];

const WINDOW_MS = 60 * 60 * 1000;
const STEP = 25;
const MAX = 200;

const str = (v: unknown): string => (v === null || v === undefined ? "" : typeof v === "object" ? JSON.stringify(v) : String(v));

const timeFmt = new Intl.DateTimeFormat(undefined, {
  hour: "2-digit",
  minute: "2-digit",
  second: "2-digit",
  fractionalSecondDigits: 3,
  hour12: false,
});

export function contextFieldsOf(source: Record<string, unknown>) {
  return CONTEXTS.filter((c) => str(source[c.field]));
}

export function SurroundingLines({
  anchor,
  open,
  onOpenChange,
}: {
  anchor: { id: string; source: Record<string, unknown> };
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const contexts = contextFieldsOf(anchor.source);
  const [field, setField] = useState(contexts[0]?.field ?? "");
  const [before, setBefore] = useState(STEP);
  const [after, setAfter] = useState(STEP);
  const ts = str(anchor.source["@timestamp"]);
  const at = Date.parse(ts);
  const value = str(anchor.source[field]);
  const ok = open && !!field && !Number.isNaN(at);
  const filters = [{ field, op: "eq" as const, value }];

  const earlier = useLogSearch(
    {
      filters,
      from: new Date(at - WINDOW_MS).toISOString(),
      to: ts,
      sorts: [{ field: "@timestamp", direction: "desc" }],
      limit: before + 1,
    },
    ok,
    { keepPrevious: true },
  );
  const later = useLogSearch(
    {
      filters,
      from: ts,
      to: new Date(at + WINDOW_MS).toISOString(),
      sorts: [{ field: "@timestamp", direction: "asc" }],
      limit: after + 1,
    },
    ok,
    { keepPrevious: true },
  );

  // earlier arrives newest-first; flip it, then append later, dropping repeats (lines
  // at exactly the anchor's timestamp come back from both searches)
  const lines = useMemo(() => {
    const seen = new Set<string>();
    const out: LogHit[] = [];
    for (const h of [...(earlier.data?.items ?? [])].reverse().concat(later.data?.items ?? [])) {
      if (seen.has(h.id)) continue;
      seen.add(h.id);
      out.push(h);
    }
    return out;
  }, [earlier.data, later.data]);

  const anchorRef = useRef<HTMLDivElement>(null);
  const landed = useRef(false);
  useEffect(() => {
    if (!open) landed.current = false;
  }, [open]);
  useEffect(() => {
    // centre on the line once per opening / context switch, not on every "load more"
    if (landed.current || !anchorRef.current) return;
    anchorRef.current.scrollIntoView({ block: "center" });
    landed.current = true;
  }, [lines]);

  const moreEarlier = (earlier.data?.items.length ?? 0) > before && before < MAX;
  const moreLater = (later.data?.items.length ?? 0) > after && after < MAX;
  const loading = earlier.isLoading || later.isLoading;

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="flex max-h-[85vh] flex-col gap-3 sm:max-w-5xl">
        <DialogHeader>
          <DialogTitle>Surrounding lines</DialogTitle>
        </DialogHeader>

        <div className="flex flex-wrap items-center gap-1.5">
          {contexts.map((c) => (
            <button
              key={c.field}
              type="button"
              onClick={() => {
                setField(c.field);
                setBefore(STEP);
                setAfter(STEP);
                landed.current = false;
              }}
              className={cn(
                "h-7 rounded-md border px-2.5 text-xs transition-colors",
                field === c.field
                  ? "border-border-strong bg-elev-3 font-medium text-foreground"
                  : "border-border text-muted-foreground hover:text-foreground",
              )}
            >
              {c.label}
              <span className="ml-1.5 text-fg-subtle">{str(anchor.source[c.field])}</span>
            </button>
          ))}
          <span className="ml-auto text-[11px] text-fg-subtle">within an hour either side</span>
        </div>

        <div className="min-h-0 flex-1 overflow-y-auto rounded-md border border-border bg-elev-2 show-scrollbar">
          {!field ? (
            <p className="p-4 text-sm text-muted-foreground">
              This line names no pod, container, host or service, so there is nothing to group it with.
            </p>
          ) : loading ? (
            <div className="flex h-40 items-center justify-center">
              <Loader2 className="size-4 animate-spin text-fg-subtle" />
            </div>
          ) : earlier.isError || later.isError ? (
            <p className="p-4 text-sm text-error">
              {((earlier.error ?? later.error) as Error)?.message ?? "Could not load the surrounding lines"}
            </p>
          ) : (
            <>
              {moreEarlier && (
                <LoadMore onClick={() => setBefore((n) => Math.min(MAX, n + STEP))} fetching={earlier.isFetching}>
                  <ChevronUp className="size-3.5" />
                  Earlier lines
                </LoadMore>
              )}
              {lines.map((h) => {
                const s = h.source;
                const isAnchor = h.id === anchor.id;
                const sev = str(s.severity) || "INFO";
                return (
                  <div
                    key={h.id}
                    ref={isAnchor ? anchorRef : undefined}
                    className={cn(
                      "grid grid-cols-[96px_64px_minmax(0,1fr)] items-start gap-3 border-b border-border px-3 py-1 last:border-0",
                      isAnchor && "bg-warn/10 ring-1 ring-inset ring-warn/30",
                    )}
                  >
                    <span className="pt-0.5 font-mono text-[11px] tabular-nums text-fg-subtle">
                      {timeFmt.format(new Date(str(s["@timestamp"])))}
                    </span>
                    <StatusPill status={severityTone(sev)} className="w-[60px] justify-center">
                      {sev.charAt(0) + sev.slice(1).toLowerCase()}
                    </StatusPill>
                    <span className="whitespace-pre-wrap break-all font-mono text-xs leading-5 text-foreground">
                      {str(s.body) || "—"}
                    </span>
                  </div>
                );
              })}
              {moreLater && (
                <LoadMore onClick={() => setAfter((n) => Math.min(MAX, n + STEP))} fetching={later.isFetching}>
                  <ChevronDown className="size-3.5" />
                  Later lines
                </LoadMore>
              )}
            </>
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}

function LoadMore({ onClick, fetching, children }: { onClick: () => void; fetching: boolean; children: ReactNode }) {
  return (
    <div className="flex justify-center border-b border-border py-1.5 last:border-0 last:border-t">
      <Button variant="ghost" size="sm" className="h-7 text-xs" onClick={onClick} disabled={fetching}>
        {fetching ? <Loader2 className="size-3.5 animate-spin" /> : children}
      </Button>
    </div>
  );
}
