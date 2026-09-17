"use client";

// What is running on this host, and whether the host can take more.
//
// The Overview charts four percentages, which answers "is this machine busy" and
// never "can it take another service": 80% of two cores and 80% of sixty-four are the
// same number and a different decision. So everything here is consumption placed
// against CAPACITY — cores, total memory, the load average divided by the core count —
// and every figure the agent could not measure reads as "not reported" rather than as
// a zero, because "nothing is using memory" and "nobody looked" are different answers.

import { useMemo } from "react";
import { AlertTriangle, Boxes, Cpu, Gauge, HardDrive, MemoryStick } from "lucide-react";

import { QueryState } from "@/components/api/QueryState";
import { Badge } from "@/components/ui/badge";
import { Separator } from "@/components/ui/separator";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { useNodeContainers, useNodeMetrics } from "@/hooks/api/useInfra";
import type {
  InfraNode,
  NodeContainer,
  NodeHost,
  NodeProcess,
} from "@/lib/api/endpoints/infra";
import { normalizePoints, relativeTime } from "@/lib/infra-format";
import { cn } from "@/lib/utils";

// ---------------------------------------------------------------------------
// formatting
// ---------------------------------------------------------------------------

function mb(value: number | undefined | null): string {
  if (value == null || !Number.isFinite(value)) return "—";
  if (value >= 1024) return `${(value / 1024).toFixed(value >= 10240 ? 0 : 1)} GB`;
  return `${Math.round(value)} MB`;
}

function pct(value: number | undefined | null, digits = 0): string {
  if (value == null || !Number.isFinite(value)) return "—";
  return `${value.toFixed(digits)}%`;
}

function uptime(iso: string | undefined): string {
  if (!iso) return "—";
  const ms = Date.now() - Date.parse(iso);
  if (!Number.isFinite(ms) || ms < 0) return "—";
  const min = Math.floor(ms / 60_000);
  if (min < 60) return `${min}m`;
  const hr = Math.floor(min / 60);
  if (hr < 48) return `${hr}h`;
  return `${Math.floor(hr / 24)}d`;
}

/**
 * Numeric-segment compare, because a string compare puts "2.10.0" before "2.4.0" and
 * would tell somebody on a newer agent to upgrade.
 */
function agentAtLeast(version: string | null, target: string): boolean {
  if (!version) return false;
  const a = version.split(".").map((n) => Number.parseInt(n, 10));
  const b = target.split(".").map((n) => Number.parseInt(n, 10));
  for (let i = 0; i < Math.max(a.length, b.length); i += 1) {
    const x = Number.isFinite(a[i]) ? a[i] : 0;
    const y = Number.isFinite(b[i]) ? b[i] : 0;
    if (x !== y) return x > y;
  }
  return true;
}

function containerStateClass(status: string, health?: string): string {
  if (health === "unhealthy") return "border-destructive text-destructive";
  if (status === "running") {
    return health === "starting"
      ? "border-amber-500 text-amber-500"
      : "border-emerald-500 text-emerald-500";
  }
  if (status === "restarting") return "border-amber-500 text-amber-500";
  if (status === "dead" || status === "exited") return "border-border text-muted-foreground";
  return "border-border text-muted-foreground";
}

// ---------------------------------------------------------------------------
// the verdict
// ---------------------------------------------------------------------------

type Pressure = "comfortable" | "tight" | "saturated" | "unknown";

const PRESSURE_CLASS: Record<Pressure, string> = {
  comfortable: "border-emerald-500 text-emerald-500",
  tight: "border-amber-500 text-amber-500",
  saturated: "border-destructive text-destructive",
  unknown: "border-border text-muted-foreground",
};

/**
 * Headroom, stated in one line. The inputs are deliberately the two that mean
 * something without a baseline: run-queue per core (load average is the only signal
 * that reads above 100% and so is the only one that can say "more work arrived than
 * this machine can do") and memory used, which has no elasticity at all.
 *
 * Disk is left out on purpose — a full disk is an incident, not a capacity ceiling for
 * one more service, and it already has its own chart further down the Overview.
 */
