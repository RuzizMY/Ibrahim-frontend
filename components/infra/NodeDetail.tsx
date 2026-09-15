"use client";

// Everything about one node, as a page body rather than a dialog. The tabs here
// hold a terminal, a file browser and a command console — long-lived, scrolling,
// keyboard-driven surfaces that a modal was always the wrong container for.

import { useEffect, useMemo, useState } from "react";
import { createPortal } from "react-dom";
import Link from "next/link";
import { Copy, ExternalLink, Loader2, Maximize2, Minimize2, ShieldAlert } from "lucide-react";
import {
  Area,
  AreaChart,
  ReferenceLine,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";

import { QueryState } from "@/components/api/QueryState";
import { toast } from "@/components/api/toast";
import { CommandConsole } from "@/components/infra/CommandConsole";
import { CommandHistory } from "@/components/infra/CommandHistory";
import { FileBrowser } from "@/components/infra/FileBrowser";
import { NodePolicyEditor } from "@/components/infra/NodePolicyEditor";
import { NodeTerminal } from "@/components/infra/NodeTerminal";
import { NodeWorkload } from "@/components/infra/NodeWorkload";
import { ServicePriorityEditor } from "@/components/infra/ServicePriorityEditor";
import { CollectorStatus } from "@/components/telemetry/CollectorStatus";
import { LogScopeBar, logScopeFor, logsHref } from "@/components/telemetry/LogScopeBar";
import { LogsExplorer } from "@/components/telemetry/LogsExplorer";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Separator } from "@/components/ui/separator";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { useNodeCredential, useNodeMetrics, useRotateNodeCert } from "@/hooks/api/useInfra";
import { useResourceEvents } from "@/hooks/api/useTelemetry";
import { EVENT_KIND_LABEL, NODE_EVENT_KINDS, NODE_MARKER_EVENT_KINDS } from "@/lib/api/endpoints/telemetry";
import { isApiError } from "@/lib/api";
import type { InfraNode, InfraRange, NodeMetric } from "@/lib/api/endpoints/infra";
import { useLayoutStore } from "@/lib/store";
import {
  formatClock,
  formatStamp,
  normalizePoints,
  relativeTime,
  statusColor,
} from "@/lib/infra-format";

const RANGES: InfraRange[] = ["15m", "1h", "6h", "24h", "7d"];

/**
 * The `/logs` scope bar with this host locked in: only the Source toggles show, and
 * "Open in Logs" carries the same node + source over as `?node=&source=`.
 *
 * "Full screen" lifts the explorer into a layer over the whole app. Not a modal Sheet:
 * a log row opens its detail in the layout's right panel, and a modal dialog would make
 * that panel inert underneath it. This layer sits at z-30, under the panel (z-40/z-50),
 * so row details still open on top of it.
 */
function NodeLogs({ node }: { node: InfraNode }) {
  const [sourceId, setSourceId] = useState<string | null>(null);
  const [expanded, setExpanded] = useState(false);
  const selection = { nodeId: node.id, sourceId };
  const { scope, scopeLabel } = logScopeFor(selection, () => node.name);

  useEffect(() => {
    if (!expanded) return;
    // capture phase, so this reads the panel state before AppLayout's Escape handler
    // closes it: the first Escape closes an open row detail, the next one this layer
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !useLayoutStore.getState().isRightPanelOpen) setExpanded(false);
    };
    window.addEventListener("keydown", onKey, { capture: true });
    return () => window.removeEventListener("keydown", onKey, { capture: true });
  }, [expanded]);

  const openInLogs = (
    <Link
      href={logsHref(selection)}
      className="inline-flex items-center gap-1 text-xs text-muted-foreground hover:text-foreground"
    >
      Open in Logs
      <ExternalLink className="h-3.5 w-3.5" />
    </Link>
  );

  // one explorer at a time — two would mean two live tails for the same host
  const explorer = (
    <>
      <LogScopeBar
        value={selection}
        onChange={(next) => setSourceId(next.sourceId)}
        nodeName={() => node.name}
        lockNode
      />
      <div className="min-h-0 flex-1 overflow-hidden">
        <LogsExplorer scope={scope} scopeLabel={scopeLabel} />
      </div>
    </>
  );

  return (
    <div className="space-y-2">
      <div className="flex items-center justify-end gap-3">
        {openInLogs}
        <Button variant="outline" size="sm" className="h-7" onClick={() => setExpanded(true)}>
          <Maximize2 className="h-3.5 w-3.5" />
          Full screen
        </Button>
      </div>
      <div className="flex h-[70vh] flex-col overflow-hidden rounded-md border border-border/60">
        {expanded ? (
          <div className="flex h-full flex-col items-center justify-center gap-2 text-sm text-muted-foreground">
            <Maximize2 className="h-5 w-5" />
            Logs are open in full screen
            <Button variant="outline" size="sm" onClick={() => setExpanded(false)}>
              Exit full screen
            </Button>
          </div>
        ) : (
          explorer
        )}
      </div>

      {expanded &&
        createPortal(
          <div
            role="dialog"
            aria-label={`Logs — ${node.name}`}
            className="fixed inset-0 z-30 flex flex-col bg-background animate-in fade-in duration-150"
          >
            <div className="flex items-center justify-between gap-3 border-b border-border/60 px-4 py-2">
              <div className="min-w-0">
                <h2 className="truncate text-sm font-semibold">Logs — {node.name}</h2>
                <p className="text-xs text-muted-foreground">Esc to exit full screen</p>
              </div>
              <div className="flex shrink-0 items-center gap-3">
                {openInLogs}
                <Button variant="outline" size="sm" className="h-7" onClick={() => setExpanded(false)}>
                  <Minimize2 className="h-3.5 w-3.5" />
                  Exit full screen
                </Button>
              </div>
            </div>
            {explorer}
          </div>,
          document.body,
        )}
    </div>
  );
}

