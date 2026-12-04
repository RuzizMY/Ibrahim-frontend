"use client";

// Everything about one node, as a page body rather than a dialog. The tabs here
// hold a terminal, a file browser and a command console — long-lived, scrolling,
// keyboard-driven surfaces that a modal was always the wrong container for.

import { useEffect, useMemo, useState } from "react";
import { createPortal } from "react-dom";
import Link from "next/link";
import { ExternalLink, Loader2, Maximize2, Minimize2, ShieldAlert } from "lucide-react";
import {
  Line,
  LineChart,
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
import { HostSecurity } from "@/components/infra/HostSecurity";
import { NodeProcesses } from "@/components/infra/NodeProcesses";
import { NodeBackups } from "@/components/infra/NodeBackups";
import { NodeSoftware } from "@/components/infra/NodeSoftware";
import { NodeWeb } from "@/components/infra/NodeWeb";
import { NodePolicyEditor } from "@/components/infra/NodePolicyEditor";
import { NodeTerminal } from "@/components/infra/NodeTerminal";
import { NodeWorkload } from "@/components/infra/NodeWorkload";
import { ServicePriorityEditor } from "@/components/infra/ServicePriorityEditor";
import { CollectorStatus } from "@/components/telemetry/CollectorStatus";
import { LogScopeBar, logScopeFor, logsHref } from "@/components/telemetry/LogScopeBar";
import { LogsExplorer } from "@/components/telemetry/LogsExplorer";
import { CHART_CARD_MARGIN, ChartCard, Frame, StatusDot, StatusPill, type Status } from "@/components/ops";
import { Button } from "@/components/ui/button";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { useNodeCredential, useNodeMetrics, useRotateNodeCert } from "@/hooks/api/useInfra";
import { useResourceEvents } from "@/hooks/api/useTelemetry";
import { EVENT_KIND_LABEL, LOADTEST_EVENT_KINDS, NODE_EVENT_KINDS, NODE_MARKER_EVENT_KINDS } from "@/lib/api/endpoints/telemetry";
import { AgentInstallCommand } from "@/components/telemetry/AgentInstallCommand";
import { toHostOs } from "@/lib/agent-install";
import { isApiError } from "@/lib/api";
import type { InfraNode, InfraRange, NodeMetric } from "@/lib/api/endpoints/infra";
import { useLayoutStore } from "@/lib/store";
import { chartAxis, chartGrid, chartLine, chartTooltip } from "@/lib/chart-theme";
import {
  formatClock,
  formatStamp,
  nodeStatus,
  normalizePoints,
  relativeTime,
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
      className="inline-flex items-center gap-1 tabular-nums text-[11px] text-fg-subtle transition-colors hover:text-foreground"
    >
      open in logs
      <ExternalLink className="size-3" />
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
    <>
    <Frame
      crumbs={[node.name, "logs"]}
      right={
        <>
          {openInLogs}
          <Button variant="ghost" size="icon-xs" onClick={() => setExpanded(true)} aria-label="Full screen">
            <Maximize2 className="size-3.5" />
          </Button>
        </>
      }
      bodyClassName="p-0 sm:p-0 space-y-0"
    >
      <div className="flex h-[70vh] flex-col overflow-hidden">
        {expanded ? (
          <div className="flex h-full flex-col items-center justify-center gap-2 text-[13px] text-muted-foreground">
            <Maximize2 className="size-5 text-fg-subtle" />
            Logs are open in full screen
            <Button variant="outline" size="sm" onClick={() => setExpanded(false)}>
              Exit full screen
            </Button>
          </div>
        ) : (
          explorer
        )}
      </div>
    </Frame>

      {expanded &&
        createPortal(
          <div
            role="dialog"
            aria-label={`Logs — ${node.name}`}
            className="fixed inset-0 z-30 flex flex-col bg-background animate-in fade-in duration-150"
          >
            <div className="flex h-9 items-center justify-between gap-3 border-b border-border bg-card px-4 tabular-nums text-xs">
              <div className="flex min-w-0 items-center gap-3">
                <span className="flex shrink-0 gap-1.5" aria-hidden>
                  <span className="size-2.5 rounded-full bg-elev-3" />
                  <span className="size-2.5 rounded-full bg-elev-3" />
                  <span className="size-2.5 rounded-full bg-elev-3" />
                </span>
                <h2 className="truncate font-normal text-fg-subtle">
                  {node.name}
                  <span className="px-1.5 text-fg-subtle/60">/</span>
                  <span className="text-muted-foreground">logs</span>
                </h2>
                <span className="hidden text-[11px] text-fg-subtle/80 sm:inline">esc to exit</span>
              </div>
              <div className="flex shrink-0 items-center gap-3">
                {openInLogs}
                <Button variant="ghost" size="icon-xs" onClick={() => setExpanded(false)} aria-label="Exit full screen">
                  <Minimize2 className="size-3.5" />
                </Button>
              </div>
            </div>
            {explorer}
          </div>,
          document.body,
        )}
    </>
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
  help: string;
}> = [
  { key: "cpu", label: "CPU", colour: "var(--chart-1)", unit: "percent", help: "Share of all cores busy, per bucket." },
  { key: "memory", label: "Memory", colour: "var(--chart-2)", unit: "percent", help: "Share of RAM in use, per bucket." },
  { key: "disk", label: "Disk", colour: "var(--chart-3)", unit: "percent", help: "Share of the root filesystem used, per bucket." },
  { key: "network", label: "Network", colour: "var(--primary)", unit: "kbps", help: "Bytes in and out across all interfaces, per bucket." },
];

function formatValue(value: number, unit: "percent" | "kbps"): string {
  if (unit === "percent") return `${value.toFixed(1)}%`;
  if (value >= 1000) return `${(value / 1000).toFixed(2)} Mbps`;
  return `${value.toFixed(1)} kbps`;
}

/** The node's views, in the order the sidebar lists them (components/infra/NodeNav.tsx). */
export const NODE_VIEWS = [
  "overview",
  "commands",
  "files",
  "terminal",
  "priority",
  "policy",
  "security",
  "web",
  "software",
  "processes",
  "backups",
  "collectors",
  "logs",
  "agent",
] as const;
export type NodeView = (typeof NODE_VIEWS)[number];

/**
 * `view` set = the page drives it from the URL and the sidebar is the navigation,
 * so the tab row is hidden. Unset = the old self-contained tabs.
 */
export function NodeDetail({ node, view }: { node: InfraNode; view?: NodeView }) {
  return (
    <Tabs {...(view ? { value: view } : { defaultValue: "overview" })}>
      <TabsList className={view ? "hidden" : undefined}>
        <TabsTrigger value="overview">Overview</TabsTrigger>
        <TabsTrigger value="commands">Commands</TabsTrigger>
        <TabsTrigger value="files">Files</TabsTrigger>
        <TabsTrigger value="terminal">Terminal</TabsTrigger>
        <TabsTrigger value="priority">Priority</TabsTrigger>
        <TabsTrigger value="policy">Policy</TabsTrigger>
        <TabsTrigger value="security">Security</TabsTrigger>
        <TabsTrigger value="web">Web</TabsTrigger>
        <TabsTrigger value="software">Software</TabsTrigger>
        <TabsTrigger value="processes">Processes</TabsTrigger>
        <TabsTrigger value="backups">Backups</TabsTrigger>
        <TabsTrigger value="collectors">Collectors</TabsTrigger>
        <TabsTrigger value="logs">Logs</TabsTrigger>
        <TabsTrigger value="agent">Agent</TabsTrigger>
      </TabsList>

      <TabsContent value="overview" className="space-y-3 pt-3">
        <NodeOverview node={node} />
      </TabsContent>

      <TabsContent value="commands" className="space-y-3 pt-3">
        <CommandConsole nodeId={node.id} nodeName={node.name} />
        <div className="space-y-2">
          <h3 className="tabular-nums text-[11px] font-medium text-fg-subtle">History</h3>
          <CommandHistory nodeId={node.id} />
        </div>
      </TabsContent>

      <TabsContent value="files" className="pt-3">
        <FileBrowser nodeId={node.id} />
      </TabsContent>

      <TabsContent value="terminal" className="pt-3">
        <NodeTerminal nodeId={node.id} />
      </TabsContent>

      <TabsContent value="priority" className="pt-3">
        <ServicePriorityEditor nodeId={node.id} />
      </TabsContent>

      <TabsContent value="policy" className="pt-3">
        <NodePolicyEditor nodeId={node.id} />
      </TabsContent>

      <TabsContent value="security" className="pt-3">
        <HostSecurity node={node} />
      </TabsContent>

      <TabsContent value="web" className="pt-3">
        <NodeWeb node={node} />
      </TabsContent>

      <TabsContent value="software" className="pt-3">
        <NodeSoftware node={node} />
      </TabsContent>

      <TabsContent value="processes" className="pt-3">
        <NodeProcesses node={node} />
      </TabsContent>

      <TabsContent value="backups" className="pt-3">
        <NodeBackups node={node} />
      </TabsContent>

      <TabsContent value="collectors" className="pt-3">
        <CollectorStatus nodeId={node.id} />
      </TabsContent>

      {/* PLAN_7 T2 — the same explorer as /logs, pinned to this host. Distinct from
          the Commands tab's `logs` action, which streams one container or unit live
          and keeps nothing; these lines are the durable, searchable copy. */}
      <TabsContent value="logs" className="pt-3">
        <NodeLogs node={node} />
      </TabsContent>

      <TabsContent value="agent" className="pt-3">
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
  [NODE_EVENT_KINDS.reboot]: "var(--error)",
  [NODE_EVENT_KINDS.disconnected]: "var(--warn)",
  [NODE_EVENT_KINDS.collectorFailed]: "var(--error)",
  // a load test is not a fault: it gets the colour a deploy does
  [LOADTEST_EVENT_KINDS.started]: "var(--deploy)",
  [LOADTEST_EVENT_KINDS.finished]: "var(--deploy)",
};

function markerStatus(kind: string): Status {
  if (kind === NODE_EVENT_KINDS.reboot || kind === NODE_EVENT_KINDS.collectorFailed) return "error";
  if (kind === NODE_EVENT_KINDS.disconnected) return "warn";
  return "info";
}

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
      <div className="surface-highlight grid grid-cols-2 gap-x-4 gap-y-3 rounded-lg border border-border bg-card p-3.5 sm:grid-cols-4 lg:grid-cols-7">
        <Detail label="Status">
          <StatusPill status={nodeStatus(node.status)}>{node.status}</StatusPill>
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
            <span className="text-fg-subtle"> of {node.containerCount}</span>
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

      {/* consumption against capacity, from the latest sample — above the charts so
          "can it take more" is answered before the four shapes over time */}
      <NodeWorkload node={node} />

      <Frame
        crumbs={[node.name, "metrics", range]}
        right={
          <Select value={range} onValueChange={(v) => setRange((v ?? "1h") as InfraRange)}>
            <SelectTrigger size="sm" className="h-6 w-[72px] tabular-nums text-xs">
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
        }
      >
        <p className="text-[13px] text-muted-foreground">
          All four series over the same window — read them across to tell one hot resource from a
          host under general load.
        </p>

        <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-4">
          {SERIES.map((series) => (
            <MetricChart key={series.key} nodeId={node.id} range={range} series={series} markers={markers} />
          ))}
        </div>

        {markers.length > 0 && (
          <div className="flex flex-wrap items-center gap-2">
            <span className="tabular-nums text-[11px] text-fg-subtle">events in window</span>
            {markers.map((m) => (
              <StatusPill key={m.id} status={markerStatus(m.kind)} className="normal-case">
                {EVENT_KIND_LABEL[m.kind] ?? m.kind}
                <span className="ml-1.5 opacity-70">{formatStamp(m.ts)}</span>
              </StatusPill>
            ))}
          </div>
        )}
      </Frame>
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
    <ChartCard
      title={series.label}
      help={series.help}
      headline={
        <>
          {latest ? formatValue(latest.value, series.unit) : "—"}
          {peak > 0 && <> · peak {formatValue(peak, series.unit)}</>}
        </>
      }
    >
      <QueryState
        isLoading={query.isLoading}
        isError={query.isError}
        error={query.error}
        isEmpty={points.length === 0}
        emptyTitle="No data"
        emptyText={`This node reported no ${series.label.toLowerCase()} samples in the last ${range}.`}
        onRetry={() => query.refetch()}
      >
        <div className="h-36">
          <ResponsiveContainer width="100%" height="100%">
            <LineChart data={points} margin={CHART_CARD_MARGIN}>
              <CartesianGrid {...chartGrid} />
              {/* a real time axis: buckets are spaced by timestamp, so a reporting gap
                  shows as a gap instead of being squeezed out by index spacing */}
              <XAxis
                dataKey="ts"
                type="number"
                scale="time"
                domain={["dataMin", "dataMax"]}
                tickFormatter={(v: number) => formatClock(v)}
                {...chartAxis}
                minTickGap={28}
              />
              <YAxis
                domain={domain}
                {...chartAxis}
                width={48}
                tickFormatter={(v: number) => (series.unit === "percent" ? `${v}%` : String(v))}
              />
              <Tooltip
                {...chartTooltip}
                labelFormatter={(v) => formatStamp(Number(v))}
                formatter={(v) => [formatValue(Number(v), series.unit), series.label] as [string, string]}
              />
              {/* numeric time axis, so an event lands at its exact instant; one outside the
                  sampled window is discarded by recharts rather than pinned to an edge */}
              {markers.map((m) => (
                <ReferenceLine
                  key={m.id}
                  x={m.ts}
                  stroke={MARKER_STROKE[m.kind] ?? "var(--fg-subtle)"}
                  strokeDasharray="3 3"
                  ifOverflow="discard"
                />
              ))}
              <Line dataKey="value" stroke={series.colour} {...chartLine} type="monotone" isAnimationActive={false} />
            </LineChart>
          </ResponsiveContainer>
        </div>
      </QueryState>
    </ChartCard>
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
    <div className="space-y-3">
      <div className="surface-highlight grid grid-cols-2 gap-x-4 gap-y-3 rounded-lg border border-border bg-card p-3.5 sm:grid-cols-3">
        <Detail label="Channel">
          <span className="inline-flex items-center gap-2">
            <StatusDot status={connected ? "ok" : "warn"} pulse={connected} />
            <StatusPill status={connected ? "ok" : "warn"}>{connected ? "wss connected" : "poll fallback"}</StatusPill>
          </span>
        </Detail>
        <Detail label="Agent version">{node.agentVersion ?? "—"}</Detail>
        <Detail label="Credential">
          {!credential ? (
            <StatusPill status="warn">none</StatusPill>
          ) : expired ? (
            <StatusPill status="error">expired</StatusPill>
          ) : (
            <StatusPill status="ok">active</StatusPill>
          )}
        </Detail>
        <Detail label="Issued">{relativeTime(credential?.issuedAt)}</Detail>
        <Detail label="Expires">
          {credential ? new Date(credential.expiresAt).toLocaleString() : "—"}
        </Detail>
        <Detail label="Last handshake">{relativeTime(credential?.lastUsedAt)}</Detail>
      </div>

      {!credential && (
        <div className="flex items-start gap-2 rounded-md border border-border bg-warn/12 p-3 text-[13px]">
          <ShieldAlert className="mt-0.5 size-4 shrink-0 text-warn" />
          <span className="text-muted-foreground">
            This node enrolled without a client key, so it is on the HTTP poll path with token-only
            auth and up to {"15s"} command latency. Upgrade the agent to v2 to use the WSS channel.
          </span>
        </div>
      )}

      {issuedToken && (
        <div className="space-y-2 rounded-lg border border-border bg-elev-2 p-3.5">
          <p className="text-xs font-medium text-foreground">New join token</p>
          <p className="text-[11px] text-fg-subtle">
            Shown once. Run this on the host to re-enrol — it moves the old identity aside and
            spends the new token. The previous credential and agent token are already revoked.
          </p>
          <AgentInstallCommand
            joinToken={issuedToken}
            reenroll
            showCapabilities={false}
            os={toHostOs(node.host?.os)}
          />
        </div>
      )}

      <div className="flex items-center justify-between gap-3 border-t border-border pt-3">
        <p className="text-[11px] text-fg-subtle">
          Routine rotation is agent-initiated before expiry. Use this only when the host is
          suspected compromised.
        </p>
        <Button
          variant="ghost"
          size="sm"
          className="text-error hover:bg-error/12 hover:text-error"
          onClick={() => void handleRotate()}
          disabled={rotate.isPending}
        >
          {rotate.isPending ? (
            <Loader2 className="size-3.5 animate-spin" />
          ) : (
            <ShieldAlert className="size-3.5" />
          )}
          Revoke credential
        </Button>
      </div>
    </div>
  );
}

/** A label over a value: 11px subtle label, mono value — machine data reads as mono. */
function Detail({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="min-w-0 space-y-1">
      <p className="text-[11px] text-fg-subtle">{label}</p>
      <div className="truncate tabular-nums text-xs text-foreground">{children}</div>
    </div>
  );
}