function assessPressure(args: {
  host: NodeHost | null;
  cpuPct: number | null;
  memPct: number | null;
}): { level: Pressure; headline: string; reasons: string[] } {
  const { host, cpuPct, memPct } = args;
  const cores = host?.cpuCores;
  const load1 = host?.loadAvg?.[0];
  const perCore = cores && cores > 0 && load1 != null ? load1 / cores : null;

  const reasons: string[] = [];
  // a holder rather than a `let`: control-flow analysis does not follow a closure's
  // writes and would narrow the variable to the literal it was initialised with
  const state: { level: Pressure } = { level: "unknown" };
  const RANK: Pressure[] = ["unknown", "comfortable", "tight", "saturated"];
  const raise = (next: Pressure) => {
    if (RANK.indexOf(next) > RANK.indexOf(state.level)) state.level = next;
  };

  if (perCore != null) {
    if (perCore >= 1) {
      raise("saturated");
      reasons.push(
        `run queue is ${load1!.toFixed(2)} on ${cores} core${cores === 1 ? "" : "s"} — work is waiting for CPU`,
      );
    } else if (perCore >= 0.7) {
      raise("tight");
      reasons.push(`run queue is ${load1!.toFixed(2)} on ${cores} core${cores === 1 ? "" : "s"}`);
    } else {
      raise("comfortable");
      reasons.push(`run queue is ${load1!.toFixed(2)} on ${cores} core${cores === 1 ? "" : "s"}`);
    }
  } else if (cpuPct != null) {
    // no load average (a Windows agent, or one older than 2.4.0): the percentage is
    // all there is, and it cannot distinguish "busy" from "oversubscribed"
    if (cpuPct >= 90) raise("saturated");
    else if (cpuPct >= 75) raise("tight");
    else raise("comfortable");
    reasons.push(`CPU is at ${pct(cpuPct)} (no load average reported, so queueing is invisible)`);
  }

  if (memPct != null) {
    if (memPct >= 90) {
      raise("saturated");
      reasons.push(`memory is at ${pct(memPct)} — the next allocation is what fails`);
    } else if (memPct >= 80) {
      raise("tight");
      reasons.push(`memory is at ${pct(memPct)}`);
    } else {
      raise("comfortable");
      reasons.push(`memory is at ${pct(memPct)}`);
    }
  }

  const headline =
    state.level === "saturated"
      ? "No headroom — do not place more here"
      : state.level === "tight"
        ? "Little headroom — size the next thing carefully"
        : state.level === "comfortable"
          ? "Room for more"
          : "Capacity unknown";
  return { level: state.level, headline, reasons };
}

// ---------------------------------------------------------------------------