/**
 * All four series the agent reports, drawn together. One metric at a time behind
 * a dropdown hid the thing an operator is actually looking for — CPU spiking while
 * memory is flat is a different incident from all four moving at once — so the
 * charts share a range and a time axis and can be read across.
 *
 * Units come from the agent: cpu/memory/disk are percentages, network is kbps.
 */
const SERIES: Array<{
  key: NodeMetric;
  label: string;
  colour: string;
  unit: "percent" | "kbps";
}> = [
  { key: "cpu", label: "CPU", colour: "var(--chart-1, #60a5fa)", unit: "percent" },
  { key: "memory", label: "Memory", colour: "var(--chart-2, #34d399)", unit: "percent" },
  { key: "disk", label: "Disk", colour: "var(--chart-3, #fbbf24)", unit: "percent" },
  { key: "network", label: "Network", colour: "var(--chart-4, #c084fc)", unit: "kbps" },
];

function formatValue(value: number, unit: "percent" | "kbps"): string {
  if (unit === "percent") return `${value.toFixed(1)}%`;
  if (value >= 1000) return `${(value / 1000).toFixed(2)} Mbps`;
  return `${value.toFixed(1)} kbps`;
}

export function NodeDetail({ node }: { node: InfraNode }) {
  return (
    <Tabs defaultValue="overview">
      <TabsList>
        <TabsTrigger value="overview">Overview</TabsTrigger>
        <TabsTrigger value="workload">Workload</TabsTrigger>
        <TabsTrigger value="commands">Commands</TabsTrigger>
        <TabsTrigger value="files">Files</TabsTrigger>
        <TabsTrigger value="terminal">Terminal</TabsTrigger>
        <TabsTrigger value="priority">Priority</TabsTrigger>
        <TabsTrigger value="policy">Policy</TabsTrigger>
        <TabsTrigger value="collectors">Collectors</TabsTrigger>
        <TabsTrigger value="logs">Logs</TabsTrigger>
        <TabsTrigger value="agent">Agent</TabsTrigger>
      </TabsList>

      <TabsContent value="overview" className="space-y-5 pt-4">
        <NodeOverview node={node} />
      </TabsContent>

      {/* Consumption against capacity. Separate from Overview on purpose: the charts
          there are four shapes over time, this is one question ("can it take more")
          answered from the latest sample, and interleaving them would bury it. */}
      <TabsContent value="workload" className="pt-4">
        <NodeWorkload node={node} />
      </TabsContent>

      <TabsContent value="commands" className="space-y-6 pt-4">
        <CommandConsole nodeId={node.id} nodeName={node.name} />
        <Separator />
        <div className="space-y-2">
          <h3 className="text-sm font-semibold">History</h3>
          <CommandHistory nodeId={node.id} />
        </div>
      </TabsContent>

      <TabsContent value="files" className="pt-4">
        <FileBrowser nodeId={node.id} />
      </TabsContent>

      <TabsContent value="terminal" className="pt-4">
        <NodeTerminal nodeId={node.id} />
      </TabsContent>

      <TabsContent value="priority" className="pt-4">
        <ServicePriorityEditor nodeId={node.id} />
      </TabsContent>

      <TabsContent value="policy" className="pt-4">
        <NodePolicyEditor nodeId={node.id} />
      </TabsContent>

      <TabsContent value="collectors" className="pt-4">
        <CollectorStatus nodeId={node.id} />
      </TabsContent>

      {/* PLAN_7 T2 — the same explorer as /logs, pinned to this host. Distinct from
          the Commands tab's `logs` action, which streams one container or unit live
          and keeps nothing; these lines are the durable, searchable copy. */}
      <TabsContent value="logs" className="pt-4">
        <NodeLogs node={node} />
      </TabsContent>

      <TabsContent value="agent" className="pt-4">
        <AgentCredentialPanel node={node} />
      </TabsContent>
    </Tabs>
  );
}

