"use client";

// Fleet Agents → Updates (DATADOG_IMPLT_2 O5).
//
// Three questions, in the order an operator asks them: what version is every host on,
// what releases exist, and what is the rollout doing right now. A rollout moves on the
// worker tick, so the live card polls; everything it shows is what the plane recorded,
// never an optimistic guess — a node is "applied" only once it heartbeats on the new
// version.
//
// Hosts a rollout cannot touch are listed with the reason instead of being hidden: a
// Kubernetes node that silently never upgrades is how a fleet ends up on four versions.

import { useMemo, useState } from "react";
import {
  AlertTriangle,
  ArrowUpCircle,
  CheckCircle2,
  Loader2,
  Package,
  Pause,
  Play,
  ShieldAlert,
  XCircle,
} from "lucide-react";

import { QueryState } from "@/components/api/QueryState";
import { toast } from "@/components/api/toast";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import {
  useAgentReleases,
  useAgentRollout,
  useAgentRollouts,
  useCancelAgentRollout,
  useCreateAgentRollout,
  usePauseAgentRollout,
  useResumeAgentRollout,
} from "@/hooks/api/useInfra";
import { isApiError } from "@/lib/api";
import type {
  AgentRelease,
  AgentRollout,
  AgentRolloutNodeStatus,
  AgentRolloutStatus,
  FleetUpgradeNode,
} from "@/lib/api/endpoints/infra";
import { relativeTime, statusColor } from "@/lib/infra-format";

const errMessage = (err: unknown, fallback: string) => (isApiError(err) ? err.message : fallback);

const ROLLOUT_BADGE: Record<AgentRolloutStatus, string> = {
  running: "border-primary text-primary",
  paused: "border-amber-500 text-amber-500",
  completed: "border-emerald-500 text-emerald-500",
  failed: "border-destructive text-destructive",
  cancelled: "border-border text-muted-foreground",
};

const NODE_BADGE: Record<AgentRolloutNodeStatus, string> = {
  pending: "border-border text-muted-foreground",
  upgrading: "border-primary text-primary",
  applied: "border-emerald-500 text-emerald-500",
  failed: "border-destructive text-destructive",
  rolled_back: "border-destructive text-destructive",
  skipped: "border-amber-500 text-amber-500",
};

