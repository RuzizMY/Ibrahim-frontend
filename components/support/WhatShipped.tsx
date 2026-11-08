"use client";

// docs/CI_GAPS.md B3 — from an incident back to the build that shipped.
//
// The deployment the case links (or the last one before its first symptom) →
// its release → the build, and what that build did NOT do: tests it skipped,
// steps that passed only on a retry, failures it was told to tolerate, a test
// file the change deleted. Read from the rows that own each fact; nothing here
// is a cause, and the copy says "what shipped", never "why it broke".
import Link from "next/link";
import { ExternalLink, FileCode2, GitBranch, PackageCheck } from "lucide-react";
import { Meta, StatusDot, StatusPill } from "@/components/ops";
import { QueryState } from "@/components/api/QueryState";
import { ShipVerdictCard } from "@/components/ci/ShipVerdictCard";
import { useCaseWhatShipped } from "@/hooks/api/useSupport";
import type { ShippedRelease } from "@/lib/api/endpoints/support";
import { Notice } from "./shared";

const FILE_STATUS: Record<string, string> = { added: "added", removed: "deleted", modified: "changed", renamed: "renamed" };

function Release({ r }: { r: ShippedRelease }) {
  const buildHref = r.build?.applicationId ? `/apps/${r.build.applicationId}/pipeline?run=${r.build.runId}` : null;
  return (
    <div className="space-y-3 rounded-lg border border-border bg-elev-2 p-3">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="flex min-w-0 items-start gap-2">
          <GitBranch className="mt-0.5 size-4 shrink-0 text-fg-subtle" />
          <div className="min-w-0">
            <p className="text-[13px] text-foreground">
              {r.version} to {r.environment}
              {r.build && <span className="text-muted-foreground"> · build #{r.build.number}</span>}
            </p>
            <Meta
              parts={[
                new Date(r.deployedAt).toLocaleString(),
                r.minutesBeforeSymptom !== null ? `${r.minutesBeforeSymptom} min before the first symptom` : null,
                r.previous ? `replaced ${r.previous.version}` : null,
                r.build?.commit ? `${r.build.commit.shortSha} ${r.build.commit.message.split("\n")[0]}` : null,
              ]}
            />
          </div>
        </div>
        <div className="flex shrink-0 items-center gap-1.5">
          <StatusPill status="neutral">{r.linked ? "linked" : "not linked"}</StatusPill>
          {buildHref && (
            <Link href={buildHref} className="text-fg-subtle transition-colors hover:text-primary" aria-label="Open the build">
              <ExternalLink className="size-3.5" />
            </Link>
          )}
        </div>
      </div>

      {r.findings.length > 0 ? (
        <ul className="space-y-1">
          {r.findings.map((f, i) => (
            <li key={`${f.kind}-${i}`} className="flex items-start gap-2 text-xs text-foreground">
              <StatusDot status={f.tone === "warn" ? "warn" : "info"} className="mt-1" />
              <span className="min-w-0">{f.text}</span>
            </li>
          ))}
        </ul>
      ) : (
        r.build && (
          <p className="flex items-center gap-1.5 text-xs text-muted-foreground">
            <PackageCheck className="size-3.5" /> The build ran every test it has and nothing was retried or tolerated.
          </p>
        )
      )}

      {r.tests && (
        <p className="tabular-nums text-xs text-muted-foreground">
          Tests: {r.tests.passed} passed · {r.tests.failed} failed · {r.tests.skipped} skipped of {r.tests.total}
        </p>
      )}

      {r.skippedCases.length > 0 && (
        <details className="text-xs">
          <summary className="cursor-pointer text-muted-foreground">Skipped cases ({r.skippedCases.length})</summary>
          <ul className="mt-1 space-y-0.5 pl-4">
            {r.skippedCases.map((c, i) => (
              <li key={i} className="text-foreground">
                {c.name}
                {c.file && <span className="text-muted-foreground"> · {c.file}</span>}
              </li>
            ))}
          </ul>
        </details>
      )}

      {r.diff && (
        <details className="text-xs">
          <summary className="cursor-pointer text-muted-foreground">
            {r.diff.files}
            {r.diff.truncated ? "+" : ""} files changed since {r.previous?.version ?? "the previous release"} · {r.diff.testFiles.length} test file
            {r.diff.testFiles.length === 1 ? "" : "s"}
          </summary>
          <ul className="mt-1 space-y-0.5 pl-4">
            {r.diff.testFiles.map((f) => (
              <li key={f.path} className="flex items-center gap-1.5 text-foreground">
                <FileCode2 className="size-3 text-fg-subtle" />
                {f.path} <span className="text-muted-foreground">{FILE_STATUS[f.status] ?? f.status}</span>
              </li>
            ))}
            {r.diff.sourceFiles.slice(0, 20).map((f) => (
              <li key={f} className="text-muted-foreground">
                {f}
              </li>
            ))}
          </ul>
          {r.diff.url && (
            <a href={r.diff.url} target="_blank" rel="noreferrer" className="mt-1 inline-flex items-center gap-1 text-fg-subtle hover:text-primary">
              Open the compare <ExternalLink className="size-3" />
            </a>
          )}
        </details>
      )}
      {r.diffNote && <p className="text-xs text-muted-foreground">{r.diffNote}</p>}

      {r.build && <ShipVerdictCard runId={r.build.runId} />}
    </div>
  );
}

export function WhatShipped({ caseId, enabled }: { caseId: string; enabled: boolean }) {
  const q = useCaseWhatShipped(caseId, enabled);
  const data = q.data;
  return (
    <QueryState
      isLoading={q.isLoading}
      isError={q.isError}
      error={q.error}
      isEmpty={(data?.releases.length ?? 0) === 0}
      emptyIcon={PackageCheck}
      emptyTitle="No release to read"
      emptyText={data?.note ?? "Link a deployment, or set the application on the case."}
      onRetry={() => q.refetch()}
    >
      <div className="space-y-2">
        {data && data.releases.some((r) => !r.linked) && (
          <Notice>
            Not linked — this is the last deployment before the first symptom ({new Date(data.firstSymptomAt).toLocaleString()}).
            Timing is correlation, not cause.
          </Notice>
        )}
        {(data?.releases ?? []).map((r) => (
          <Release key={r.deploymentId} r={r} />
        ))}
      </div>
    </QueryState>
  );
}
