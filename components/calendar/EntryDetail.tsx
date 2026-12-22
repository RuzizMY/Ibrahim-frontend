"use client";

// Detail for one calendar entry, compact enough for a popover beside the card: the
// property list STYLING.md §5.13 describes, then one link to where the entry actually lives — the calendar never edits anything.
import Link from "next/link";
import { format } from "date-fns";
import { ArrowUpRight, X } from "lucide-react";
import type { ReactNode } from "react";
import type { CalendarEntry } from "@/lib/api/endpoints/calendar";
import { Button } from "@/components/ui/button";
import { StatusPill } from "@/components/ops";
import {
  KIND_META,
  caseRef,
  entryHref,
  entryStateWord,
  entryTone,
  formatDuration,
  isOngoing,
} from "./shared";

const when = (iso: string) => format(new Date(iso), "EEE d MMM yyyy, h:mm a");

function Row({ label, children }: { label: string; children: ReactNode }) {
  if (children == null || children === "") return null;
  return (
    <>
      <dt className="text-muted-foreground">{label}</dt>
      <dd className="min-w-0 break-words text-foreground tabular-nums">{children}</dd>
    </>
  );
}

export function EntryDetail({
  entry,
  onClose,
  onDismiss,
}: {
  entry: CalendarEntry;
  /** called when the "Open …" link is followed */
  onClose?: () => void;
  /** when given, a close button sits at the top right (the popover; the right panel has its own) */
  onDismiss?: () => void;
}) {
  const meta = KIND_META[entry.kind];
  const Icon = meta.icon;
  const m = entry.meta;
  const tone = entryTone(entry);
  const ongoing = isOngoing(entry);

  return (
    <div className="flex flex-col gap-4 p-2">
      <div className="flex flex-col gap-1.5">
        <span className="flex items-center gap-1.5 text-xs text-muted-foreground">
          <Icon className="size-3.5" />
          {meta.noun}
          {caseRef(entry) && <span className="tabular-nums">· {caseRef(entry)}</span>}
          {onDismiss && (
            <Button variant="ghost" size="icon-xs" aria-label="Close" className="-my-1 ml-auto" onClick={onDismiss}>
              <X />
            </Button>
          )}
        </span>
        <h2 className="text-base leading-snug font-semibold text-balance">{entry.title}</h2>
        <div>
          <StatusPill status={tone}>{entryStateWord(entry)}</StatusPill>
        </div>
      </div>

      <dl className="grid grid-cols-[6rem_1fr] gap-x-3 gap-y-1.5 text-xs">
        {entry.kind === "case_due" ? (
          <Row label="Due">{when(entry.start)}</Row>
        ) : (
          <Row label={entry.kind === "case" ? "Opened" : "Started"}>{when(entry.start)}</Row>
        )}
        {entry.end && <Row label={entry.kind === "alert" ? "Resolved" : "Finished"}>{when(entry.end)}</Row>}
        {ongoing && <Row label="Ends">{entry.kind === "alert" ? "still firing" : entry.status === "queued" ? "waiting to start" : "still running"}</Row>}
        <Row label="Duration">{formatDuration(entry)}</Row>

        {entry.kind === "deployment" && (
          <>
            <Row label="Application">{m.applicationName ?? m.serviceName}</Row>
            <Row label="Environment">{m.environment}</Row>
            <Row label="Version">{m.version}</Row>
            <Row label="Commit">
              {m.commitSha ? <code className="font-mono text-xs">{String(m.commitSha).slice(0, 7)}</code> : null}
            </Row>
            <Row label="Strategy">{m.strategy}</Row>
            <Row label="Triggered by">{m.trigger}</Row>
            <Row label="Error">{m.error ? <span className="text-error">{m.error}</span> : null}</Row>
          </>
        )}

        {(entry.kind === "case" || entry.kind === "case_due") && (
          <>
            <Row label="Type">{m.type}</Row>
            <Row label="Priority">{m.priority}</Row>
            <Row label="Severity">{m.severity}</Row>
            <Row label="Channel">{m.channel}</Row>
            {entry.kind === "case" && m.resolutionDueAt && (
              <Row label="SLA due">{when(String(m.resolutionDueAt))}</Row>
            )}
            {m.resolvedAt && <Row label="Resolved">{when(String(m.resolvedAt))}</Row>}
          </>
        )}

        {entry.kind === "workflow_run" && (
          <>
            <Row label="Started by">{m.trigger}</Row>
            <Row label="Backfill">{m.backfill ? "yes" : null}</Row>
            <Row label="SLA">{m.slaBreached ? <span className="text-warn">missed</span> : null}</Row>
            <Row label="Error">{m.error ? <span className="text-error">{m.error}</span> : null}</Row>
          </>
        )}

        {entry.kind === "alert" && (
          <>
            <Row label="Severity">{m.severity}</Row>
            <Row label="Value">{m.value != null ? `${m.value} (threshold ${m.threshold})` : null}</Row>
            {m.acknowledgedAt && <Row label="Acknowledged">{when(String(m.acknowledgedAt))}</Row>}
            {m.silencedUntil && <Row label="Silenced until">{when(String(m.silencedUntil))}</Row>}
          </>
        )}
      </dl>

      <Button variant="outline" size="sm" className="self-start" render={<Link href={entryHref(entry)} onClick={onClose} />}>
        Open {meta.noun.toLowerCase()}
        <ArrowUpRight />
      </Button>
    </div>
  );
}