export function AgentUpdates() {
  const releasesQuery = useAgentReleases();
  const rolloutsQuery = useAgentRollouts();
  const [startFor, setStartFor] = useState<AgentRelease | null>(null);
  const [selectedId, setSelectedId] = useState<string | null>(null);

  const releases = releasesQuery.data?.items ?? [];
  const fleet = releasesQuery.data?.fleet ?? [];
  const rollouts = rolloutsQuery.data?.items ?? [];
  const live = rollouts.find((r) => r.status === "running" || r.status === "paused") ?? null;
  const latest = releases.find((r) => r.verified) ?? null;
  const shownId = selectedId ?? live?.id ?? null;

  return (
    <div className="space-y-6">
      <VersionDistribution fleet={fleet} latest={latest?.version ?? null} />

      {shownId && (
        <RolloutCard
          id={shownId}
          onClose={selectedId ? () => setSelectedId(null) : undefined}
        />
      )}

      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2 text-base">
            <Package className="h-4 w-4 text-primary" />
            Releases
          </CardTitle>
          <CardDescription>
            Published with <code className="text-xs">npm run agent:release</code> on the plane, which
            signs the manifest. Only a verified release can be rolled out.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-3">
          {releasesQuery.data && !releasesQuery.data.storageConfigured && (
            <Notice>
              Object storage is not configured on the plane, so there is nowhere to publish releases.
              Set <code className="text-xs">S3_ENDPOINT</code> / <code className="text-xs">S3_ACCESS_KEY</code> /{" "}
              <code className="text-xs">S3_SECRET_KEY</code>.
            </Notice>
          )}
          {releasesQuery.data?.storageError && (
            <Notice>Releases could not be listed: {releasesQuery.data.storageError}</Notice>
          )}
          <QueryState
            isLoading={releasesQuery.isLoading}
            isError={releasesQuery.isError}
            error={releasesQuery.error}
            isEmpty={releases.length === 0}
            emptyIcon={Package}
            emptyTitle="No releases published"
            emptyText="Build with agent-go/build.sh, then run `npm run agent:release -- ../agent-go/dist` in ibrahim-service."
            onRetry={() => releasesQuery.refetch()}
          >
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Version</TableHead>
                  <TableHead>Published</TableHead>
                  <TableHead>Targets</TableHead>
                  <TableHead>Signature</TableHead>
                  <TableHead className="text-right" />
                </TableRow>
              </TableHeader>
              <TableBody>
                {releases.map((release) => (
                  <TableRow key={release.version}>
                    <TableCell className="font-medium">{release.version}</TableCell>
                    <TableCell className="text-muted-foreground">{relativeTime(release.createdAt)}</TableCell>
                    <TableCell className="text-muted-foreground text-xs">
                      {release.artifacts.map((a) => `${a.os}/${a.arch}`).join(" · ") || "—"}
                    </TableCell>
                    <TableCell>
                      {release.verified ? (
                        <Badge variant="outline" className="border-emerald-500 text-emerald-500">
                          verified
                        </Badge>
                      ) : (
                        <span className="flex items-center gap-1 text-xs text-destructive">
                          <ShieldAlert className="h-3.5 w-3.5 shrink-0" />
                          {release.problem ?? "not verified"}
                        </span>
                      )}
                    </TableCell>
                    <TableCell className="text-right">
                      <Button
                        size="sm"
                        variant="outline"
                        disabled={!release.verified || live !== null}
                        title={live ? "Finish, resume or cancel the current rollout first" : undefined}
                        onClick={() => setStartFor(release)}
                      >
                        <ArrowUpCircle className="h-4 w-4" />
                        Roll out
                      </Button>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </QueryState>
        </CardContent>
      </Card>

      <FleetTable fleet={fleet} />

      {rollouts.length > 0 && (
        <Card>
          <CardHeader>
            <CardTitle className="text-base">Rollout history</CardTitle>
          </CardHeader>
          <CardContent className="p-0">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Version</TableHead>
                  <TableHead>Status</TableHead>
                  <TableHead>Nodes</TableHead>
                  <TableHead>Started</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {rollouts.map((r) => (
                  <TableRow
                    key={r.id}
                    className="cursor-pointer"
                    data-state={shownId === r.id ? "selected" : undefined}
                    onClick={() => setSelectedId(r.id)}
                  >
                    <TableCell className="font-medium">{r.targetVersion}</TableCell>
                    <TableCell>
                      <Badge variant="outline" className={ROLLOUT_BADGE[r.status]}>
                        {r.status}
                      </Badge>
                    </TableCell>
                    <TableCell className="text-muted-foreground tabular-nums">
                      {r.counts.applied} applied of {r.counts.total}
                      {r.failures > 0 && <span className="text-destructive"> · {r.failures} failed</span>}
                    </TableCell>
                    <TableCell className="text-muted-foreground">{relativeTime(r.createdAt)}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </CardContent>
        </Card>
      )}

      {startFor && (
        <StartRolloutDialog
          release={startFor}
          fleet={fleet}
          onClose={() => setStartFor(null)}
          onStarted={(id) => {
            setStartFor(null);
            setSelectedId(id);
          }}
        />
      )}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Version distribution
// ---------------------------------------------------------------------------

function VersionDistribution({ fleet, latest }: { fleet: FleetUpgradeNode[]; latest: string | null }) {
  const groups = useMemo(() => {
    const counts = new Map<string, number>();
    for (const n of fleet) {
      const key = n.agentVersion ?? "not enrolled";
      counts.set(key, (counts.get(key) ?? 0) + 1);
    }
    return [...counts.entries()].sort((a, b) => b[1] - a[1]);
  }, [fleet]);
  if (fleet.length === 0) return null;

  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-base">Agent versions</CardTitle>
        <CardDescription>
          {groups.length === 1
            ? `All ${fleet.length} host${fleet.length === 1 ? "" : "s"} run the same version.`
            : `${fleet.length} hosts across ${groups.length} versions.`}
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-2">
        {groups.map(([version, count]) => (
          <div key={version} className="flex items-center gap-3 text-sm">
            <span className="w-32 shrink-0 font-mono text-xs">{version}</span>
            <div className="h-2 flex-1 overflow-hidden rounded-full bg-muted">
              <div
                className={version === latest ? "h-full bg-emerald-500" : "h-full bg-primary/60"}
                style={{ width: `${(count / fleet.length) * 100}%` }}
              />
            </div>
            <span className="w-16 shrink-0 text-right tabular-nums text-muted-foreground">
              {count}
            </span>
            {version === latest && (
              <Badge variant="outline" className="border-emerald-500 text-emerald-500">
                latest
              </Badge>
            )}
          </div>
        ))}
      </CardContent>
    </Card>
  );
}

// ---------------------------------------------------------------------------
// Rollout detail
// ---------------------------------------------------------------------------

function RolloutCard({ id, onClose }: { id: string; onClose?: () => void }) {
  const { data: rollout, isLoading } = useAgentRollout(id);
  const pause = usePauseAgentRollout();
  const cancel = useCancelAgentRollout();
  const [resumeOpen, setResumeOpen] = useState(false);
  const [confirmCancel, setConfirmCancel] = useState(false);

  if (isLoading || !rollout) {
    return (
      <Card>
        <CardContent className="flex items-center gap-2 py-6 text-sm text-muted-foreground">
          <Loader2 className="h-4 w-4 animate-spin" /> Loading rollout…
        </CardContent>
      </Card>
    );
  }

  const liveStatus = rollout.status === "running" || rollout.status === "paused";

  return (
    <Card>
      <CardHeader className="flex flex-row flex-wrap items-start justify-between gap-3 space-y-0">
        <div className="space-y-1">
          <CardTitle className="flex items-center gap-2 text-base">
            Rollout to {rollout.targetVersion}
            <Badge variant="outline" className={ROLLOUT_BADGE[rollout.status]}>
              {rollout.status}
            </Badge>
          </CardTitle>
          <CardDescription>
            Stages {rollout.stages.join(" → ")}% · soak {rollout.soakMinutes} min · pauses after{" "}
            {rollout.maxFailures} failure{rollout.maxFailures === 1 ? "" : "s"} · started{" "}
            {relativeTime(rollout.createdAt)}
          </CardDescription>
          {rollout.statusReason && (
            <p className="flex items-center gap-1.5 text-sm text-amber-500">
              <AlertTriangle className="h-4 w-4 shrink-0" />
              {rollout.statusReason}
            </p>
          )}
        </div>
        <div className="flex items-center gap-2">
          {rollout.status === "running" && (
            <Button
              size="sm"
              variant="outline"
              disabled={pause.isPending}
              onClick={() =>
                pause.mutate(rollout.id, {
                  onError: (err) => toast.error(errMessage(err, "Could not pause the rollout")),
                })
              }
            >
              <Pause className="h-4 w-4" /> Pause
            </Button>
          )}
          {rollout.status === "paused" && (
            <Button size="sm" onClick={() => setResumeOpen(true)}>
              <Play className="h-4 w-4" /> Resume
            </Button>
          )}
          {liveStatus && (
            <Button size="sm" variant="outline" onClick={() => setConfirmCancel(true)}>
              <XCircle className="h-4 w-4" /> Cancel
            </Button>
          )}
          {onClose && (
            <Button size="sm" variant="ghost" onClick={onClose}>
              Close
            </Button>
          )}
        </div>
      </CardHeader>
      <CardContent className="space-y-4">
        <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
          {rollout.stageProgress.map((stage) => {
            const current = liveStatus && stage.index === rollout.currentStage;
            const settled = stage.total > 0 && stage.pending === 0 && stage.upgrading === 0;
            return (
              <div
                key={stage.index}
                className={`rounded-lg border p-3 text-sm ${current ? "border-primary bg-primary/5" : "border-border/60"}`}
              >
                <div className="flex items-center justify-between">
                  <span className="font-medium">Stage {stage.index + 1}</span>
                  <span className="text-xs text-muted-foreground">{stage.percent}%</span>
                </div>
                {stage.total === 0 ? (
                  <p className="mt-1 text-xs text-muted-foreground">No nodes — fleet too small</p>
                ) : (
                  <>
                    <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-muted">
                      <div
                        className="h-full bg-emerald-500"
                        style={{ width: `${(stage.applied / stage.total) * 100}%` }}
                      />
                    </div>
                    <p className="mt-1.5 text-xs text-muted-foreground tabular-nums">
                      {stage.applied}/{stage.total} applied
                      {stage.upgrading > 0 && ` · ${stage.upgrading} upgrading`}
                      {stage.failed > 0 && <span className="text-destructive"> · {stage.failed} failed</span>}
                      {stage.skipped > 0 && ` · ${stage.skipped} skipped`}
                    </p>
                    {/* the engine advances as soon as a soak ends, so a settled current stage IS soaking */}
                    {current && rollout.status === "running" && settled && stage.soakEndsAt && (
                      <p className="text-xs text-muted-foreground">
                        soaking until {new Date(stage.soakEndsAt).toLocaleTimeString()}
                      </p>
                    )}
                  </>
                )}
              </div>
            );
          })}
        </div>

        <div className="overflow-x-auto rounded-lg border border-border/60">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Node</TableHead>
                <TableHead>Stage</TableHead>
                <TableHead>Version</TableHead>
                <TableHead>Status</TableHead>
                <TableHead>Detail</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {(rollout.nodes ?? []).map((n) => (
                <TableRow key={n.nodeId}>
                  <TableCell className="font-medium">{n.name}</TableCell>
                  <TableCell className="tabular-nums">{n.stage + 1}</TableCell>
                  <TableCell className="font-mono text-xs text-muted-foreground">
                    {n.fromVersion ?? "?"}
                    {n.currentVersion && n.currentVersion !== n.fromVersion && ` → ${n.currentVersion}`}
                  </TableCell>
                  <TableCell>
                    <Badge variant="outline" className={NODE_BADGE[n.status]}>
                      {n.status === "rolled_back" ? "rolled back" : n.status}
                    </Badge>
                  </TableCell>
                  <TableCell className="max-w-md text-xs text-muted-foreground">
                    {n.error ??
                      (n.status === "applied" && n.appliedAt
                        ? `heartbeating on ${rollout.targetVersion} since ${relativeTime(n.appliedAt)}`
                        : n.status === "upgrading" && n.startedAt
                          ? `command sent ${relativeTime(n.startedAt)}`
                          : "")}
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      </CardContent>

      {resumeOpen && <ResumeDialog rollout={rollout} onClose={() => setResumeOpen(false)} />}

      <Dialog open={confirmCancel} onOpenChange={setConfirmCancel}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Cancel the rollout to {rollout.targetVersion}?</DialogTitle>
          </DialogHeader>
          <p className="text-sm text-muted-foreground">
            Nodes that have not started are left on their current version. An upgrade already sent to a
            host keeps going there, and its outcome is still recorded here.
          </p>
          <DialogFooter>
            <Button variant="outline" onClick={() => setConfirmCancel(false)}>
              Keep it
            </Button>
            <Button
              variant="destructive"
              disabled={cancel.isPending}
              onClick={() =>
                cancel.mutate(rollout.id, {
                  onSuccess: () => {
                    setConfirmCancel(false);
                    toast.success("Rollout cancelled");
                  },
                  onError: (err) => toast.error(errMessage(err, "Could not cancel the rollout")),
                })
              }
            >
              Cancel rollout
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </Card>
  );
}

function ResumeDialog({ rollout, onClose }: { rollout: AgentRollout; onClose: () => void }) {
  const resume = useResumeAgentRollout();
  const [retryFailed, setRetryFailed] = useState(true);
  const [maxFailures, setMaxFailures] = useState(String(rollout.maxFailures));

  const submit = () => {
    const limit = Number(maxFailures);
    resume.mutate(
      {
        id: rollout.id,
        body: {
          retryFailed,
          ...(Number.isInteger(limit) && limit !== rollout.maxFailures ? { maxFailures: limit } : {}),
        },
      },
      {
        onSuccess: () => {
          toast.success("Rollout resumed");
          onClose();
        },
        onError: (err) => toast.error(errMessage(err, "Could not resume the rollout")),
      },
    );
  };

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Resume the rollout to {rollout.targetVersion}</DialogTitle>
        </DialogHeader>
        <div className="space-y-4 text-sm">
          {rollout.failures > 0 && (
            <p className="text-muted-foreground">
              {rollout.failures} node{rollout.failures === 1 ? "" : "s"} failed. Read why in the node table
              before continuing — a release that failed its check once usually fails it again.
            </p>
          )}
          <label className="flex items-center gap-2">
            <input
              type="checkbox"
              checked={retryFailed}
              onChange={(e) => setRetryFailed(e.target.checked)}
              className="h-4 w-4 accent-primary"
            />
            Retry the failed and rolled-back nodes
          </label>
          <div className="space-y-1.5">
            <Label htmlFor="resume-max-failures">Pause after more than this many failures</Label>
            <Input
              id="resume-max-failures"
              type="number"
              min={0}
              value={maxFailures}
              onChange={(e) => setMaxFailures(e.target.value)}
              className="w-28"
            />
          </div>
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>
            Close
          </Button>
          <Button disabled={resume.isPending} onClick={submit}>
            {resume.isPending && <Loader2 className="h-4 w-4 animate-spin" />}
            Resume
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

// ---------------------------------------------------------------------------
// Start a rollout
// ---------------------------------------------------------------------------

function parseStages(text: string): number[] | null {
  const parts = text.split(/[\s,→>]+/).filter(Boolean).map(Number);
  if (parts.length === 0 || parts.some((n) => !Number.isInteger(n) || n < 1 || n > 100)) return null;
  if (!parts.every((v, i) => i === 0 || v > parts[i - 1]!)) return null;
  return parts[parts.length - 1] === 100 ? parts : null;
}

function StartRolloutDialog({
  release,
  fleet,
  onClose,
  onStarted,
}: {
  release: AgentRelease;
  fleet: FleetUpgradeNode[];
  onClose: () => void;
  onStarted: (id: string) => void;
}) {
  const create = useCreateAgentRollout();
  const [stagesText, setStagesText] = useState("5, 25, 50, 100");
  const [soak, setSoak] = useState("10");
  const [maxFailures, setMaxFailures] = useState("0");
  const [timeoutSeconds, setTimeoutSeconds] = useState("300");

  // the same rules the plane applies, so the count here is the count it will use
  const { eligible, excluded } = useMemo(() => {
    const eligible: FleetUpgradeNode[] = [];
    const excluded: Array<{ node: FleetUpgradeNode; reason: string }> = [];
    for (const node of fleet) {
      let reason = node.reason;
      if (!reason && node.agentVersion === release.version) reason = `already on ${release.version}`;
      if (!reason && !release.artifacts.some((a) => a.os === node.agentOs && a.arch === node.agentArch)) {
        reason = `release has no ${node.agentOs}/${node.agentArch} binary`;
      }
      if (reason) excluded.push({ node, reason });
      else eligible.push(node);
    }
    return { eligible, excluded };
  }, [fleet, release]);

  const stages = parseStages(stagesText);
  const firstStage = stages ? Math.max(1, Math.ceil((stages[0]! * eligible.length) / 100)) : 0;

  const submit = () => {
    if (!stages) return;
    create.mutate(
      {
        targetVersion: release.version,
        stages,
        soakMinutes: Number(soak),
        maxFailures: Number(maxFailures),
        upgradeTimeoutSeconds: Number(timeoutSeconds),
      },
      {
        onSuccess: (res) => {
          toast.success(`Rollout to ${release.version} started — ${res.rollout.counts.total} nodes`);
          onStarted(res.rollout.id);
        },
        onError: (err) => toast.error(errMessage(err, "Could not start the rollout")),
      },
    );
  };

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="max-w-lg">
        <DialogHeader>
          <DialogTitle>Roll out {release.version}</DialogTitle>
        </DialogHeader>
        <div className="space-y-4 text-sm">
          <p className="text-muted-foreground">
            {eligible.length === 0
              ? "No host can take this release."
              : `${eligible.length} host${eligible.length === 1 ? "" : "s"} will be upgraded, starting with ${firstStage}. Each stage waits until its hosts heartbeat on ${release.version} and have soaked.`}
          </p>
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="space-y-1.5 sm:col-span-2">
              <Label htmlFor="rollout-stages">Stages (cumulative %, ending at 100)</Label>
              <Input id="rollout-stages" value={stagesText} onChange={(e) => setStagesText(e.target.value)} />
              {!stages && <p className="text-xs text-destructive">Ascending whole percentages ending at 100.</p>}
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="rollout-soak">Soak per stage (minutes)</Label>
              <Input id="rollout-soak" type="number" min={0} value={soak} onChange={(e) => setSoak(e.target.value)} />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="rollout-failures">Pause after more than … failures</Label>
              <Input
                id="rollout-failures"
                type="number"
                min={0}
                value={maxFailures}
                onChange={(e) => setMaxFailures(e.target.value)}
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="rollout-timeout">Per-host upgrade window (seconds)</Label>
              <Input
                id="rollout-timeout"
                type="number"
                min={60}
                max={3600}
                value={timeoutSeconds}
                onChange={(e) => setTimeoutSeconds(e.target.value)}
              />
            </div>
          </div>
          {excluded.length > 0 && (
            <details className="rounded-lg border border-border/60 p-3">
              <summary className="cursor-pointer text-muted-foreground">
                {excluded.length} host{excluded.length === 1 ? "" : "s"} will not be touched
              </summary>
              <ul className="mt-2 space-y-1 text-xs">
                {excluded.map(({ node, reason }) => (
                  <li key={node.nodeId}>
                    <span className="font-medium">{node.name}</span>{" "}
                    <span className="text-muted-foreground">— {reason}</span>
                  </li>
                ))}
              </ul>
            </details>
          )}
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>
            Close
          </Button>
          <Button disabled={!stages || eligible.length === 0 || create.isPending} onClick={submit}>
            {create.isPending && <Loader2 className="h-4 w-4 animate-spin" />}
            Start rollout
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

// ---------------------------------------------------------------------------
// Fleet table
// ---------------------------------------------------------------------------

function FleetTable({ fleet }: { fleet: FleetUpgradeNode[] }) {
  if (fleet.length === 0) return null;
  const blocked = fleet.filter((n) => n.reason).length;
  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-base">Hosts</CardTitle>
        <CardDescription>
          {blocked === 0
            ? "Every host can upgrade itself."
            : `${blocked} of ${fleet.length} cannot be upgraded by a rollout — the reason is beside each.`}
        </CardDescription>
      </CardHeader>
      <CardContent className="p-0">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Node</TableHead>
              <TableHead>Status</TableHead>
              <TableHead>Agent</TableHead>
              <TableHead>Platform</TableHead>
              <TableHead>Upgradable</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {fleet.map((n) => (
              <TableRow key={n.nodeId}>
                <TableCell className="font-medium">{n.name}</TableCell>
                <TableCell>
                  <Badge variant="outline" className={statusColor(n.status)}>
                    {n.status}
                  </Badge>
                </TableCell>
                <TableCell className="font-mono text-xs text-muted-foreground">{n.agentVersion ?? "—"}</TableCell>
                <TableCell className="text-muted-foreground">
                  {n.platform}
                  {n.agentOs && ` · ${n.agentOs}/${n.agentArch}`}
                </TableCell>
                <TableCell className="text-xs">
                  {n.reason ? (
                    <span className="text-muted-foreground">{n.reason}</span>
                  ) : (
                    <span className="flex items-center gap-1 text-emerald-500">
                      <CheckCircle2 className="h-3.5 w-3.5" /> yes
                    </span>
                  )}
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </CardContent>
    </Card>
  );
}

function Notice({ children }: { children: React.ReactNode }) {
  return (
    <div className="flex items-start gap-2 rounded-lg border border-amber-500/40 bg-amber-500/10 p-3 text-sm text-amber-500">
      <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
      <div>{children}</div>
    </div>
  );
}