export function NodeWorkload({ node }: { node: InfraNode }) {
  const query = useNodeContainers(node.id);
  // the latest point of the series the Overview already charts, reused rather than
  // re-derived: two screens disagreeing about the current CPU of one host is worse than
  // either number being slightly stale
  const cpuSeries = useNodeMetrics(node.id, { metric: "cpu", range: "15m" });
  const memSeries = useNodeMetrics(node.id, { metric: "memory", range: "15m" });

  const host = query.data?.host ?? node.host ?? null;
  const containers = useMemo(
    () => [...(query.data?.items ?? [])].sort((a, b) => b.cpuPct - a.cpuPct || b.memMb - a.memMb),
    [query.data],
  );
  const processes = query.data?.processes ?? null;

  const cpuNow = latestValue(cpuSeries.data?.points);
  const memNow = latestValue(memSeries.data?.points);

  const running = containers.filter((c) => c.status === "running");
  // what the containers account for, so the gap between this and the host figure is
  // visible: on most hosts the difference IS the answer ("the platform is not the thing
  // using this machine")
  const containerCpu = running.reduce((sum, c) => sum + c.cpuPct, 0);
  const containerMem = running.reduce((sum, c) => sum + c.memMb, 0);

  const pressure = assessPressure({ host, cpuPct: cpuNow, memPct: memNow });

  return (
    <div className="space-y-5">
      <Verdict
        pressure={pressure}
        host={host}
        stale={query.data?.stale ?? node.status === "offline"}
        reportedAt={query.data?.reportedAt ?? node.lastSeenAt}
        agentVersion={node.agentVersion}
      />

      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <NodeCapacityGauges node={node} host={host} />
        <CapacityCard
          icon={Boxes}
          label="Containers"
          value={`${running.length}`}
          detail={
            containers.length > running.length
              ? `${containers.length - running.length} stopped · ${pct(containerCpu, 0)} CPU · ${mb(containerMem)}`
              : `${pct(containerCpu, 0)} CPU · ${mb(containerMem)}`
          }
        />
      </div>

      <Separator />

      <section className="space-y-3">
        <div>
          <h3 className="text-sm font-semibold">Containers</h3>
          <p className="text-xs text-muted-foreground">
            Busiest first. CPU is a percentage of ONE core, so a container on a{" "}
            {host?.cpuCores ?? "multi"}-core host can read above 100 — the share column is what it
            costs the machine.
          </p>
        </div>

        <QueryState
          isLoading={query.isLoading}
          isError={query.isError}
          error={query.error}
          isEmpty={containers.length === 0}
          emptyIcon={Boxes}
          emptyTitle="No containers reported"
          emptyText="This host is not running Docker, or the agent cannot reach the socket. Processes below still show what it is doing."
          onRetry={() => query.refetch()}
        >
          <ContainerTable containers={containers} host={host} />
        </QueryState>
      </section>

      <Separator />

      <section className="space-y-3">
        <div>
          <h3 className="text-sm font-semibold">Top processes</h3>
          <p className="text-xs text-muted-foreground">
            Everything the host is running, container or not — the answer for a machine that
            deploys with pm2 or systemd. CPU is measured over the last heartbeat, not averaged
            over the life of the process. Only the executable name is collected; a command line
            can carry credentials.
          </p>
        </div>

        <QueryState
          isLoading={query.isLoading}
          isError={query.isError}
          error={query.error}
          isEmpty={!processes || processes.length === 0}
          emptyIcon={Gauge}
          emptyTitle="No process report"
          emptyText={
            node.agentVersion && !agentAtLeast(node.agentVersion, "2.4.0")
              ? `Agent ${node.agentVersion} does not report processes. Upgrade to 2.4.0 or later.`
              : "The agent could not read /proc on this host — a Windows agent reports containers only."
          }
          onRetry={() => query.refetch()}
        >
          <ProcessTable processes={processes ?? []} host={host} />
        </QueryState>
      </section>
    </div>
  );
}

// ---------------------------------------------------------------------------

function Verdict({
  pressure,
  host,
  stale,
  reportedAt,
  agentVersion,
}: {
  pressure: ReturnType<typeof assessPressure>;
  host: NodeHost | null;
  stale: boolean;
  reportedAt: string | null;
  agentVersion: string | null;
}) {
  return (
    <div className="space-y-2 rounded-lg border border-border/60 p-4">
      <div className="flex flex-wrap items-center gap-2">
        <Badge variant="outline" className={PRESSURE_CLASS[pressure.level]}>
          {pressure.level}
        </Badge>
        <span className="text-sm font-medium">{pressure.headline}</span>
        <span className="ml-auto text-xs text-muted-foreground">
          reported {relativeTime(reportedAt)}
        </span>
      </div>

      {pressure.reasons.length > 0 && (
        <p className="text-xs text-muted-foreground">{pressure.reasons.join(" · ")}.</p>
      )}

      {/* a stopped agent keeps its last report forever; rendering it as current is a lie */}
      {stale && (
        <p className="flex items-start gap-2 text-xs text-amber-500">
          <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
          The agent stopped reporting. Everything below is the last snapshot it sent, not what
          is running now.
        </p>
      )}

      {!host && (
        <p className="flex items-start gap-2 text-xs text-muted-foreground">
          <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-amber-500" />
          {agentVersion
            ? `Agent ${agentVersion} reports no core count or total memory, so a percentage here cannot be turned into headroom. Upgrade to 2.4.0 or later.`
            : "This node has never reported its capacity."}
        </p>
      )}
    </div>
  );
}

function CapacityCard({
  icon: Icon,
  label,
  value,
  detail,
}: {
  icon: typeof Cpu;
  label: string;
  value: string;
  detail: string;
}) {
  return (
    <div className="space-y-2 rounded-lg border border-border/60 p-3">
      <div className="flex items-center gap-2 text-xs uppercase tracking-wide text-muted-foreground">
        <Icon className="h-3.5 w-3.5" />
        {label}
      </div>
      <p className="font-mono text-xl">{value}</p>
      <p className="text-xs text-muted-foreground">{detail}</p>
    </div>
  );
}

