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
  History,
  Loader2,
  Package,
  Pause,
  Play,
  Server,
  ShieldAlert,
  XCircle,
} from "lucide-react";

import { QueryState } from "@/components/api/QueryState";
import { toast } from "@/components/api/toast";
import {
  Frame,
  KpiRow,
  KpiTile,
  Meta,
  Panel,
  ProgressBar,
  StatusPill,
  type Status,
} from "@/components/ops";
import { Button } from "@/components/ui/button";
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
import { nodeStatus, relativeTime } from "@/lib/infra-format";
import { cn } from "@/lib/utils";

const errMessage = (err: unknown, fallback: string) => (isApiError(err) ? err.message : fallback);

const ROLLOUT_TONE: Record<AgentRolloutStatus, Status> = {
  running: "deploy",
  paused: "warn",
  completed: "ok",
  failed: "error",
  cancelled: "neutral",
};

const NODE_TONE: Record<AgentRolloutNodeStatus, Status> = {
  pending: "neutral",
  upgrading: "deploy",
  applied: "ok",
  failed: "error",
  rolled_back: "error",
  skipped: "warn",
};

/** Full-bleed table inside a Frame body, the NodeWorkload pattern. */
function FrameTable({ children }: { children: React.ReactNode }) {
  return <div className="-mx-3 overflow-x-auto border-t border-border sm:-mx-4">{children}</div>;
}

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

  const onLatest = latest ? fleet.filter((n) => n.agentVersion === latest.version).length : 0;
  const versionCount = new Set(fleet.map((n) => n.agentVersion ?? "not enrolled")).size;
  const blocked = fleet.filter((n) => n.reason).length;

  return (
    <div className="space-y-3">
      <KpiRow>
        <KpiTile
          label="Latest release"
          status={latest ? "ok" : "neutral"}
          value={releasesQuery.isLoading ? "…" : (latest?.version ?? "—")}
          hint={latest ? `published ${relativeTime(latest.createdAt)}` : "nothing verified yet"}
        />
        <KpiTile
          label="On latest"
          status={!latest || fleet.length === 0 ? "neutral" : onLatest === fleet.length ? "ok" : "warn"}
          value={releasesQuery.isLoading ? "…" : onLatest}
          unit={`/ ${fleet.length}`}
          hint={fleet.length === 0 ? "no hosts enrolled" : `${fleet.length - onLatest} behind`}
        />
        <KpiTile
          label="Versions in fleet"
          status={versionCount > 1 ? "warn" : fleet.length === 0 ? "neutral" : "ok"}
          value={releasesQuery.isLoading ? "…" : versionCount}
          hint={versionCount > 1 ? "fleet is split" : "one version everywhere"}
        />
        <KpiTile
          label="Rollout"
          status={live ? ROLLOUT_TONE[live.status] : "neutral"}
          value={live ? live.status : "idle"}
          hint={
            live
              ? `${live.counts.applied} of ${live.counts.total} applied · ${live.targetVersion}`
              : blocked > 0
                ? `${blocked} host${blocked === 1 ? "" : "s"} cannot upgrade`
                : "no rollout in progress"
          }
        />
      </KpiRow>

      <VersionDistribution fleet={fleet} latest={latest?.version ?? null} />

      {shownId && (
        <RolloutCard
          id={shownId}
          onClose={selectedId ? () => setSelectedId(null) : undefined}
        />
      )}

      <Frame
        crumbs={["fleet", "agent releases"]}
        right={<Meta parts={[`${releases.length} published`]} />}
      >
        <p className="text-[11px] text-fg-subtle">
          Published with <code className="font-mono">npm run agent:release</code> on the plane, which
          signs the manifest. Only a verified release can be rolled out.
        </p>
        {releasesQuery.data && !releasesQuery.data.storageConfigured && (
          <Notice>
            Object storage is not configured on the plane, so there is nowhere to publish releases.
            Set <code className="font-mono">S3_ENDPOINT</code> / <code className="font-mono">S3_ACCESS_KEY</code> /{" "}
            <code className="font-mono">S3_SECRET_KEY</code>.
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
          <FrameTable>
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>version</TableHead>
                  <TableHead>published</TableHead>
                  <TableHead>targets</TableHead>
                  <TableHead>signature</TableHead>
                  <TableHead className="text-right" />
                </TableRow>
              </TableHeader>
              <TableBody>
                {releases.map((release) => (
                  <TableRow key={release.version}>
                    <TableCell className="text-xs tabular-nums text-foreground">
                      <span className="inline-flex items-center gap-2">
                        {release.version}
                        {release.version === latest?.version && (
                          <StatusPill status="ok">latest</StatusPill>
                        )}
                      </span>
                    </TableCell>
                    <TableCell className="text-[11px] tabular-nums text-fg-subtle">
                      {relativeTime(release.createdAt)}
                    </TableCell>
                    <TableCell className="text-[11px] tabular-nums text-muted-foreground">
                      {release.artifacts.map((a) => `${a.os}/${a.arch}`).join(" · ") || "—"}
                    </TableCell>
                    <TableCell>
                      {release.verified ? (
                        <StatusPill status="ok" className="w-[74px] justify-center">
                          verified
                        </StatusPill>
                      ) : (
                        <span className="flex items-center gap-1.5 text-xs text-error">
                          <ShieldAlert className="size-3.5 shrink-0" />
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
                        <ArrowUpCircle className="size-3.5" />
                        Roll out
                      </Button>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </FrameTable>
        </QueryState>
      </Frame>

      <FleetTable fleet={fleet} />

      {rollouts.length > 0 && (
        <Frame
          crumbs={["fleet", "rollout history"]}
          right={<Meta parts={[`${rollouts.length} rollout${rollouts.length === 1 ? "" : "s"}`]} />}
        >
          <ul className="-mx-1 space-y-0.5">
            {rollouts.map((r) => {
              const active = shownId === r.id;
              return (
                <li key={r.id}>
                  <button
                    type="button"
                    aria-pressed={active}
                    onClick={() => setSelectedId(r.id)}
                    className={cn(
                      "flex h-9 w-full items-center gap-3 rounded-md px-2 text-left text-xs transition-colors duration-200 hover:bg-elev-3",
                      active && "bg-elev-3",
                    )}
                  >
                    <History className="size-3.5 shrink-0 text-fg-subtle" />
                    <span className={cn("truncate tabular-nums", active ? "text-foreground" : "text-muted-foreground")}>
                      {r.targetVersion}
                    </span>
                    <span className="ml-auto hidden whitespace-nowrap tabular-nums text-[11px] text-fg-subtle sm:inline">
                      {r.counts.applied} applied of {r.counts.total}
                      {r.failures > 0 && <span className="text-error"> · {r.failures} failed</span>}
                      {" · "}
                      {relativeTime(r.createdAt)}
                    </span>
                    <StatusPill status={ROLLOUT_TONE[r.status]} className="w-[74px] justify-center max-sm:ml-auto">
                      {r.status}
                    </StatusPill>
                  </button>
                </li>
              );
            })}
          </ul>
        </Frame>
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
    <Frame
      crumbs={["fleet", "agent versions"]}
      right={
        <Meta
          parts={[
            groups.length === 1
              ? `all ${fleet.length} host${fleet.length === 1 ? "" : "s"} on one version`
              : `${fleet.length} hosts · ${groups.length} versions`,
          ]}
        />
      }
    >
      <ul className="space-y-2">
        {groups.map(([version, count]) => {
          const isLatest = version === latest;
          return (
            <li key={version} className="flex items-center gap-3 text-xs">
              <span className={cn("w-32 shrink-0 truncate tabular-nums", isLatest ? "text-foreground" : "text-muted-foreground")}>
                {version}
              </span>
              <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-elev-3">
                <div
                  className={cn(
                    "h-full rounded-full transition-[width] duration-700 ease-out-expo",
                    isLatest ? "bg-ok" : "bg-fg-subtle/50",
                  )}
                  style={{ width: `${(count / fleet.length) * 100}%` }}
                />
              </div>
              <span className="w-10 shrink-0 text-right tabular-nums text-muted-foreground">{count}</span>
              <span className="w-[74px] shrink-0">
                {isLatest && (
                  <StatusPill status="ok" className="w-[74px] justify-center">
                    latest
                  </StatusPill>
                )}
              </span>
            </li>
          );
        })}
      </ul>
    </Frame>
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
      <Frame crumbs={["fleet", "rollouts"]}>
        <p className="flex items-center gap-2 text-xs text-fg-subtle">
          <Loader2 className="size-3.5 animate-spin" /> Loading rollout…
        </p>
      </Frame>
    );
  }

  const liveStatus = rollout.status === "running" || rollout.status === "paused";

  return (
    <Frame
      crumbs={["fleet", "rollouts", rollout.targetVersion]}
      right={<StatusPill status={ROLLOUT_TONE[rollout.status]}>{rollout.status}</StatusPill>}
    >
      <div className="flex flex-wrap items-center gap-3">
        <div className="min-w-0 space-y-0.5">
          <p className="text-[13px] font-medium text-foreground">Rollout to {rollout.targetVersion}</p>
          <Meta
            parts={[
              `stages ${rollout.stages.join(" → ")}%`,
              `soak ${rollout.soakMinutes} min`,
              `pauses after ${rollout.maxFailures} failure${rollout.maxFailures === 1 ? "" : "s"}`,
              `started ${relativeTime(rollout.createdAt)}`,
            ]}
          />
        </div>
        <div className="ml-auto flex items-center gap-2">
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
              <Pause className="size-3.5" /> Pause
            </Button>
          )}
          {rollout.status === "paused" && (
            <Button size="sm" onClick={() => setResumeOpen(true)}>
              <Play className="size-3.5" /> Resume
            </Button>
          )}
          {liveStatus && (
            <Button size="sm" variant="outline" onClick={() => setConfirmCancel(true)}>
              <XCircle className="size-3.5" /> Cancel
            </Button>
          )}
          {onClose && (
            <Button size="sm" variant="ghost" onClick={onClose}>
              Close
            </Button>
          )}
        </div>
      </div>

      {rollout.statusReason && <Notice>{rollout.statusReason}</Notice>}

      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        {rollout.stageProgress.map((stage) => {
          const current = liveStatus && stage.index === rollout.currentStage;
          const settled = stage.total > 0 && stage.pending === 0 && stage.upgrading === 0;
          return (
            <Panel
              key={stage.index}
              title={`Stage ${stage.index + 1}`}
              meta={current ? "current" : `${stage.percent}%`}
              className={cn(current && "border-border-strong bg-elev-3")}
            >
              {stage.total === 0 ? (
                <p className="text-[11px] text-fg-subtle">No nodes — fleet too small</p>
              ) : (
                <>
                  <ProgressBar
                    pct={(stage.applied / stage.total) * 100}
                    done={settled && stage.failed === 0}
                  />
                  <p className="mt-2 tabular-nums text-[11px] text-fg-subtle">
                    {stage.applied}/{stage.total} applied
                    {stage.upgrading > 0 && ` · ${stage.upgrading} upgrading`}
                    {stage.failed > 0 && <span className="text-error"> · {stage.failed} failed</span>}
                    {stage.skipped > 0 && ` · ${stage.skipped} skipped`}
                  </p>
                  {/* the engine advances as soon as a soak ends, so a settled current stage IS soaking */}
                  {current && rollout.status === "running" && settled && stage.soakEndsAt && (
                    <p className="tabular-nums text-[11px] text-fg-subtle">
                      soaking until {new Date(stage.soakEndsAt).toLocaleTimeString()}
                    </p>
                  )}
                </>
              )}
            </Panel>
          );
        })}
      </div>

      <FrameTable>
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>node</TableHead>
              <TableHead className="text-right">stage</TableHead>
              <TableHead>version</TableHead>
              <TableHead>status</TableHead>
              <TableHead>detail</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {(rollout.nodes ?? []).map((n) => (
              <TableRow key={n.nodeId}>
                <TableCell className="text-xs text-foreground">{n.name}</TableCell>
                <TableCell className="text-right text-xs tabular-nums text-muted-foreground">{n.stage + 1}</TableCell>
                <TableCell className="text-xs tabular-nums text-muted-foreground">
                  {n.fromVersion ?? "?"}
                  {n.currentVersion && n.currentVersion !== n.fromVersion && (
                    <>
                      <span className="text-fg-subtle"> → </span>
                      {n.currentVersion}
                    </>
                  )}
                </TableCell>
                <TableCell>
                  <StatusPill status={NODE_TONE[n.status]} className="w-[74px] justify-center">
                    {n.status === "rolled_back" ? "rolled back" : n.status}
                  </StatusPill>
                </TableCell>
                <TableCell className={cn("max-w-md text-[11px]", n.error ? "text-error" : "text-fg-subtle")}>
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
      </FrameTable>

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
    </Frame>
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
            {resume.isPending && <Loader2 className="size-3.5 animate-spin" />}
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
              {!stages && <p className="text-xs text-error">Ascending whole percentages ending at 100.</p>}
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
            <details className="rounded-lg border border-border bg-elev-2 p-3">
              <summary className="cursor-pointer text-[13px] text-muted-foreground">
                {excluded.length} host{excluded.length === 1 ? "" : "s"} will not be touched
              </summary>
              <ul className="mt-2 space-y-1 text-xs">
                {excluded.map(({ node, reason }) => (
                  <li key={node.nodeId}>
                    <span className="text-foreground">{node.name}</span>{" "}
                    <span className="text-fg-subtle">— {reason}</span>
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
            {create.isPending && <Loader2 className="size-3.5 animate-spin" />}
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
    <Frame
      crumbs={["fleet", "hosts"]}
      right={<Meta parts={[`${fleet.length} host${fleet.length === 1 ? "" : "s"}`, blocked > 0 && `${blocked} blocked`]} />}
    >
      <p className="text-[11px] text-fg-subtle">
        {blocked === 0
          ? "Every host can upgrade itself."
          : `${blocked} of ${fleet.length} cannot be upgraded by a rollout — the reason is beside each.`}
      </p>
      <FrameTable>
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>node</TableHead>
              <TableHead>status</TableHead>
              <TableHead>agent</TableHead>
              <TableHead>platform</TableHead>
              <TableHead>upgradable</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {fleet.map((n) => (
              <TableRow key={n.nodeId}>
                <TableCell className="text-xs text-foreground">
                  <span className="inline-flex items-center gap-2">
                    <Server className="size-3.5 shrink-0 text-fg-subtle" />
                    {n.name}
                  </span>
                </TableCell>
                <TableCell>
                  <StatusPill status={nodeStatus(n.status)} className="w-[74px] justify-center">
                    {n.status}
                  </StatusPill>
                </TableCell>
                <TableCell className="text-xs tabular-nums text-muted-foreground">{n.agentVersion ?? "—"}</TableCell>
                <TableCell className="text-[11px] tabular-nums text-fg-subtle">
                  {n.platform}
                  {n.agentOs && ` · ${n.agentOs}/${n.agentArch}`}
                </TableCell>
                <TableCell className="text-xs">
                  {n.reason ? (
                    <span className="text-muted-foreground">{n.reason}</span>
                  ) : (
                    <span className="inline-flex items-center gap-1.5 text-ok">
                      <CheckCircle2 className="size-3.5" /> yes
                    </span>
                  )}
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </FrameTable>
    </Frame>
  );
}

/** Warning line — a 12% warn tint, never a coloured card. */
function Notice({ children }: { children: React.ReactNode }) {
  return (
    <p className="flex items-start gap-2 rounded-md bg-warn/12 px-2.5 py-2 text-xs text-warn">
      <AlertTriangle className="mt-0.5 size-3.5 shrink-0" />
      <span>{children}</span>
    </p>
  );
}
