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
import { QueryState } from "@/components/api/QueryState";
import type { SupportCaseEvidence } from "@/lib/api/endpoints/support";
import { Button } from "@/components/ui/button";
import { useEvidencePayload, useEvidenceScreenshot, useSupportCaseEvidence } from "@/hooks/api/useSupport";
import { Frame, Meta, Pill, StatusPill } from "@/components/ops";
import { timeAgo, useWorkspaceSlug } from "./shared";

/** Section label above a block of raw evidence. */
const SECTION = "flex items-center gap-1.5 text-[11px] text-fg-subtle [&_svg]:size-3.5";
/** Raw captured data — real machine output, so mono on a nested surface. */
/** Evidence surface for UI data (URL, user agent, context, requests). */
const BOX = "rounded-md border border-border bg-card p-2 text-xs tabular-nums";
/** Same surface for raw log text (JS errors, console lines) — code, so mono. */
const RAW = `${BOX} font-mono`;

const CONSOLE_COLOR: Record<string, string> = {
  error: "text-error",
  warn: "text-warn",
  info: "text-info",
  log: "text-muted-foreground",
};

function Screenshot({ evidence }: { evidence: SupportCaseEvidence }) {
  const shot = useEvidenceScreenshot(evidence.id, evidence.hasScreenshot);
  if (!evidence.hasScreenshot) return null;
  return (
    <div className="space-y-1">
      <p className={SECTION}>
        <Camera />
        Screenshot
      </p>
      {shot.data?.url ? (
        // signed S3 URL or inline data URL — either way plain <img> is correct here
        // eslint-disable-next-line @next/next/no-img-element
        <img
          src={shot.data.url}
          alt="Reported screenshot"
          className="max-h-96 w-full rounded-md border border-border bg-card object-contain"
        />
      ) : (
        <p className="text-xs text-fg-subtle">Loading screenshot…</p>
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
    <div className="overflow-hidden rounded-lg border border-border bg-elev-2">
      <button
        className="flex w-full items-center justify-between gap-2 px-3 py-2.5 text-left transition-colors duration-200 hover:bg-elev-3"
        onClick={() => setOpen((v) => !v)}
      >
        <div className="flex min-w-0 items-center gap-2">
          {open ? (
            <ChevronDown className="size-3.5 shrink-0 text-fg-subtle" />
          ) : (
            <ChevronRight className="size-3.5 shrink-0 text-fg-subtle" />
          )}
          <span className="truncate text-[13px] text-foreground">
            {evidence.summary || evidence.kind}
          </span>
        </div>
        <div className="flex shrink-0 items-center gap-2">
          {errors.length > 0 && <StatusPill status="error">{errors.length} errors</StatusPill>}
          <Pill className="h-5 px-2 py-0 text-[11px]">{evidence.source}</Pill>
          <span className="tabular-nums text-[11px] text-fg-subtle">{timeAgo(evidence.createdAt)}</span>
        </div>
      </button>

      {open && (
        <div className="space-y-4 border-t border-border p-3">
          {(evidence.reporter.name || evidence.reporter.email || evidence.reporter.id) && (
            <p className="text-xs text-muted-foreground">
              Reported by {evidence.reporter.name ?? ""}{" "}
              {evidence.reporter.email ? `<${evidence.reporter.email}>` : ""}
              {/* the SDK's `user.id` is the embedder's own identifier — the only
                  way to line this report up against their user table */}
              {evidence.reporter.id && (
                <span className="ml-1 tabular-nums text-fg-subtle">· id {evidence.reporter.id}</span>
              )}
            </p>
          )}

          {evidence.spilled && !full.data && (
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-md bg-info/12 px-2.5 py-2">
              <p className="text-xs text-info">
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
              <p className={SECTION}>
                <Globe />
                Page
              </p>
              <div className={BOX}>
                <p className="break-all text-foreground">{String(page.url)}</p>
                <p className="mt-1 text-fg-subtle">
                  {[page.viewport && `viewport ${page.viewport}`, page.language, page.timezone]
                    .filter(Boolean)
                    .join(" · ")}
                </p>
              </div>
            </div>
          )}

          {typeof browser.userAgent === "string" && (
            <div className="space-y-1">
              <p className={SECTION}>
                <MonitorSmartphone />
                Browser
              </p>
              <p className={`break-all text-muted-foreground ${BOX}`}>
                {String(browser.userAgent)}
              </p>
            </div>
          )}

          {metadata.length > 0 && (
            <div className="space-y-1">
              <p className={SECTION}>
                <Tags />
                Application context
              </p>
              <div className={`space-y-0.5 ${BOX}`}>
                {metadata.map(([k, v]) => (
                  <div key={k} className="flex items-baseline justify-between gap-3">
                    <span className="shrink-0 text-fg-subtle">{k}</span>
                    <span className="min-w-0 break-all text-right text-foreground">
                      {typeof v === "string" ? v : JSON.stringify(v)}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          )}

          {errors.length > 0 && (
            <div className="space-y-1">
              <p className={SECTION}>
                <AlertTriangle />
                JavaScript errors
              </p>
              <div className={`max-h-48 space-y-1 overflow-y-auto ${RAW}`}>
                {errors.map((e, i) => (
                  <div key={i} className="break-all">
                    <span className="text-error">{e.message}</span>
                    {e.source && (
                      <span className="text-fg-subtle">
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
              <p className={SECTION}>
                <Terminal />
                Console <span className="tabular-nums">({consoleEntries.length})</span>
              </p>
              <div className={`max-h-48 space-y-0.5 overflow-y-auto ${RAW}`}>
                {consoleEntries.map((entry, i) => (
                  <p key={i} className={`break-all ${CONSOLE_COLOR[entry.level] ?? "text-muted-foreground"}`}>
                    <span className="mr-1.5 text-fg-subtle">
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
              <p className={SECTION}>
                <Network />
                Network <span className="tabular-nums">({network.length})</span>
              </p>
              <div className={`max-h-48 overflow-y-auto ${BOX}`}>
                {network.map((r, i) => (
                  <div key={i} className="flex items-center gap-2 py-0.5">
                    <span
                      className={
                        r.status >= 500
                          ? "text-error"
                          : r.status >= 400
                            ? "text-warn"
                            : r.status === 0
                              ? "text-error"
                              : "text-ok"
                      }
                    >
                      {r.status || "ERR"}
                    </span>
                    <span className="w-12 shrink-0 text-fg-subtle">{r.method}</span>
                    <span className="min-w-0 flex-1 truncate text-muted-foreground">{r.url}</span>
                    {typeof r.durationMs === "number" && (
                      <span className="shrink-0 tabular-nums text-fg-subtle">{r.durationMs}ms</span>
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

  const slug = useWorkspaceSlug();

  return (
    <Frame
      crumbs={[slug, "support", "technical evidence"]}
      right={
        <span className="flex items-center gap-2">
          <FileSearch className="size-3.5 text-fg-subtle" />
          <Meta parts={[evidence.data ? `${items.length} reports` : null]} />
        </span>
      }
    >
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
    </Frame>
  );
}
