"use client";

// Build operability for an Application — the part of the old /pipelines page
// that had no equivalent under /apps: dispatch a build on any branch or commit,
// then cancel / retry / inspect artifacts of a run.
//
// An Application wraps a CI project (`projectId`), so this talks to the project
// endpoints directly rather than duplicating them behind /applications/*.

import { useEffect, useMemo, useState } from "react";
import { Ban, Loader2, Package, RefreshCw, Rocket, Terminal, Zap } from "lucide-react";
import { TestSummaryBadge } from "@/components/apps/TestSummary";
import { ScanResultsPanel, ScanSummaryBadge } from "@/components/apps/ScanSummary";
import { Frame, LiveIndicator, Meta, StatusPill, type Status } from "@/components/ops";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { ScrollArea } from "@/components/ui/scroll-area";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { QueryState } from "@/components/api/QueryState";
import { toast } from "@/components/api/toast";
import { isApiError, pipelineRunLogs } from "@/lib/api";
import {
  useCancelRun,
  useDispatchRun,
  useProjectBranches,
  useProjectRuns,
  useRetryRun,
  useRunArtifacts,
  useRunRelease,
  useRunScans,
  useRunTests,
} from "@/hooks/api/usePipelines";
import type { PipelineRun, PipelineRunStatus } from "@/lib/api/endpoints/pipelines";
import { useLayoutStore } from "@/lib/store";
import { useAuthStore } from "@/lib/auth-store";
import { cn } from "@/lib/utils";
import { CommitLine, runCommit } from "./CommitLine";
import { RunSummaryCard } from "@/components/ci/RunSummaryCard";
import { ShipVerdictCard } from "@/components/ci/ShipVerdictCard";
import { BuildCostCard } from "@/components/ci/BuildCostCard";
import { DebugJobButton } from "@/components/ci/DebugTerminal";

// ─── Display helpers ──────────────────────────────────────────────────────────

export function timeAgo(iso: string | null | undefined): string {
  if (!iso) return "—";
  const then = new Date(iso).getTime();
  if (Number.isNaN(then)) return "—";
  const s = Math.round((Date.now() - then) / 1000);
  if (s < 60) return `${s}s ago`;
  const m = Math.round(s / 60);
  if (m < 60) return `${m}m ago`;
  const h = Math.round(m / 60);
  if (h < 24) return `${h}h ago`;
  return `${Math.round(h / 24)}d ago`;
}

export function formatDuration(ms: number | null | undefined): string {
  if (ms == null) return "—";
  const s = Math.round(ms / 1000);
  return `${Math.floor(s / 60)}m ${s % 60}s`;
}

const RUN_STATUS: Record<PipelineRunStatus, { label: string; tone: Status }> = {
  ready: { label: "ready", tone: "ok" },
  building: { label: "building", tone: "deploy" },
  error: { label: "error", tone: "error" },
  queued: { label: "queued", tone: "neutral" },
  canceled: { label: "canceled", tone: "neutral" },
};

export function RunStatusBadge({ status, className }: { status: PipelineRunStatus; className?: string }) {
  const { label, tone } = RUN_STATUS[status] ?? RUN_STATUS.queued;
  return (
    <StatusPill status={tone} className={cn("gap-1", className)}>
      {status === "building" && <Loader2 className="size-3 animate-spin" />}
      {label}
    </StatusPill>
  );
}

// ─── Run detail (right panel) ─────────────────────────────────────────────────

type ArtifactInfo = { id?: string; name?: string; path?: string; sizeBytes?: number; url?: string; sha256?: string | null };