/**
 * CPU · memory · disk as three dials, each read against the host's capacity. Returned
 * as a fragment so the caller's grid decides the columns — the Workload section puts a
 * containers tile beside them, the overview page does not. The 15m queries share keys
 * with `NodeWorkload`'s, so mounting both costs no extra request.
 */
export function NodeCapacityGauges({ node, host: hostOverride }: { node: InfraNode; host?: NodeHost | null }) {
  const cpuSeries = useNodeMetrics(node.id, { metric: "cpu", range: "15m" });
  const memSeries = useNodeMetrics(node.id, { metric: "memory", range: "15m" });
  const diskSeries = useNodeMetrics(node.id, { metric: "disk", range: "15m" });
  const host = hostOverride ?? node.host ?? null;
  const cpuNow = latestValue(cpuSeries.data?.points);
  const memNow = latestValue(memSeries.data?.points);
  const diskNow = latestValue(diskSeries.data?.points);

  return (
    <>
      <CapacityGauge
        icon={Cpu}
        label="CPU"
        value={cpuNow}
        detail={
          host?.cpuCores
            ? `${host.cpuCores} core${host.cpuCores === 1 ? "" : "s"}${
                host.loadAvg?.length
                  ? ` · load ${host.loadAvg.map((n) => n.toFixed(2)).join(" / ")}`
                  : ""
              }`
            : "core count not reported"
        }
        used={
          host?.cpuCores && cpuNow != null
            ? `${((cpuNow / 100) * host.cpuCores).toFixed(1)} cores`
            : null
        }
        free={
          host?.cpuCores && cpuNow != null
            ? `${((1 - cpuNow / 100) * host.cpuCores).toFixed(1)} cores`
            : null
        }
        freeLabel="Idle"
      />
      <CapacityGauge
        icon={MemoryStick}
        label="Memory"
        value={memNow}
        detail={host?.memTotalMb ? `${mb(host.memTotalMb)} total` : "total memory not reported"}
        used={host?.memTotalMb && memNow != null ? mb((memNow / 100) * host.memTotalMb) : null}
        free={
          host?.memTotalMb && memNow != null ? mb((1 - memNow / 100) * host.memTotalMb) : null
        }
      />
      <CapacityGauge
        icon={HardDrive}
        label="Disk"
        value={diskNow}
        detail={host?.diskTotalGb ? `${host.diskTotalGb.toFixed(0)} GB total` : "size not reported"}
        used={
          host?.diskTotalGb && diskNow != null
            ? `${((diskNow / 100) * host.diskTotalGb).toFixed(0)} GB`
            : null
        }
        free={
          host?.diskTotalGb && diskNow != null
            ? `${((1 - diskNow / 100) * host.diskTotalGb).toFixed(0)} GB`
            : null
        }
      />
    </>
  );
}

/** Last bucket that reported — a date_histogram pads the tail of the window with zeroes. */
function latestValue(points: unknown[] | undefined): number | null {
  const normalized = normalizePoints(points ?? []);
  for (let i = normalized.length - 1; i >= 0; i -= 1) {
    if (normalized[i].value !== 0) return normalized[i].value;
  }
  return normalized.at(-1)?.value ?? null;
}

// ---------------------------------------------------------------------------
// speedometer
// ---------------------------------------------------------------------------

const GAUGE_TICKS = 48;
// 270° of dial, open at the bottom: 0° is twelve o'clock, clockwise positive
const GAUGE_START = -135;
const GAUGE_SWEEP = 270;

/**
 * Green → amber → red along the dial. Each segment keeps the colour of its POSITION,
 * so the scale reads even where it is unlit; the hue runs 142 → 0 in HSL, which passes
 * through amber near 75% — the point where the verdict starts calling a host tight.
 */
function gaugeColour(position: number): string {
  const t = Math.max(0, Math.min(1, position));
  return `hsl(${Math.round(142 * (1 - t))} 72% 48%)`;
}

/**
 * A segmented dial for one 0–100 figure. Lit segments run green to red by position
 * (`gaugeColour`), unlit ones keep a faint trace of theirs. No value lights nothing and reads "—" — an empty
 * dial is "not reported", never 0%.
 */
