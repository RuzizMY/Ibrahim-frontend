"use client";

// PLAN_10 Phase 2 — technical evidence on a case: browser reports with console,
// errors, network summary, page/browser metadata and the screenshot.
import { useState } from "react";
import {
  AlertTriangle,
  Camera,
  ChevronDown,
  ChevronRight,
  FileSearch,
  Globe,
  MonitorSmartphone,
  Network,
  Tags,
  Terminal,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { QueryState } from "@/components/api/QueryState";
import type { SupportCaseEvidence } from "@/lib/api/endpoints/support";
import { Button } from "@/components/ui/button";
import { useEvidencePayload, useEvidenceScreenshot, useSupportCaseEvidence } from "@/hooks/api/useSupport";
import { timeAgo } from "./shared";

const CONSOLE_COLOR: Record<string, string> = {
  error: "text-destructive",
  warn: "text-amber-500",
  info: "text-sky-500",
  log: "text-muted-foreground",
};

function Screenshot({ evidence }: { evidence: SupportCaseEvidence }) {
  const shot = useEvidenceScreenshot(evidence.id, evidence.hasScreenshot);
  if (!evidence.hasScreenshot) return null;
  return (
    <div className="space-y-1">
      <p className="flex items-center gap-1.5 text-xs font-medium text-muted-foreground">
        <Camera className="h-3.5 w-3.5" />
        Screenshot
      </p>
      {shot.data?.url ? (
        // signed S3 URL or inline data URL — either way plain <img> is correct here
        // eslint-disable-next-line @next/next/no-img-element
        <img
          src={shot.data.url}
          alt="Reported screenshot"
          className="max-h-96 w-full rounded-md border border-border/60 object-contain"
        />
      ) : (
        <p className="text-xs text-muted-foreground">Loading screenshot…</p>
      )}
    </div>
  );
}

function EvidenceEntry({ evidence }: { evidence: SupportCaseEvidence }) {
  const [open, setOpen] = useState(false);
  // PLAN_10 Phase 8 — a large report lives in object storage and the row carries a
  // bounded excerpt. The excerpt is what renders until someone asks for the rest,
  // so opening a case never drags a multi-megabyte document over the wire.
  const [wantFull, setWantFull] = useState(false);
  const full = useEvidencePayload(evidence.id, Boolean(evidence.spilled) && open && wantFull);
  const payload = (full.data?.payload as SupportCaseEvidence["payload"]) ?? evidence.payload;

  const consoleEntries = payload.console ?? [];
  const errors = payload.errors ?? [];
  const network = payload.network ?? [];
  const page = payload.page ?? {};
  const browser = payload.browser ?? {};
  // whatever the embedder passed to init({ metadata }) — build sha, tenant, plan.
  // Arbitrary keys, so it renders as rows rather than a fixed shape.
  const metadata = Object.entries(payload.metadata ?? {});
  const counts = (evidence.payload as { counts?: { console?: number; errors?: number; network?: number } }).counts;

  return (
    <div className="rounded-lg border border-border/60">
      <button
        className="flex w-full items-center justify-between gap-2 p-3 text-left hover:bg-muted/50"
        onClick={() => setOpen((v) => !v)}
      >
        <div className="flex min-w-0 items-center gap-2">
          {open ? (
            <ChevronDown className="h-4 w-4 shrink-0 text-muted-foreground" />
          ) : (
            <ChevronRight className="h-4 w-4 shrink-0 text-muted-foreground" />
          )}
          <span className="truncate text-sm font-medium">
            {evidence.summary || evidence.kind}
          </span>
        </div>
        <div className="flex shrink-0 items-center gap-2">
          {errors.length > 0 && (
            <Badge variant="outline" className="border-destructive text-destructive">
              {errors.length} errors
            </Badge>
          )}
          <Badge variant="outline" className="border-border/60 text-muted-foreground">
            {evidence.source}
          </Badge>
          <span className="text-xs text-muted-foreground">{timeAgo(evidence.createdAt)}</span>
        </div>
      </button>

      {open && (
        <div className="space-y-4 border-t border-border/60 p-3">
          {(evidence.reporter.name || evidence.reporter.email || evidence.reporter.id) && (
            <p className="text-xs text-muted-foreground">
              Reported by {evidence.reporter.name ?? ""}{" "}
              {evidence.reporter.email ? `<${evidence.reporter.email}>` : ""}
              {/* the SDK's `user.id` is the embedder's own identifier — the only
                  way to line this report up against their user table */}
              {evidence.reporter.id && (
                <span className="ml-1 font-mono">· id {evidence.reporter.id}</span>
              )}
            </p>
          )}

          {evidence.spilled && !full.data && (
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-border/60 bg-muted/30 p-2">
              <p className="text-xs text-muted-foreground">
                Showing an excerpt
                {counts
                  ? ` — the full report has ${counts.console ?? 0} console lines, ${counts.errors ?? 0} errors and ${counts.network ?? 0} requests`
                  : ""}
                .
              </p>
              <Button
                size="sm"
                variant="outline"
                className="h-7"
                disabled={full.isFetching}
                onClick={() => setWantFull(true)}
              >
                {full.isFetching ? "Loading…" : "Load full report"}
              </Button>
            </div>
          )}

          <Screenshot evidence={evidence} />

          {typeof page.url === "string" && (
            <div className="space-y-1">
              <p className="flex items-center gap-1.5 text-xs font-medium text-muted-foreground">
                <Globe className="h-3.5 w-3.5" />
                Page
              </p>
              <div className="rounded-md bg-muted/40 p-2 font-mono text-xs">
                <p className="break-all">{String(page.url)}</p>
                <p className="mt-1 text-muted-foreground">
                  {[page.viewport && `viewport ${page.viewport}`, page.language, page.timezone]
                    .filter(Boolean)
                    .join(" · ")}
                </p>
              </div>
            </div>
          )}

          {typeof browser.userAgent === "string" && (
            <div className="space-y-1">
              <p className="flex items-center gap-1.5 text-xs font-medium text-muted-foreground">
                <MonitorSmartphone className="h-3.5 w-3.5" />
                Browser
              </p>
              <p className="break-all rounded-md bg-muted/40 p-2 font-mono text-xs text-muted-foreground">
                {String(browser.userAgent)}
              </p>
            </div>
          )}

          {metadata.length > 0 && (
            <div className="space-y-1">
              <p className="flex items-center gap-1.5 text-xs font-medium text-muted-foreground">
                <Tags className="h-3.5 w-3.5" />
                Application context
              </p>
              <div className="space-y-0.5 rounded-md bg-muted/40 p-2">
                {metadata.map(([k, v]) => (
                  <div key={k} className="flex items-baseline justify-between gap-3 font-mono text-xs">
                    <span className="shrink-0 text-muted-foreground">{k}</span>
                    <span className="min-w-0 break-all text-right">
                      {typeof v === "string" ? v : JSON.stringify(v)}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          )}

          {errors.length > 0 && (
            <div className="space-y-1">
              <p className="flex items-center gap-1.5 text-xs font-medium text-muted-foreground">
                <AlertTriangle className="h-3.5 w-3.5" />
                JavaScript errors
              </p>
              <div className="max-h-48 space-y-1 overflow-y-auto rounded-md bg-muted/40 p-2">
                {errors.map((e, i) => (
                  <div key={i} className="font-mono text-xs">
                    <span className="text-destructive">{e.message}</span>
                    {e.source && (
                      <span className="text-muted-foreground">
                        {" "}
                        — {e.source}
                        {e.line ? `:${e.line}` : ""}
                      </span>
                    )}
                  </div>
                ))}
              </div>
            </div>
          )}

          {consoleEntries.length > 0 && (
            <div className="space-y-1">
              <p className="flex items-center gap-1.5 text-xs font-medium text-muted-foreground">
                <Terminal className="h-3.5 w-3.5" />
                Console ({consoleEntries.length})
              </p>
              <div className="max-h-48 space-y-0.5 overflow-y-auto rounded-md bg-muted/40 p-2">
                {consoleEntries.map((entry, i) => (
                  <p key={i} className={`break-all font-mono text-xs ${CONSOLE_COLOR[entry.level] ?? ""}`}>
                    <span className="mr-1.5 text-muted-foreground">
                      {new Date(entry.ts).toLocaleTimeString()}
                    </span>
                    {entry.message}
                  </p>
                ))}
              </div>
            </div>
          )}

          {network.length > 0 && (
            <div className="space-y-1">
              <p className="flex items-center gap-1.5 text-xs font-medium text-muted-foreground">
                <Network className="h-3.5 w-3.5" />
                Network ({network.length})
              </p>
              <div className="max-h-48 overflow-y-auto rounded-md bg-muted/40 p-2">
                {network.map((r, i) => (
                  <div key={i} className="flex items-center gap-2 py-0.5 font-mono text-xs">
                    <span
                      className={
                        r.status >= 500
                          ? "text-destructive"
                          : r.status >= 400
                            ? "text-amber-500"
                            : r.status === 0
                              ? "text-destructive"
                              : "text-emerald-500"
                      }
                    >
                      {r.status || "ERR"}
                    </span>
                    <span className="w-12 shrink-0 text-muted-foreground">{r.method}</span>
                    <span className="min-w-0 flex-1 truncate">{r.url}</span>
                    {typeof r.durationMs === "number" && (
                      <span className="shrink-0 text-muted-foreground">{r.durationMs}ms</span>
                    )}
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}

export function EvidenceViewer({ caseId }: { caseId: string }) {
  const evidence = useSupportCaseEvidence(caseId);
  const items = evidence.data?.items ?? [];

  return (
    <Card>
      <CardHeader className="pb-2">
        <CardTitle className="flex items-center gap-2 text-sm">
          <FileSearch className="h-4 w-4" />
          Technical evidence
        </CardTitle>
      </CardHeader>
      <CardContent>
        <QueryState
          isLoading={evidence.isLoading}
          isError={evidence.isError}
          error={evidence.error}
          isEmpty={items.length === 0}
          emptyIcon={FileSearch}
          emptyTitle="No evidence"
          emptyText="Browser reports and attached diagnostics appear here."
          onRetry={() => evidence.refetch()}
        >
          <div className="space-y-2">
            {items.map((e) => (
              <EvidenceEntry key={e.id} evidence={e} />
            ))}
          </div>
        </QueryState>
      </CardContent>
    </Card>
  );
}