function formatBytes(n: number | undefined): string {
  if (n == null) return "";
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`;
  return `${(n / 1024 / 1024).toFixed(1)} MB`;
}

export function RunDetailPanel({ run }: { run: PipelineRun }) {
  const cancelM = useCancelRun();
  const retryM = useRetryRun();
  const artifactsQ = useRunArtifacts(run.id);
  // PLAN_11 §17/§22 — what the build proved, and what it produced
  const testsQ = useRunTests(run.id);
  const releaseQ = useRunRelease(run.id);
  const scansQ = useRunScans(run.id);
  const [lines, setLines] = useState<string[]>([]);

  useEffect(() => {
    let handle: { close: () => void } | undefined;
    let closed = false;
    setLines([]);
    pipelineRunLogs(run.id, {
      onEvent: (e) => setLines((prev) => [...prev, String((e as MessageEvent).data)]),
    })
      .then((h) => {
        if (closed) h.close();
        else handle = h;
      })
      .catch(() => {
        /* stream unavailable */
      });
    return () => {
      closed = true;
      handle?.close();
    };
  }, [run.id]);

  const running = run.status === "queued" || run.status === "building";
  const artifacts = (artifactsQ.data?.items ?? []) as ArtifactInfo[];
  const testSummary = testsQ.data?.summary ?? null;
  const failures = (testsQ.data?.items ?? []).flatMap((t) => t.failures);
  const release = releaseQ.data ?? null;
  const scanSummary = scansQ.data?.summary ?? null;
  const scanRuns = scansQ.data?.items ?? [];
  const role = useAuthStore((s) => s.workspaces.find((w) => w.id === s.activeWorkspaceId)?.role);
  const canDebug = role === "owner" || role === "admin" || role === "editor";
  const failedJobs =
    run.status === "error"
      ? ((run.jobs ?? []) as { id: string; name?: string; status?: string }[]).filter((j) => j.status === "error")
      : [];

  return (
    <div className="space-y-3 p-4">
      <div className="grid grid-cols-2 gap-x-4 gap-y-2 text-xs">
        <div>
          <div className="text-[11px] text-fg-subtle">Build</div>
          <div className="tabular-nums text-foreground">#{run.number}</div>
        </div>
        <div>
          <div className="text-[11px] text-fg-subtle">Duration</div>
          <div className="tabular-nums text-foreground">{formatDuration(run.durationMs)}</div>
        </div>
        <div>
          <div className="text-[11px] text-fg-subtle">Created</div>
          <div className="tabular-nums text-foreground">{timeAgo(run.createdAt)}</div>
        </div>
        <div>
          <div className="text-[11px] text-fg-subtle">Status</div>
          <RunStatusBadge status={run.status} className="mt-0.5" />
        </div>
        {run.environment && (
          <div>
            <div className="text-[11px] text-fg-subtle">Deploys to</div>
            <div className="text-foreground">{run.environment}</div>
          </div>
        )}
      </div>

      {/* docs/CI.md §6 — the build in sentences, once it has an outcome */}
      {/* docs/CI_GAPS.md B2 — green means ship, not compiled */}
      {!running && <ShipVerdictCard runId={run.id} />}
      {/* docs/CI_GAPS.md B4 — the build's minutes beside what running it costs */}
      {!running && <BuildCostCard runId={run.id} />}
      {!running && <RunSummaryCard runId={run.id} />}

      {(() => {
        const c = runCommit(run.commit);
        return c ? (
          <div className="rounded-md border border-border bg-elev-2 px-3 py-2">
            <div className="mb-1 text-[11px] text-fg-subtle">Commit</div>
            <CommitLine branch={c.branch} sha={c.sha} message={c.message} />
          </div>
        ) : null;
      })()}

      <div className="flex gap-2">
        <Button
          variant="outline"
          size="sm"
          disabled={!running || cancelM.isPending}
          onClick={async () => {
            try {
              await cancelM.mutateAsync(run.id);
              toast.success("Build canceled");
            } catch (err) {
              toast.error(isApiError(err) ? err.message : "Cancel failed");
            }
          }}
        >
          <Ban className="size-3.5" /> Cancel
        </Button>
        <Button
          variant="outline"
          size="sm"
          disabled={retryM.isPending}
          onClick={async () => {
            try {
              await retryM.mutateAsync(run.id);
              toast.success("Build retried");
            } catch (err) {
              toast.error(isApiError(err) ? err.message : "Retry failed");
            }
          }}
        >
          <RefreshCw className="size-3.5" /> Retry
        </Button>
      </div>

      {/* docs/CI_GAPS.md G7 — a shell in a failed job's container, up to the step that broke */}
      {canDebug && failedJobs.length > 0 && (
        <div className="flex flex-wrap gap-2">
          {failedJobs.map((job) => (
            <DebugJobButton key={job.id} runId={run.id} jobId={job.id} jobName={job.name ?? job.id} />
          ))}
        </div>
      )}

      <div className="overflow-hidden rounded-lg border border-border bg-card">
        <div className="flex items-center gap-2 border-b border-border px-3 py-2 text-[11px] text-fg-subtle">
          <Terminal className="size-3.5" />
          <span>Build log</span>
          {running && <LiveIndicator status="deploy" className="ml-auto" />}
        </div>
        <ScrollArea className="h-72">
          <div className="space-y-0.5 p-3 font-mono text-[11px] leading-5 text-muted-foreground">
            {lines.length === 0 ? (
              <span className="text-fg-subtle">{running ? "Waiting for log output…" : "No logs."}</span>
            ) : (
              lines.map((l, i) => (
                <div key={i} className="whitespace-pre-wrap break-all">
                  {l}
                </div>
              ))
            )}
          </div>
        </ScrollArea>
      </div>

      {/* PLAN_11 §17 — the counts, then the names of what broke. A build with no
          report says so, rather than showing nothing and implying success. */}
      <div className="space-y-1.5">
        <div className="text-xs font-medium text-foreground">Tests</div>
        {testsQ.isLoading ? (
          <p className="text-xs text-muted-foreground">Loading…</p>
        ) : !testSummary ? (
          <p className="text-xs text-muted-foreground">
            No test results. Add a <code className="font-mono text-foreground">test-report</code> step to collect them.
          </p>
        ) : (
          <div className="space-y-1.5">
            <div className="flex flex-wrap items-center gap-2 text-xs">
              <TestSummaryBadge summary={testSummary} />
              <span className="tabular-nums text-[11px] text-fg-subtle">
                {testSummary.total} total · {testSummary.skipped} skipped ·{" "}
                {(testSummary.durationMs / 1000).toFixed(1)}s
              </span>
            </div>
            {failures.length > 0 && (
              <div className="space-y-1 rounded-lg border border-border bg-elev-2 p-2">
                {failures.slice(0, 8).map((f, i) => (
                  <div key={`${f.name}-${i}`} className="flex items-center gap-2 text-[11px]">
                    <span className="size-1.5 shrink-0 rounded-full bg-error" aria-hidden />
                    <span className="truncate text-muted-foreground">
                      {f.classname ? `${f.classname}.${f.name}` : f.name}
                    </span>
                  </div>
                ))}
                {failures.length > 8 && (
                  <div className="tabular-nums text-[11px] text-fg-subtle">
                    and {failures.length - 8} more
                  </div>
                )}
              </div>
            )}
          </div>
        )}
      </div>

      {/* PLAN_11 R2 §12 — what the scans found. A build with no scan says so,
          because "clean" and "nobody looked" must not render alike. */}
      <div className="space-y-1.5">
        <div className="text-xs font-medium text-foreground">Security</div>
        {scansQ.isLoading ? (
          <p className="text-xs text-muted-foreground">Loading…</p>
        ) : (
          <ScanResultsPanel summary={scanSummary} runs={scanRuns} />
        )}
      </div>

      {/* PLAN_11 §22 — the immutable thing this build produced */}
      <div className="space-y-1.5">
        <div className="text-xs font-medium text-foreground">Release</div>
        {release ? (
          <div className="space-y-1.5 rounded-lg border border-border bg-elev-2 p-2.5 text-xs">
            <div className="flex items-center gap-2">
              <StatusPill status="deploy" className="tabular-nums">
                #{release.number}
              </StatusPill>
              <span className="tabular-nums text-foreground">{release.version}</span>
              {release.status === "revoked" && <StatusPill status="error">revoked</StatusPill>}
            </div>
            {release.imageRef && (
              <div className="break-all tabular-nums text-[11px] text-fg-subtle">{release.imageRef}</div>
            )}
            <div className="flex flex-wrap items-center gap-2">
              <ScanSummaryBadge summary={release.scanSummary} />
              {/* PLAN_11 R2 §42 — signed is a property of the release, not of the log */}
              {release.signature && <StatusPill status="ok">signed</StatusPill>}
            </div>
          </div>
        ) : (
          <p className="text-xs text-muted-foreground">
            {running ? "Created when the build succeeds." : "This build produced no release."}
          </p>
        )}
      </div>

      <div className="space-y-1.5">
        <div className="text-xs font-medium text-foreground">Artifacts</div>
        {artifactsQ.isLoading ? (
          <p className="text-xs text-muted-foreground">Loading…</p>
        ) : artifacts.length === 0 ? (
          <p className="text-xs text-muted-foreground">This build produced no artifacts.</p>
        ) : (
          <div className="divide-y divide-border rounded-lg border border-border bg-elev-2">
            {artifacts.map((a, i) => (
              <div key={a.id ?? a.name ?? i} className="flex h-9 items-center gap-2 px-3">
                <Package className="size-3.5 shrink-0 text-fg-subtle" />
                <span className="min-w-0 flex-1 truncate text-xs text-foreground">
                  {a.name ?? a.path ?? "artifact"}
                </span>
                {/* PLAN_11 R2 §21 — the checksum is what makes an artifact
                    identifiable rather than merely named */}
                {a.sha256 && (
                  <span className="hidden shrink-0 tabular-nums text-[11px] text-fg-subtle sm:inline">
                    {a.sha256.slice(0, 12)}
                  </span>
                )}
                <span className="shrink-0 tabular-nums text-[11px] text-fg-subtle">
                  {formatBytes(a.sizeBytes)}
                </span>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}

// ─── Builds card ──────────────────────────────────────────────────────────────

export function BuildRuns({
  projectId,
  defaultBranch,
}: {
  projectId: string;
  defaultBranch?: string | null;
}) {
  const { setRightPanel } = useLayoutStore();
  const workspace = useAuthStore((st) => st.workspaces.find((w) => w.id === st.activeWorkspaceId) ?? null);
  const [status, setStatus] = useState<PipelineRunStatus | "all">("all");
  const [branch, setBranch] = useState("");

  const runsQ = useProjectRuns(projectId, status === "all" ? undefined : { status });
  const branchesQ = useProjectBranches(projectId);
  const dispatchM = useDispatchRun();

  const branches = useMemo(() => {
    const items = (branchesQ.data?.items ?? []) as { name?: string }[];
    return items.map((b) => b.name ?? "").filter(Boolean);
  }, [branchesQ.data]);

  const activeBranch = branch || defaultBranch || branches[0] || "";
  const runs = runsQ.data?.items ?? [];

  async function dispatch() {
    try {
      const run = await dispatchM.mutateAsync({ id: projectId, branch: activeBranch || undefined });
      toast.success(`Build #${run.number} started`);
      setRightPanel(`Build · #${run.number}`, <RunDetailPanel run={run} />);
    } catch (err) {
      toast.error(isApiError(err) ? err.message : "Could not start a build");
    }
  }

  return (
    <Frame
      crumbs={[workspace?.slug ?? "workspace", "pipeline", "builds"]}
      right={runs.length > 0 ? <Meta parts={[`${runs.length} runs`, status === "all" ? "all statuses" : status]} /> : undefined}
      bodyClassName="space-y-0 p-0 sm:p-0"
    >
      <div className="flex flex-wrap items-end justify-between gap-3 border-b border-border px-3 py-2.5 sm:px-4">
        <p className="text-[13px] text-muted-foreground">Every run of this pipeline — start one, cancel it, retry it.</p>
        <div className="flex flex-wrap items-end gap-2">
          <div className="min-w-36 space-y-1">
            <Label className="text-[11px] font-normal text-fg-subtle">Branch</Label>
            <Select value={activeBranch} onValueChange={(v) => setBranch(v ?? "")}>
              <SelectTrigger className="h-8 text-xs">
                <SelectValue placeholder="Branch" />
              </SelectTrigger>
              <SelectContent>
                {branches.map((b) => (
                  <SelectItem key={b} value={b}>
                    {b}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <div className="min-w-32 space-y-1">
            <Label className="text-[11px] font-normal text-fg-subtle">Status</Label>
            <Select
              value={status}
              onValueChange={(v) => setStatus((v ?? "all") as PipelineRunStatus | "all")}
            >
              <SelectTrigger className="h-8 text-xs">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">All</SelectItem>
                <SelectItem value="ready">Ready</SelectItem>
                <SelectItem value="building">Building</SelectItem>
                <SelectItem value="queued">Queued</SelectItem>
                <SelectItem value="error">Error</SelectItem>
                <SelectItem value="canceled">Canceled</SelectItem>
              </SelectContent>
            </Select>
          </div>
          <Button size="sm" className="h-8" disabled={dispatchM.isPending} onClick={dispatch}>
            {dispatchM.isPending ? <Loader2 className="size-3.5 animate-spin" /> : <Rocket className="size-3.5" />}
            Build branch
          </Button>
          <Button variant="outline" size="sm" className="h-8" aria-label="Refresh builds" onClick={() => runsQ.refetch()}>
            <RefreshCw className={cn("size-3.5", runsQ.isFetching && "animate-spin")} />
          </Button>
        </div>
      </div>
      <QueryState
        isLoading={runsQ.isLoading}
        isError={runsQ.isError}
        error={runsQ.error}
        isEmpty={runs.length === 0}
        emptyIcon={Zap}
        emptyTitle="No builds yet"
        emptyText="Start one with “Build branch”."
        onRetry={() => runsQ.refetch()}
      >
          <Table className="text-xs">
            <TableHeader>
              <TableRow className="border-b border-border text-left text-[11px] text-fg-subtle hover:bg-transparent">
                <TableHead className="h-8 px-3 font-normal text-fg-subtle sm:px-4">status</TableHead>
                <TableHead className="h-8 px-3 font-normal text-fg-subtle sm:px-4">build</TableHead>
                <TableHead className="h-8 px-3 font-normal text-fg-subtle sm:px-4">commit</TableHead>
                <TableHead className="h-8 px-3 text-right font-normal text-fg-subtle sm:px-4">duration</TableHead>
                <TableHead className="h-8 px-3 text-right font-normal text-fg-subtle sm:px-4">created</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {runs.map((run) => (
                <TableRow
                  key={run.id}
                  className="cursor-pointer border-b border-border transition-colors duration-200 last:border-b-0 hover:bg-elev-3"
                  onClick={() => setRightPanel(`Build · #${run.number}`, <RunDetailPanel run={run} />)}
                >
                  <TableCell className="px-3 py-2 sm:px-4">
                    <RunStatusBadge status={run.status} className="w-[74px] justify-center" />
                  </TableCell>
                  <TableCell className="px-3 py-2 sm:px-4">
                    <span className="tabular-nums text-foreground">#{run.number}</span>
                    {run.environment && (
                      <span className="ml-2 text-[11px] text-fg-subtle">→ {run.environment}</span>
                    )}
                  </TableCell>
                  <TableCell className="max-w-0 w-full px-3 py-2 sm:px-4">
                    {(() => {
                      const c = runCommit(run.commit);
                      return c ? (
                        <CommitLine branch={c.branch} sha={c.sha} message={c.message} />
                      ) : (
                        <span className="text-[11px] text-fg-subtle">resolving…</span>
                      );
                    })()}
                  </TableCell>
                  <TableCell className="px-3 py-2 text-right tabular-nums text-muted-foreground sm:px-4">
                    {formatDuration(run.durationMs)}
                  </TableCell>
                  <TableCell className="px-3 py-2 text-right tabular-nums text-muted-foreground sm:px-4">
                    {timeAgo(run.createdAt)}
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
      </QueryState>
    </Frame>
  );
}
