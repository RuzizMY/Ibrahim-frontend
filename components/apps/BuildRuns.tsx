"use client";

// Build operability for an Application — the part of the old /pipelines page
// that had no equivalent under /apps: dispatch a build on any branch or commit,
// then cancel / retry / inspect artifacts of a run.
//
// An Application wraps a CI project (`projectId`), so this talks to the project
// endpoints directly rather than duplicating them behind /applications/*.

import { useEffect, useMemo, useState } from "react";
import {
  Ban,
  CheckCircle2,
  Clock,
  Loader2,
  Package,
  RefreshCw,
  Rocket,
  ShieldCheck,
  Terminal,
  XCircle,
  Zap,
} from "lucide-react";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { TestSummaryBadge } from "@/components/apps/TestSummary";
import { ScanResultsPanel, ScanSummaryBadge } from "@/components/apps/ScanSummary";
import { Badge } from "@/components/ui/badge";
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
import { cn } from "@/lib/utils";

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

export function RunStatusBadge({ status }: { status: PipelineRunStatus }) {
  const map: Record<PipelineRunStatus, { label: string; cls: string; icon: React.ElementType }> = {
    ready: { label: "Ready", cls: "border-emerald-500 text-emerald-500", icon: CheckCircle2 },
    building: { label: "Building", cls: "border-amber-500 text-amber-500", icon: Loader2 },
    error: { label: "Error", cls: "border-destructive text-destructive", icon: XCircle },
    queued: { label: "Queued", cls: "border-border text-muted-foreground", icon: Clock },
    canceled: { label: "Canceled", cls: "border-border text-muted-foreground", icon: Ban },
  };
  const { label, cls, icon: Icon } = map[status] ?? map.queued;
  return (
    <Badge variant="outline" className={cn("shrink-0 gap-1", cls)}>
      <Icon className={cn("h-3 w-3", status === "building" && "animate-spin")} />
      {label}
    </Badge>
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

  return (
    <div className="space-y-3">
      <div className="grid grid-cols-2 gap-x-4 gap-y-1.5 text-xs">
        <div>
          <span className="text-muted-foreground">Build: </span>
          <span className="font-medium">#{run.number}</span>
        </div>
        <div>
          <span className="text-muted-foreground">Duration: </span>
          <span className="font-medium">{formatDuration(run.durationMs)}</span>
        </div>
        <div>
          <span className="text-muted-foreground">Created: </span>
          <span className="font-medium">{timeAgo(run.createdAt)}</span>
        </div>
        <div className="flex items-center gap-1">
          <span className="text-muted-foreground">Status: </span>
          <RunStatusBadge status={run.status} />
        </div>
      </div>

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
          <Ban className="mr-1.5 h-3.5 w-3.5" /> Cancel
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
          <RefreshCw className="mr-1.5 h-3.5 w-3.5" /> Retry
        </Button>
      </div>

      <div className="overflow-hidden rounded-lg border border-zinc-800 bg-zinc-950">
        <div className="flex items-center gap-2 border-b border-zinc-800 bg-zinc-900 px-3 py-2">
          <Terminal className="h-3.5 w-3.5 text-zinc-500" />
          <span className="font-mono text-xs text-zinc-500">Build Log</span>
          {running && <Loader2 className="ml-auto h-3 w-3 animate-spin text-zinc-500" />}
        </div>
        <ScrollArea className="h-72">
          <div className="space-y-0.5 p-3 font-mono text-[11px] leading-5 text-zinc-300">
            {lines.length === 0 ? (
              <span className="text-zinc-600">{running ? "Waiting for log output…" : "No logs."}</span>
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
        <Label className="text-xs">Tests</Label>
        {testsQ.isLoading ? (
          <p className="text-xs text-muted-foreground">Loading…</p>
        ) : !testSummary ? (
          <p className="text-xs text-muted-foreground">
            No test results. Add a <span className="font-mono">test-report</span> step to collect them.
          </p>
        ) : (
          <div className="space-y-1.5">
            <div className="flex flex-wrap items-center gap-2 text-xs">
              <TestSummaryBadge summary={testSummary} />
              <span className="text-muted-foreground">
                {testSummary.total} total · {testSummary.skipped} skipped ·{" "}
                {(testSummary.durationMs / 1000).toFixed(1)}s
              </span>
            </div>
            {failures.length > 0 && (
              <div className="space-y-1 rounded-lg border border-destructive/30 bg-destructive/5 p-2">
                {failures.slice(0, 8).map((f, i) => (
                  <div key={`${f.name}-${i}`} className="truncate font-mono text-[11px] text-destructive">
                    {f.classname ? `${f.classname}.${f.name}` : f.name}
                  </div>
                ))}
                {failures.length > 8 && (
                  <div className="text-[11px] text-muted-foreground">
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
        <Label className="text-xs">Security</Label>
        {scansQ.isLoading ? (
          <p className="text-xs text-muted-foreground">Loading…</p>
        ) : (
          <ScanResultsPanel summary={scanSummary} runs={scanRuns} />
        )}
      </div>

      {/* PLAN_11 §22 — the immutable thing this build produced */}
      <div className="space-y-1.5">
        <Label className="text-xs">Release</Label>
        {release ? (
          <div className="space-y-1 rounded-lg border border-border/60 p-2 text-xs">
            <div className="flex items-center gap-2">
              <Badge variant="outline" className="border-primary/50 text-primary">
                #{release.number}
              </Badge>
              <span className="font-mono">{release.version}</span>
              {release.status === "revoked" && (
                <Badge variant="outline" className="border-destructive text-destructive">
                  revoked
                </Badge>
              )}
            </div>
            {release.imageRef && (
              <div className="break-all font-mono text-[11px] text-muted-foreground">{release.imageRef}</div>
            )}
            <div className="flex flex-wrap items-center gap-2">
              <ScanSummaryBadge summary={release.scanSummary} />
              {/* PLAN_11 R2 §42 — signed is a property of the release, not of the log */}
              {release.signature && (
                <Badge variant="outline" className="border-emerald-500 text-emerald-500">
                  <ShieldCheck className="mr-1 h-3 w-3" />
                  signed
                </Badge>
              )}
            </div>
          </div>
        ) : (
          <p className="text-xs text-muted-foreground">
            {running ? "Created when the build succeeds." : "This build produced no release."}
          </p>
        )}
      </div>

      <div className="space-y-1.5">
        <Label className="text-xs">Artifacts</Label>
        {artifactsQ.isLoading ? (
          <p className="text-xs text-muted-foreground">Loading…</p>
        ) : artifacts.length === 0 ? (
          <p className="text-xs text-muted-foreground">This build produced no artifacts.</p>
        ) : (
          <div className="divide-y divide-border/50 rounded-lg border border-border/60">
            {artifacts.map((a, i) => (
              <div key={a.id ?? a.name ?? i} className="flex items-center gap-2 px-3 py-2">
                <Package className="h-3.5 w-3.5 shrink-0 text-muted-foreground" />
                <span className="min-w-0 flex-1 truncate font-mono text-xs">
                  {a.name ?? a.path ?? "artifact"}
                </span>
                {/* PLAN_11 R2 §21 — the checksum is what makes an artifact
                    identifiable rather than merely named */}
                {a.sha256 && (
                  <span className="hidden shrink-0 font-mono text-[10px] text-muted-foreground sm:inline">
                    {a.sha256.slice(0, 12)}
                  </span>
                )}
                <span className="shrink-0 text-[11px] text-muted-foreground">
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
    <Card>
      <CardHeader className="flex-row flex-wrap items-end justify-between gap-3 space-y-0">
        <div>
          <CardTitle className="text-sm">Builds</CardTitle>
          <CardDescription>Every run of this pipeline — start one, cancel it, retry it.</CardDescription>
        </div>
        <div className="flex flex-wrap items-end gap-2">
          <div className="min-w-36 space-y-1">
            <Label className="text-xs">Branch</Label>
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
            <Label className="text-xs">Status</Label>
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
            {dispatchM.isPending ? (
              <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" />
            ) : (
              <Rocket className="mr-1.5 h-3.5 w-3.5" />
            )}
            Build branch
          </Button>
          <Button variant="outline" size="sm" className="h-8" onClick={() => runsQ.refetch()}>
            <RefreshCw className="h-3.5 w-3.5" />
          </Button>
        </div>
      </CardHeader>
      <CardContent className="p-0">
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
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Status</TableHead>
                <TableHead>Build</TableHead>
                <TableHead>Duration</TableHead>
                <TableHead>Created</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {runs.map((run) => (
                <TableRow
                  key={run.id}
                  className="cursor-pointer hover:bg-muted/30"
                  onClick={() => setRightPanel(`Build · #${run.number}`, <RunDetailPanel run={run} />)}
                >
                  <TableCell>
                    <RunStatusBadge status={run.status} />
                  </TableCell>
                  <TableCell>
                    <span className="rounded bg-muted px-1.5 py-0.5 font-mono text-xs">#{run.number}</span>
                  </TableCell>
                  <TableCell className="text-sm text-muted-foreground">
                    {formatDuration(run.durationMs)}
                  </TableCell>
                  <TableCell className="text-sm text-muted-foreground">{timeAgo(run.createdAt)}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </QueryState>
      </CardContent>
    </Card>
  );
}