/** One agent lifecycle event placed on the node's time axis (O7). */
interface EventMarker {
  id: string;
  ts: number;
  kind: string;
}

const MARKER_STROKE: Record<string, string> = {
  [NODE_EVENT_KINDS.reboot]: "var(--destructive)",
  [NODE_EVENT_KINDS.disconnected]: "#f59e0b",
  [NODE_EVENT_KINDS.collectorFailed]: "var(--destructive)",
};

function NodeOverview({ node }: { node: InfraNode }) {
  const [range, setRange] = useState<InfraRange>("1h");
  // O7 — the lifecycle events inside the same window, drawn on every chart so a gap or a
  // spike can be read against "the agent dropped" or "the host rebooted"
  const eventsQuery = useResourceEvents({
    resourceType: "node",
    resourceId: node.id,
    from: `now-${range}`,
    kinds: NODE_MARKER_EVENT_KINDS,
  });
  const markers = useMemo<EventMarker[]>(
    () =>
      (eventsQuery.data?.items ?? []).flatMap((hit) => {
        const ts = Date.parse(String(hit.source["@timestamp"] ?? ""));
        return Number.isFinite(ts) ? [{ id: hit.id, ts, kind: String(hit.source.kind ?? "") }] : [];
      }),
    [eventsQuery.data],
  );

  return (
    <>
      <div className="grid grid-cols-2 gap-3 text-sm sm:grid-cols-3 lg:grid-cols-6">
        <Detail label="Status">
          <Badge variant="outline" className={statusColor(node.status)}>
            {node.status}
          </Badge>
        </Detail>
        <Detail label="Agent">{node.agentVersion ?? "—"}</Detail>
        <Detail label="Machine">
          {node.host?.cpuCores || node.host?.memTotalMb
            ? [
                node.host.cpuCores ? `${node.host.cpuCores} vCPU` : null,
                node.host.memTotalMb ? `${Math.round(node.host.memTotalMb / 1024)} GB` : null,
              ]
                .filter(Boolean)
                .join(" · ")
            : "—"}
        </Detail>
        <Detail label="Containers">
          {/* the agent reports stopped containers too, and "12" on a host running two
              of them is the wrong headline */}
          {node.runningContainerCount}
          {node.containerCount > node.runningContainerCount && (
            <span className="text-muted-foreground"> of {node.containerCount}</span>
          )}
        </Detail>
        <Detail label="Cloud">
          {node.cloud
            ? `${node.cloud.provider}${node.cloud.region ? ` · ${node.cloud.region}` : ""}`
            : "—"}
        </Detail>
        <Detail label="SSH">{node.ssh ? `${node.ssh.user}@${node.ssh.host}` : "—"}</Detail>
        <Detail label="Last seen">{relativeTime(node.lastSeenAt)}</Detail>
      </div>

      <Separator />

      <div className="space-y-3">
        <div className="flex items-center justify-between gap-2">
          <div>
            <h3 className="text-sm font-semibold">Metrics</h3>
            <p className="text-xs text-muted-foreground">
              All four series over the same window — read them across to tell one hot resource
              from a host under general load.
            </p>
          </div>
          <Select value={range} onValueChange={(v) => setRange((v ?? "1h") as InfraRange)}>
            <SelectTrigger className="w-24">
              <SelectValue placeholder="Range" />
            </SelectTrigger>
            <SelectContent>
              {RANGES.map((r) => (
                <SelectItem key={r} value={r}>
                  {r}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>

        <div className="grid gap-4 xl:grid-cols-2">
          {SERIES.map((series) => (
            <MetricChart key={series.key} nodeId={node.id} range={range} series={series} markers={markers} />
          ))}
        </div>

        {markers.length > 0 && (
          <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
            <span>Events in this window:</span>
            {markers.map((m) => (
              <Badge
                key={m.id}
                variant="outline"
                className={
                  m.kind === NODE_EVENT_KINDS.reboot || m.kind === NODE_EVENT_KINDS.collectorFailed
                    ? "border-destructive text-destructive"
                    : m.kind === NODE_EVENT_KINDS.disconnected
                      ? "border-amber-500 text-amber-500"
                      : undefined
                }
              >
                {EVENT_KIND_LABEL[m.kind] ?? m.kind} · {formatStamp(m.ts)}
              </Badge>
            ))}
          </div>
        )}
      </div>
    </>
  );
}

function MetricChart({
  nodeId,
  range,
  series,
  markers = [],
}: {
  nodeId: string;
  range: InfraRange;
  series: (typeof SERIES)[number];
  markers?: EventMarker[];
}) {
  const query = useNodeMetrics(nodeId, { metric: series.key, range });
  const points = useMemo(() => normalizePoints(query.data?.points ?? []), [query.data]);

  // the headline number is the last bucket that actually reported, not the last
  // bucket in the window — a date_histogram pads the tail with zeroes
  const latest = useMemo(() => {
    for (let i = points.length - 1; i >= 0; i -= 1) {
      if (points[i].value !== 0) return points[i];
    }
    return points.at(-1) ?? null;
  }, [points]);

  const peak = useMemo(
    () => points.reduce((max, p) => (p.value > max ? p.value : max), 0),
    [points],
  );

  // a flat percentage series still belongs on a 0–100 axis, otherwise recharts
  // zooms into the noise and a quiet host looks like a saturated one
  const domain: [number, number | "auto"] = series.unit === "percent" ? [0, 100] : [0, "auto"];

  return (
    <div className="space-y-2 rounded-lg border border-border/60 p-3">
      <div className="flex items-baseline justify-between gap-2">
        <div className="flex items-center gap-2">
          <span
            className="h-2 w-2 rounded-full"
            style={{ background: series.colour }}
            aria-hidden
          />
          <h4 className="text-sm font-medium">{series.label}</h4>
        </div>
        <div className="flex items-baseline gap-3 text-xs text-muted-foreground">
          {peak > 0 && <span>peak {formatValue(peak, series.unit)}</span>}
          <span className="font-mono text-sm text-foreground">
            {latest ? formatValue(latest.value, series.unit) : "—"}
          </span>
        </div>
      </div>

      <QueryState
        isLoading={query.isLoading}
        isError={query.isError}
        error={query.error}
        isEmpty={points.length === 0}
        emptyTitle="No data"
        emptyText={`This node reported no ${series.label.toLowerCase()} samples in the last ${range}.`}
        onRetry={() => query.refetch()}
      >
        <ResponsiveContainer width="100%" height={180}>
          <AreaChart data={points} margin={{ top: 4, right: 8, bottom: 0, left: 0 }}>
            <defs>
              <linearGradient id={`fill-${series.key}`} x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor={series.colour} stopOpacity={0.35} />
                <stop offset="100%" stopColor={series.colour} stopOpacity={0} />
              </linearGradient>
            </defs>
            <CartesianGrid strokeDasharray="3 3" className="stroke-border" vertical={false} />
            {/* a real time axis: buckets are spaced by timestamp, so a reporting gap
                shows as a gap instead of being squeezed out by index spacing */}
            <XAxis
              dataKey="ts"
              type="number"
              scale="time"
              domain={["dataMin", "dataMax"]}
              tickFormatter={(v: number) => formatClock(v)}
              tick={{ fontSize: 11 }}
              stroke="currentColor"
              className="text-muted-foreground"
              minTickGap={32}
            />
            <YAxis
              domain={domain}
              tick={{ fontSize: 11 }}
              stroke="currentColor"
              className="text-muted-foreground"
              width={44}
              tickFormatter={(v: number) => (series.unit === "percent" ? `${v}%` : String(v))}
            />
            <Tooltip
              contentStyle={{
                background: "var(--card)",
                border: "1px solid var(--border)",
                borderRadius: 8,
                fontSize: 12,
              }}
              labelFormatter={(v) => formatStamp(Number(v))}
              formatter={(v) => [formatValue(Number(v), series.unit), series.label] as [string, string]}
            />
            {/* numeric time axis, so an event lands at its exact instant; one outside the
                sampled window is discarded by recharts rather than pinned to an edge */}
            {markers.map((m) => (
              <ReferenceLine
                key={m.id}
                x={m.ts}
                stroke={MARKER_STROKE[m.kind] ?? "var(--muted-foreground)"}
                strokeDasharray="3 3"
                ifOverflow="discard"
              />
            ))}
            <Area
              type="monotone"
              dataKey="value"
              stroke={series.colour}
              strokeWidth={2}
              fill={`url(#fill-${series.key})`}
              isAnimationActive={false}
              dot={false}
            />
          </AreaChart>
        </ResponsiveContainer>
      </QueryState>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Agent channel: WSS connection state + client credential (PLAN_2 P1)
// ---------------------------------------------------------------------------

function AgentCredentialPanel({ node }: { node: InfraNode }) {
  const credentialQuery = useNodeCredential(node.id);
  const rotate = useRotateNodeCert(node.id);
  const [issuedToken, setIssuedToken] = useState<string | null>(null);

  const credential = credentialQuery.data?.credential ?? null;
  const connected = credentialQuery.data?.connected ?? false;
  // read at render on purpose: the badge means "expired as of now", and a query
  // refetch is what moves it
  // eslint-disable-next-line react-hooks/purity
  const expired = credential ? Date.parse(credential.expiresAt) < Date.now() : false;

  async function handleRotate() {
    if (
      !window.confirm(
        `Revoke the agent credential for "${node.name}"?\n\nThe agent is disconnected immediately and cannot reconnect until it re-enrols with the new join token.`,
      )
    ) {
      return;
    }
    try {
      const res = await rotate.mutateAsync();
      setIssuedToken(res.joinToken);
      toast.success(`Revoked ${res.revoked} credential${res.revoked === 1 ? "" : "s"}`);
    } catch (err) {
      toast.error(isApiError(err) ? err.message : "Failed to rotate credential");
    }
  }

  return (
    <div className="space-y-5">
      <div className="grid grid-cols-2 gap-3 text-sm sm:grid-cols-3">
        <Detail label="Channel">
          {connected ? (
            <Badge variant="outline" className="border-emerald-500 text-emerald-500">
              wss connected
            </Badge>
          ) : (
            <Badge variant="outline" className="border-amber-500 text-amber-500">
              poll fallback
            </Badge>
          )}
        </Detail>
        <Detail label="Agent version">{node.agentVersion ?? "—"}</Detail>
        <Detail label="Credential">
          {!credential ? (
            <Badge variant="outline" className="border-amber-500 text-amber-500">
              none
            </Badge>
          ) : expired ? (
            <Badge variant="outline" className="border-destructive text-destructive">
              expired
            </Badge>
          ) : (
            <Badge variant="outline" className="border-emerald-500 text-emerald-500">
              active
            </Badge>
          )}
        </Detail>
        <Detail label="Issued">{relativeTime(credential?.issuedAt)}</Detail>
        <Detail label="Expires">
          {credential ? new Date(credential.expiresAt).toLocaleString() : "—"}
        </Detail>
        <Detail label="Last handshake">{relativeTime(credential?.lastUsedAt)}</Detail>
      </div>

      {!credential && (
        <div className="flex items-start gap-2 rounded-md border border-amber-500/40 bg-amber-500/5 p-3 text-sm">
          <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0 text-amber-500" />
          <span className="text-muted-foreground">
            This node enrolled without a client key, so it is on the HTTP poll path with token-only
            auth and up to {"15s"} command latency. Upgrade the agent to v2 to use the WSS channel.
          </span>
        </div>
      )}

      {issuedToken && (
        <div className="space-y-2 rounded-md border border-border/60 p-3">
          <p className="text-sm font-medium">New join token</p>
          <p className="text-xs text-muted-foreground">
            Shown once. Re-enrol the agent with it — the previous credential and agent token are
            already revoked.
          </p>
          <div className="flex items-center gap-2">
            <code className="flex-1 overflow-x-auto rounded bg-muted px-2 py-1 font-mono text-xs">
              {issuedToken}
            </code>
            <Button
              variant="outline"
              size="icon"
              onClick={() => {
                void navigator.clipboard.writeText(issuedToken);
                toast.success("Copied");
              }}
              aria-label="Copy join token"
            >
              <Copy className="h-4 w-4" />
            </Button>
          </div>
        </div>
      )}

      <Separator />

      <div className="flex items-center justify-between gap-3">
        <p className="text-xs text-muted-foreground">
          Routine rotation is agent-initiated before expiry. Use this only when the host is
          suspected compromised.
        </p>
        <Button
          variant="outline"
          className="border-destructive text-destructive hover:text-destructive"
          onClick={() => void handleRotate()}
          disabled={rotate.isPending}
        >
          {rotate.isPending ? (
            <Loader2 className="h-4 w-4 animate-spin" />
          ) : (
            <ShieldAlert className="h-4 w-4" />
          )}
          Revoke credential
        </Button>
      </div>
    </div>
  );
}

function Detail({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="space-y-1">
      <p className="text-xs uppercase tracking-wide text-muted-foreground">{label}</p>
      <div className="text-foreground">{children}</div>
    </div>
  );
}