function CapacityGauge({
  icon: Icon,
  label,
  value,
  detail,
  used,
  free,
  freeLabel = "Free",
}: {
  icon: typeof Cpu;
  label: string;
  value: number | null;
  detail: string;
  used: string | null;
  free: string | null;
  freeLabel?: string;
}) {
  const clamped = value == null ? null : Math.max(0, Math.min(100, value));
  const lit = clamped == null ? 0 : Math.round((clamped / 100) * GAUGE_TICKS);
  const needle = clamped == null ? null : gaugeColour(clamped / 100);

  return (
    <div className="flex flex-col items-center rounded-xl border border-border/60 bg-card px-4 pt-4 pb-3">
      <div className="relative aspect-square w-full max-w-[220px]">
        <svg viewBox="0 0 200 200" className="h-full w-full" role="img" aria-label={`${label} ${pct(value, 1)}`}>
          {Array.from({ length: GAUGE_TICKS }, (_, i) => {
            const angle = ((GAUGE_START + (GAUGE_SWEEP * i) / (GAUGE_TICKS - 1)) * Math.PI) / 180;
            const sin = Math.sin(angle);
            const cos = Math.cos(angle);
            const on = i < lit;
            const colour = gaugeColour(i / (GAUGE_TICKS - 1));
            return (
              <line
                key={i}
                x1={100 + 68 * sin}
                y1={100 - 68 * cos}
                x2={100 + 92 * sin}
                y2={100 - 92 * cos}
                strokeWidth={5.5}
                strokeLinecap="round"
                stroke={colour}
                strokeOpacity={on ? 1 : 0.15}
              />
            );
          })}
        </svg>
        <div className="absolute inset-0 flex flex-col items-center justify-center gap-1">
          <div className="mb-1 flex h-10 w-10 items-center justify-center rounded-full bg-muted">
            <Icon className="h-4 w-4 text-muted-foreground" />
          </div>
          <span className="text-xs text-muted-foreground">{label}</span>
          <span className="font-mono text-lg font-semibold leading-none">{pct(value, 1)}</span>
        </div>
      </div>

      <div className="-mt-2 flex flex-wrap items-center justify-center gap-x-4 gap-y-1 text-xs">
        <span className="flex items-center gap-1.5">
          <span
            className="h-2 w-2 rounded-full bg-muted-foreground/40"
            style={needle ? { background: needle } : undefined}
            aria-hidden
          />
          <span className="text-muted-foreground">Used</span>
          <span className="font-mono">{used ?? "—"}</span>
        </span>
        <span className="flex items-center gap-1.5">
          <span className="h-2 w-2 rounded-full bg-muted-foreground/25" aria-hidden />
          <span className="text-muted-foreground">{freeLabel}</span>
          <span className="font-mono">{free ?? "—"}</span>
        </span>
      </div>
      <p className="mt-2 w-full rounded-md bg-muted/50 px-2 py-1.5 text-center text-xs text-muted-foreground">
        {detail}
      </p>
    </div>
  );
}

/** A 0–100 bar that colours itself at the thresholds the verdict uses. */
function Meter({ value, className }: { value: number; className?: string }) {
  const clamped = Math.max(0, Math.min(100, value));
  const tone =
    clamped >= 90 ? "bg-destructive" : clamped >= 75 ? "bg-amber-500" : "bg-emerald-500";
  return (
    <div className={cn("h-1.5 w-full overflow-hidden rounded-full bg-muted", className)}>
      <div className={cn("h-full rounded-full", tone)} style={{ width: `${clamped}%` }} />
    </div>
  );
}

