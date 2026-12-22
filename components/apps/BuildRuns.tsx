"use client";

// Build operability for an Application: one build's detail (`RunDetailPanel`,
// drawn inside a deployment's page) and the control that starts a build of any
// branch. There is no builds LIST here — a build is an attempt, and attempts are
// listed once, on the application's Deployments page.
//
// An Application wraps a CI project (`projectId`), so this talks to the project
// endpoints directly rather than duplicating them behind /applications/*.

import { useEffect, useMemo, useState } from "react";
import { Ban, Loader2, Package, RefreshCw, Terminal, Zap } from "lucide-react";
import { TestSummaryBadge } from "@/components/apps/TestSummary";
import { ScanResultsPanel, ScanSummaryBadge } from "@/components/apps/ScanSummary";
import { LiveIndicator, Notice, StatusPill, type Status } from "@/components/ops";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { ScrollArea } from "@/components/ui/scroll-area";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { toast } from "@/components/api/toast";
import { isApiError, pipelineRunLogs } from "@/lib/api";
import {
  useCancelRun,
  useDispatchRun,
  useProjectBranches,
  useRetryRun,
  useRunArtifacts,
  useRunRelease,
  useRunScans,
  useRunTests,
} from "@/hooks/api/usePipelines";
import type { PipelineRun, PipelineRunStatus } from "@/lib/api/endpoints/pipelines";
import type { AppEnvironment } from "@/lib/api/endpoints/applications";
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

/**
 * Everything one build did: steps' outcome, log, tests, scans, release, artifacts.
 * `embedded` is the deployment page, which draws the commit and the CI verdict in
 * sections of its own — so they are left out here rather than shown twice.
 */
export function RunDetailPanel({
  run,
  embedded = false,
  onRetried,
}: {
  run: PipelineRun;
  embedded?: boolean;
  /** Retry makes a NEW build — called with it */
  onRetried?: (run: PipelineRun) => void;
}) {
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
    <div className={cn("space-y-3", !embedded && "p-4")}>
      <div className={cn("grid grid-cols-2 gap-x-4 gap-y-2 text-xs", embedded && "sm:grid-cols-4")}>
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
      {!embedded && !running && <ShipVerdictCard runId={run.id} />}
      {/* docs/CI_GAPS.md B4 — the build's minutes beside what running it costs */}
      {!embedded && !running && <BuildCostCard runId={run.id} />}
      {!embedded && !running && <RunSummaryCard runId={run.id} />}

      {(() => {
        const c = embedded ? null : runCommit(run.commit);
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
              const started = await retryM.mutateAsync(run.id);
              toast.success(`Build #${started.number} started`);
              onRetried?.(started);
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

// ─── Build a branch ───────────────────────────────────────────────────────────

/** `main`, `release/*`, `feature-*` — the environment branch patterns are globs. */
function branchMatches(pattern: string, branch: string): boolean {
  const re = new RegExp(
    "^" + pattern.split("*").map((part) => part.replace(/[.+?^${}()|[\]\\]/g, "\\$&")).join(".*") + "$",
  );
  return re.test(branch);
}

/**
 * Start a build of any branch, behind a dialog that says what will happen. A
 * build of a branch an auto-deploying environment follows WILL ship, so the
 * dialog names that environment instead of letting "build" read as harmless.
 * The build shows up in the application's deployments list like any other attempt.
 */
export function BuildBranchDialog({
  projectId,
  defaultBranch,
  environments,
  open,
  onOpenChange,
  onStarted,
}: {
  projectId: string;
  defaultBranch?: string | null;
  environments?: AppEnvironment[];
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onStarted?: (run: PipelineRun) => void;
}) {
  const [branch, setBranch] = useState("");
  const branchesQ = useProjectBranches(projectId);
  const dispatchM = useDispatchRun();
  const branches = useMemo(() => {
    const items = (branchesQ.data?.items ?? []) as { name?: string }[];
    return items.map((b) => b.name ?? "").filter(Boolean);
  }, [branchesQ.data]);
  const activeBranch = branch || defaultBranch || branches[0] || "";
  const deploysTo = (environments ?? []).filter(
    (e) => e.autoDeploy && e.branchPattern && activeBranch && branchMatches(e.branchPattern, activeBranch),
  );
  const toProduction = deploysTo.some((e) => e.slot === "production");

  // closing forgets the pick, so reopening starts from the default branch again
  function close() {
    setBranch("");
    onOpenChange(false);
  }

  async function dispatch() {
    try {
      const run = await dispatchM.mutateAsync({ id: projectId, branch: activeBranch || undefined });
      toast.success(`Build #${run.number} started`);
      close();
      onStarted?.(run);
    } catch (err) {
      toast.error(isApiError(err) ? err.message : "Could not start a build");
    }
  }

  return (
    <Dialog open={open} onOpenChange={(next) => (next ? onOpenChange(true) : close())}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Test a branch</DialogTitle>
          <DialogDescription>
            Runs the pipeline on the branch you pick — build, tests and scans. It deploys only where an environment
            follows that branch.
          </DialogDescription>
        </DialogHeader>
        <div className="space-y-3">
          <Select value={activeBranch} onValueChange={(v) => setBranch(v ?? "")}>
            <SelectTrigger className="w-full" aria-label="Branch to build">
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
          {activeBranch &&
            (deploysTo.length > 0 ? (
              <Notice tone={toProduction ? "error" : "warn"}>
                <span className="font-medium">{activeBranch}</span> deploys automatically to{" "}
                {deploysTo.map((e) => e.name).join(", ")}. This build will ship if it passes.
              </Notice>
            ) : (
              <Notice tone="neutral">Build only — no environment follows {activeBranch}, so nothing is deployed.</Notice>
            ))}
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={close}>
            Cancel
          </Button>
          <Button disabled={dispatchM.isPending || !activeBranch} onClick={dispatch}>
            {dispatchM.isPending ? <Loader2 className="size-3.5 animate-spin" /> : <Zap className="size-3.5" />}
            {deploysTo.length > 0 ? "Build and deploy" : "Start build"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