function ContainerTable({
  containers,
  host,
}: {
  containers: NodeContainer[];
  host: NodeHost | null;
}) {
  const cores = host?.cpuCores ?? null;
  const totalMem = host?.memTotalMb ?? null;

  return (
    <div className="overflow-x-auto rounded-md border border-border/60">
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead>Container</TableHead>
            <TableHead>State</TableHead>
            <TableHead className="text-right">CPU</TableHead>
            <TableHead className="w-40">Share of host</TableHead>
            <TableHead className="text-right">Memory</TableHead>
            <TableHead className="w-40">Of its limit</TableHead>
            <TableHead className="text-right">Restarts</TableHead>
            <TableHead className="text-right">Up</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {containers.map((c) => {
            // percent of the WHOLE machine: cpuPct is per-core, so a 4-core host turns
            // 200% into "half the box"
            const cpuShare = cores ? c.cpuPct / cores : null;
            const memShare = totalMem ? (c.memMb / totalMem) * 100 : null;
            const limitShare = c.memLimitMb ? (c.memMb / c.memLimitMb) * 100 : null;
            return (
              <TableRow key={c.id}>
                <TableCell className="max-w-[22rem]">
                  <p className="truncate font-medium">{c.name || c.id}</p>
                  <p className="truncate text-xs text-muted-foreground">{c.image}</p>
                </TableCell>
                <TableCell>
                  <Badge variant="outline" className={containerStateClass(c.status, c.health)}>
                    {c.health && c.health !== "healthy" ? `${c.status} · ${c.health}` : c.status}
                  </Badge>
                </TableCell>
                <TableCell className="text-right font-mono">{pct(c.cpuPct, 1)}</TableCell>
                <TableCell>
                  {cpuShare == null ? (
                    <span className="text-xs text-muted-foreground">—</span>
                  ) : (
                    <div className="space-y-1">
                      <Meter value={cpuShare} />
                      <span className="text-xs text-muted-foreground">{pct(cpuShare, 1)}</span>
                    </div>
                  )}
                </TableCell>
                <TableCell className="text-right font-mono">{mb(c.memMb)}</TableCell>
                <TableCell>
                  {limitShare == null ? (
                    // no cgroup limit means this container is bounded by the HOST, which
                    // is the one that can take the machine down — say so, do not blank it
                    <span className="text-xs text-muted-foreground">
                      no limit{memShare != null ? ` · ${pct(memShare, 1)} of host` : ""}
                    </span>
                  ) : (
                    <div className="space-y-1">
                      <Meter value={limitShare} />
                      <span className="text-xs text-muted-foreground">
                        {pct(limitShare, 0)} of {mb(c.memLimitMb)}
                      </span>
                    </div>
                  )}
                </TableCell>
                <TableCell
                  className={cn(
                    "text-right font-mono",
                    c.restarts > 0 ? "text-amber-500" : "text-muted-foreground",
                  )}
                >
                  {c.restarts}
                </TableCell>
                <TableCell className="text-right text-xs text-muted-foreground">
                  {uptime(c.startedAt)}
                </TableCell>
              </TableRow>
            );
          })}
        </TableBody>
      </Table>
    </div>
  );
}

function ProcessTable({ processes, host }: { processes: NodeProcess[]; host: NodeHost | null }) {
  const cores = host?.cpuCores ?? null;
  return (
    <div className="overflow-x-auto rounded-md border border-border/60">
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead>Process</TableHead>
            <TableHead className="text-right">PID</TableHead>
            <TableHead className="text-right">CPU</TableHead>
            <TableHead className="w-40">Share of host</TableHead>
            <TableHead className="text-right">Memory</TableHead>
            <TableHead className="w-40">Of host memory</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {processes.map((p) => {
            const cpuShare = cores ? p.cpuPct / cores : null;
            return (
              <TableRow key={p.pid}>
                <TableCell className="font-medium">{p.name}</TableCell>
                <TableCell className="text-right font-mono text-xs text-muted-foreground">
                  {p.pid}
                </TableCell>
                <TableCell className="text-right font-mono">{pct(p.cpuPct, 1)}</TableCell>
                <TableCell>
                  {cpuShare == null ? (
                    <span className="text-xs text-muted-foreground">—</span>
                  ) : (
                    <div className="space-y-1">
                      <Meter value={cpuShare} />
                      <span className="text-xs text-muted-foreground">{pct(cpuShare, 1)}</span>
                    </div>
                  )}
                </TableCell>
                <TableCell className="text-right font-mono">{mb(p.memMb)}</TableCell>
                <TableCell>
                  <div className="space-y-1">
                    <Meter value={p.memPct} />
                    <span className="text-xs text-muted-foreground">{pct(p.memPct, 1)}</span>
                  </div>
                </TableCell>
              </TableRow>
            );
          })}
        </TableBody>
      </Table>
    </div>
  );
}
