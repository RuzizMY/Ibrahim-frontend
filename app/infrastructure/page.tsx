"use client";

// Fleet Agents — the node registry and agent enrollment.
// Cloud spend lives at /cost; Kubernetes lives at /kubernetes.

import { useMemo, useState } from "react";
import { TeamFilter } from "@/components/teams/TeamFilter";
import Link from "next/link";
import {
  AlertTriangle,
  CheckCircle2,
  Cpu,
  HardDrive,
  MemoryStick,
  Copy,
  Loader2,
  Plus,
  RefreshCw,
  Search,
  Server,
  ShieldCheck,
  TerminalSquare,
} from "lucide-react";

import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";

import { QueryState } from "@/components/api/QueryState";
import {
  Eyebrow,
  FilterChips,
  GlowCard,
  KpiRow,
  KpiTile,
  Meta,
  Pill,
  StatusDot,
  StatusGrid,
  StatusPill,
  type Status,
  type StatusCell,
} from "@/components/ops";
import { toast } from "@/components/api/toast";
import { AgentUpdates } from "@/components/infra/AgentUpdates";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { AddDataWizard } from "@/components/telemetry/AddDataWizard";
import { FleetTokens } from "@/components/telemetry/FleetTokens";
import { api, isApiError } from "@/lib/api";
import { API_BASE } from "@/lib/api/config";
import type { CreateNodeInput, InfraNode } from "@/lib/api/endpoints/infra";
import { useCreateInfraNode, useInfraNodes } from "@/hooks/api/useInfra";
import { nodeStatus, relativeTime } from "@/lib/infra-format";
import { cn } from "@/lib/utils";

// ---------------------------------------------------------------------------
// Page
// ---------------------------------------------------------------------------

export default function InfrastructurePage() {
  return (
    <div className="@container w-full space-y-5 p-3 sm:p-4">
      <div className="pb-3">
        <Eyebrow>infrastructure · agents</Eyebrow>
        <h1 className="mt-1.5 text-2xl font-semibold tracking-tight">Fleet Agents</h1>
        <p className="mt-1 text-[13px] text-muted-foreground">
          Hosts running the Ibrahim agent. Kubernetes workloads live under Clusters; spend lives under Cost.
        </p>
      </div>

      <Tabs defaultValue="nodes">
        <TabsList>
          <TabsTrigger value="nodes">Nodes</TabsTrigger>
          {/* DATADOG_IMPLT_2 O5 — versions across the fleet and staged agent rollouts */}
          <TabsTrigger value="updates">Updates</TabsTrigger>
        </TabsList>
        <TabsContent value="nodes" className="pt-2">
          <NodesTab />
        </TabsContent>
        <TabsContent value="updates" className="pt-2">
          <AgentUpdates />
        </TabsContent>
      </Tabs>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Nodes tab
// ---------------------------------------------------------------------------

function NodesTab() {
  // docs/TEAMS.md §8 — by owning team, filtered server-side
  const [ownerTeam, setOwnerTeam] = useState<string | undefined>(undefined);
  const nodesQuery = useInfraNodes(ownerTeam ? { team: ownerTeam } : undefined);
  const [enrollOpen, setEnrollOpen] = useState(false);
  const [addDataOpen, setAddDataOpen] = useState(false);
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState("all");
  const [roleFilter, setRoleFilter] = useState("all");

  const all = useMemo(() => nodesQuery.data?.items ?? [], [nodesQuery.data]);

  const roleOptions = useMemo(
    () => Array.from(new Set(all.flatMap((n) => n.roleTags))).sort(),
    [all],
  );

  const items = useMemo(() => {
    const needle = search.trim().toLowerCase();
    return all.filter((node) => {
      if (statusFilter !== "all" && node.status !== statusFilter) return false;
      if (roleFilter !== "all" && !node.roleTags.includes(roleFilter)) return false;
      if (needle && !node.name.toLowerCase().includes(needle)) return false;
      return true;
    });
  }, [all, search, statusFilter, roleFilter]);

  /** Fleet rollup for the KPI row — over every node, not the filtered view. */
  const stats = useMemo(() => {
    const by = (st: string) => all.filter((n) => n.status === st).length;
    const running = all.reduce((n, x) => n + x.runningContainerCount, 0);
    const total = all.reduce((n, x) => n + x.containerCount, 0);
    const loads = all
      .map((n) => (n.host?.loadAvg?.length && n.host.cpuCores ? n.host.loadAvg[0] / n.host.cpuCores : null))
      .filter((v): v is number => v != null);
    return {
      online: by("online"),
      degraded: by("degraded"),
      upgrading: by("upgrading"),
      offline: by("offline"),
      running,
      total,
      hottest: loads.length ? Math.max(...loads) : null,
      reporting: loads.length,
    };
  }, [all]);

  return (
    <div className="space-y-3">
      <KpiRow>
        <KpiTile
          label="Online"
          status={all.length === 0 ? "neutral" : stats.online === all.length ? "ok" : "warn"}
          value={nodesQuery.isLoading ? "…" : stats.online}
          unit={`/ ${all.length}`}
          hint={`${stats.degraded} degraded · ${stats.upgrading} upgrading`}
        />
        <KpiTile
          label="Offline"
          status={stats.offline > 0 ? "error" : "ok"}
          value={nodesQuery.isLoading ? "…" : stats.offline}
          hint={stats.offline > 0 ? "not heartbeating" : "every node reporting"}
        />
        <KpiTile
          label="Containers running"
          status="neutral"
          value={stats.running}
          unit={stats.total > stats.running ? `/ ${stats.total}` : undefined}
          hint="across the fleet"
        />
        <KpiTile
          label="Hottest load / core"
          status={
            stats.hottest == null ? "neutral" : stats.hottest >= 1 ? "error" : stats.hottest >= 0.7 ? "warn" : "ok"
          }
          value={stats.hottest == null ? "—" : stats.hottest.toFixed(2)}
          hint={`${stats.reporting} of ${all.length} reporting load`}
        />
      </KpiRow>

      <div className="surface-highlight overflow-hidden rounded-lg border border-border bg-card">
        {/* toolbar — title + count left, actions right */}
        <div className="flex flex-wrap items-center justify-between gap-3 px-3 pt-3 sm:px-4">
          <div className="flex min-w-0 items-center gap-3">
            <span className="flex items-center gap-2 text-[13px] font-medium text-foreground">
              <Server className="size-4 text-fg-subtle" /> Nodes
            </span>
            <Meta
              parts={[
                items.length === all.length ? `${all.length} enrolled` : `${items.length} of ${all.length} shown`,
              ]}
            />
          </div>
          <div className="flex items-center gap-2">
            <Button
              variant="ghost"
              size="icon-sm"
              onClick={() => nodesQuery.refetch()}
              aria-label="Refresh nodes"
            >
              <RefreshCw className={cn("size-3.5", nodesQuery.isFetching && "animate-spin")} />
            </Button>
            {/* PLAN_7 T6: the guided path — pick Linux / Docker / Kubernetes / Direct
                OTLP and end on a live "receiving" indicator. "Enroll node" stays for the
                registry case: recording a host with its cloud metadata, no install yet. */}
            <Button variant="outline" size="sm" onClick={() => setEnrollOpen(true)}>
              Enroll node
            </Button>
            {/* The one brand CTA on this screen — teal via `cta`. */}
            <Button size="sm" className="cta" onClick={() => setAddDataOpen(true)}>
              <Plus className="size-3.5" />
              Add data
            </Button>
          </div>
        </div>

        <FilterChips
          className="mt-3 flex-wrap"
          value={statusFilter}
          onChange={setStatusFilter}
          options={[
            { value: "all", label: "All", count: all.length },
            { value: "online", label: "Online", count: stats.online },
            { value: "degraded", label: "Degraded", count: stats.degraded },
            { value: "upgrading", label: "Upgrading", count: stats.upgrading },
            { value: "offline", label: "Offline", count: stats.offline },
          ]}
          right={
            <>
              <div className="relative">
                <Search className="pointer-events-none absolute left-2 top-1/2 size-3.5 -translate-y-1/2 text-fg-subtle" />
                <Input
                  placeholder="Filter by name…"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  className="h-7 w-40 pl-7 text-xs sm:w-48"
                />
              </div>
              <TeamFilter value={ownerTeam} onChange={setOwnerTeam} className="h-7 w-32 sm:w-36" />
              <Select value={roleFilter} onValueChange={(v) => setRoleFilter(v ?? "all")}>
                <SelectTrigger size="sm" className="h-7 w-32 text-xs sm:w-36">
                  <SelectValue placeholder="Role tag" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">All roles</SelectItem>
                  {roleOptions.map((tag) => (
                    <SelectItem key={tag} value={tag}>
                      {tag}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </>
          }
        />

        <div className="p-3 sm:p-4">
          <QueryState
            isLoading={nodesQuery.isLoading}
            isError={nodesQuery.isError}
            error={nodesQuery.error}
            isEmpty={items.length === 0}
            emptyIcon={Server}
            emptyTitle={all.length === 0 ? "No nodes yet" : "No node matches"}
            emptyText={
              all.length === 0
                ? "Enroll a node to start collecting metrics and running workloads."
                : "Clear a filter to see more of the fleet."
            }
            onRetry={() => nodesQuery.refetch()}
          >
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
              {items.map((node) => (
                <NodeCard key={node.id} node={node} />
              ))}
            </div>
          </QueryState>
        </div>
      </div>

      <EnrollNodeDialog open={enrollOpen} onOpenChange={setEnrollOpen} />
      {/* Renders nothing until this workspace has minted one. A token baked into an
          image outlives whoever baked it, so revoking has to be reachable from the
          node list rather than only from the wizard that created it. */}
      <FleetTokens />

      <AddDataWizard open={addDataOpen} onOpenChange={setAddDataOpen} />
    </div>
  );
}

// ---------------------------------------------------------------------------
// Node card
// ---------------------------------------------------------------------------

const CELL_RANK: Record<Status, number> = { error: 0, warn: 1, deploy: 2, info: 3, neutral: 4, ok: 5 };

/** Docker state (+ HEALTHCHECK verdict) → tone. Stopped is neutral: it is not running, not failing. */
function containerTone(status: string, health?: string): Status {
  const s = status.toLowerCase();
  if (s.startsWith("running")) return health === "unhealthy" ? "error" : health === "starting" ? "deploy" : "ok";
  if (s.startsWith("restarting") || s.startsWith("paused")) return "warn";
  if (s.startsWith("dead")) return "error";
  return "neutral";
}

/**
 * One cell per container, worst first. An offline node's last report is drawn
 * neutral rather than as still running. An API without `containerStates` only
 * gives counts, so the cells fall back to "a running one" / "one that is not".
 */
function containerCells(node: InfraNode, stale: boolean): StatusCell[] {
  const states = node.containerStates;
  if (!states || states.length === 0) {
    return Array.from({ length: node.containerCount }, (_, i) => ({
      key: String(i),
      status: !stale && i < node.runningContainerCount ? ("ok" as const) : ("neutral" as const),
    }));
  }
  const cells = states.map((c, i) => ({
    key: `${c.name}:${i}`,
    status: stale ? ("neutral" as const) : containerTone(c.status, c.health),
    label: `${c.name} · ${c.status}${c.health ? ` · ${c.health}` : ""}${stale ? " · last report" : ""}`,
  }));
  cells.sort((a, b) => CELL_RANK[a.status] - CELL_RANK[b.status]);
  // the list is capped server-side; the rest still count, as unnamed cells
  for (let i = states.length; i < node.containerCount; i++) cells.push({ key: `more:${i}`, status: "neutral", label: "not listed" });
  return cells;
}

function NodeCard({ node }: { node: InfraNode }) {
  const host = node.host;
  const st = nodeStatus(node.status);
  // Load per core is the one number that says "oversubscribed" rather than "busy";
  // it reads against the core count, never against 100. Absent = not reported.
  const loadPerCore =
    host?.loadAvg?.length && host.cpuCores ? host.loadAvg[0] / host.cpuCores : null;
  const loadPct = loadPerCore == null ? 0 : Math.min(100, loadPerCore * 100);
  const loadTone =
    loadPerCore == null ? "bg-fg-subtle/40" : loadPerCore >= 1 ? "bg-error" : loadPerCore >= 0.7 ? "bg-warn" : "bg-ok";
  const loadText =
    loadPerCore == null ? "text-fg-subtle" : loadPerCore >= 1 ? "text-error" : loadPerCore >= 0.7 ? "text-warn" : "text-muted-foreground";

  const specs: { key: string; icon: typeof Cpu; label: string }[] = [];
  if (host?.cpuCores) specs.push({ key: "cpu", icon: Cpu, label: `${host.cpuCores} vCPU` });
  if (host?.memTotalMb)
    specs.push({ key: "mem", icon: MemoryStick, label: `${Math.round(host.memTotalMb / 1024)} GB` });
  if (host?.diskTotalGb) specs.push({ key: "disk", icon: HardDrive, label: `${Math.round(host.diskTotalGb)} GB` });

  const stale = node.status === "offline";

  const platform = [host?.os, host?.arch].filter(Boolean).join(" · ");
  const cloud = node.cloud
    ? [node.cloud.provider, node.cloud.region, node.cloud.instanceType].filter(Boolean).join(" · ")
    : null;

  return (
    <Link
      href={`/infrastructure/nodes/${node.id}`}
      className="group block rounded-lg focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
    >
      <GlowCard status={st} className="flex h-full flex-col gap-3.5 p-4">
        {/* header — dot, mono name, platform, state chip */}
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <StatusDot status={st} pulse={st === "ok" || st === "deploy"} />
              <span className="truncate tabular-nums text-[13px] text-foreground">{node.name}</span>
            </div>
            <p className="mt-1 truncate pl-3.5 tabular-nums text-[11px] text-fg-subtle">
              {platform || cloud || "platform not reported"}
            </p>
          </div>
          <StatusPill status={st} className="w-[74px] justify-center">
            {node.status}
          </StatusPill>
        </div>

        {/* machine size */}
        <div className="flex flex-wrap gap-1.5">
          {specs.length === 0 ? (
            <span className="tabular-nums text-[11px] text-fg-subtle">capacity not reported yet</span>
          ) : (
            specs.map(({ key, icon: Icon, label }) => (
              <Pill key={key} className="gap-1.5 px-2 text-[11px] tabular-nums">
                <Icon className="size-3 text-fg-subtle" />
                {label}
              </Pill>
            ))
          )}
        </div>

        {/* load per core */}
        <div>
          <div className="flex items-center justify-between tabular-nums text-[11px]">
            <span className="text-fg-subtle">load / core</span>
            <span className={cn("tabular-nums", loadText)}>
              {loadPerCore == null ? "—" : loadPerCore.toFixed(2)}
            </span>
          </div>
          <div className="mt-1.5 h-1.5 overflow-hidden rounded-full bg-elev-3">
            <div
              className={cn("h-full rounded-full transition-[width] duration-700 ease-out-expo", loadTone)}
              style={{ width: `${loadPct}%` }}
            />
          </div>
        </div>

        {/* containers — one cell each. The list read carries counts, not names, so
            a cell is "a running one" or "one that is not"; an offline node's last
            report is drawn neutral rather than as still running. */}
        {node.containerCount > 0 && (
          <div>
            <div className="flex items-center justify-between tabular-nums text-[11px]">
              <span className="text-fg-subtle">containers</span>
              <span className="text-muted-foreground">
                {stale ? "stale" : `${node.runningContainerCount}/${node.containerCount} running`}
              </span>
            </div>
            <StatusGrid size="sm" max={48} className="mt-1.5" cells={containerCells(node, stale)} />
          </div>
        )}

        {/* stats — nested elev-2 panel */}
        <div className="grid grid-cols-3 divide-x divide-border rounded-md border border-border bg-elev-2 py-2 text-center">
          <div className="min-w-0 px-1">
            <div className="truncate text-xs tabular-nums text-foreground">
              {node.runningContainerCount}
              {node.containerCount > node.runningContainerCount && (
                <span className="text-fg-subtle">/{node.containerCount}</span>
              )}
            </div>
            <div className="mt-0.5 text-[11px] text-fg-subtle">containers</div>
          </div>
          <div className="min-w-0 px-1">
            <div className="truncate tabular-nums text-xs text-foreground">{node.agentVersion ?? "—"}</div>
            <div className="mt-0.5 text-[11px] text-fg-subtle">agent</div>
          </div>
          <div className="min-w-0 px-1">
            <div className="truncate tabular-nums text-xs text-foreground">{relativeTime(node.lastSeenAt)}</div>
            <div className="mt-0.5 text-[11px] text-fg-subtle">last seen</div>
          </div>
        </div>

        {/* footer — role tags, enrollment */}
        <div className="mt-auto flex items-center justify-between gap-2">
          <div className="flex min-w-0 flex-wrap gap-1">
            {node.roleTags.length === 0 ? (
              <span className="tabular-nums text-[11px] text-fg-subtle">no role tags</span>
            ) : (
              node.roleTags.map((tag) => (
                <Pill key={tag} className="px-2 py-0 tabular-nums text-[11px]">
                  {tag}
                </Pill>
              ))
            )}
          </div>
          <StatusPill status={node.enrolled ? "ok" : "warn"}>{node.enrolled ? "enrolled" : "pending"}</StatusPill>
        </div>
      </GlowCard>
    </Link>
  );
}

// ---------------------------------------------------------------------------
// Enroll node dialog
// ---------------------------------------------------------------------------

const NODE_PROVIDERS = [
  { value: "aws", label: "AWS (EC2)" },
  { value: "gcp", label: "Google Cloud (GCE)" },
  { value: "azure", label: "Azure (VM)" },
  { value: "digitalocean", label: "DigitalOcean (Droplet)" },
  { value: "linode", label: "Linode / Akamai" },
  { value: "hetzner", label: "Hetzner" },
  { value: "vultr", label: "Vultr" },
  { value: "onprem", label: "On-prem / Bare metal" },
  { value: "other", label: "Other" },
];

// The agent reads /proc for host metrics and the docker socket for containers,
// so only Linux is runnable today (PLAN_2 §6.1: run-powershell unimplemented).
const NODE_OS = [
  { value: "linux", label: "Linux (Ubuntu, Debian, RHEL, Alpine…)", supported: true },
  { value: "windows", label: "Windows Server", supported: false },
  { value: "macos", label: "macOS", supported: false },
];

/** Agent flags the client may opt into on the host — everything is deny-by-default. */
const AGENT_CAPABILITIES = [
  {
    flag: "--allow-terminal",
    what: "Browser terminal (pty over the agent socket)",
  },
  {
    flag: "--allow-script",
    what: "run-script remediation action",
  },
  {
    flag: "--allowed-paths /var/www:/etc/nginx",
    what: "File browser + transfer, limited to these path prefixes",
  },
];

function EnrollNodeDialog({
  open,
  onOpenChange,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const createNode = useCreateInfraNode();
  const [name, setName] = useState("");
  const [rolesRaw, setRolesRaw] = useState("");
  const [provider, setProvider] = useState("none");
  const [region, setRegion] = useState("");
  const [instanceType, setInstanceType] = useState("");
  const [os, setOs] = useState("linux");
  const [joinToken, setJoinToken] = useState<string | null>(null);

  const osSupported = NODE_OS.find((o) => o.value === os)?.supported ?? false;

  const agentCommand = joinToken
    ? [
        `sudo ./ibrahim-agent-linux-amd64 install \\`,
        `  --url ${API_BASE} \\`,
        `  --join-token ${joinToken}`,
      ].join("\n")
    : "";

  function reset() {
    setName("");
    setRolesRaw("");
    setProvider("none");
    setRegion("");
    setInstanceType("");
    setOs("linux");
    setJoinToken(null);
  }

  function handleClose(next: boolean) {
    if (!next) reset();
    onOpenChange(next);
  }

  async function handleCreate() {
    const trimmed = name.trim();
    if (!trimmed) {
      toast.error("Name is required");
      return;
    }
    const roleTags = rolesRaw
      .split(",")
      .map((r) => r.trim())
      .filter(Boolean);
    const body: CreateNodeInput = {
      name: trimmed,
      ...(roleTags.length ? { roleTags } : {}),
      ...(provider !== "none"
        ? {
            cloud: {
              provider,
              ...(region.trim() ? { region: region.trim() } : {}),
              ...(instanceType.trim() ? { instanceType: instanceType.trim() } : {}),
            },
          }
        : {}),
    };
    try {
      const created = await createNode.mutateAsync(body);
      setJoinToken(created.joinToken);
      toast.success("Node enrolled");
    } catch (err) {
      toast.error(isApiError(err) ? err.message : "Failed to enroll node");
    }
  }

  async function copy(text: string, label: string) {
    try {
      await navigator.clipboard.writeText(text);
      toast.success(`${label} copied`);
    } catch {
      toast.error("Could not copy to clipboard");
    }
  }

  return (
    <Dialog open={open} onOpenChange={handleClose}>
      <DialogContent className="sm:max-w-xl max-h-[88vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>Enroll node</DialogTitle>
        </DialogHeader>

        {joinToken ? (
          <div className="space-y-4">
            {/* ── Step 2: what was generated + what the client runs ── */}
            <p className="text-sm text-muted-foreground">
              Node registered. A <span className="text-foreground font-medium">one-time join token</span> was
              generated — it is shown once and cannot be retrieved again (it can be
              rotated from the node detail page).
            </p>

            <div className="space-y-1.5">
              <div className="tabular-nums text-[11px] font-medium text-fg-subtle">
                Join token
              </div>
              <div className="flex items-start gap-2">
                <pre className="min-w-0 flex-1 overflow-x-auto rounded-md border border-border bg-elev-2 p-3 font-mono text-xs text-muted-foreground">
                  {joinToken}
                </pre>
                <Button variant="outline" size="icon" onClick={() => copy(joinToken, "Join token")}>
                  <Copy className="h-4 w-4" />
                </Button>
              </div>
            </div>

            <div className="space-y-1.5">
              <div className="flex items-center gap-1.5 tabular-nums text-[11px] font-medium text-fg-subtle">
                <TerminalSquare className="h-3.5 w-3.5" /> Run on the server
              </div>
              <p className="text-xs text-muted-foreground">
                Copy the <span className="tabular-nums">ibrahim-agent</span> binary for the host&apos;s
                architecture to the server (one static file, nothing to install) and run{" "}
                <span className="tabular-nums">install</span> as root — it enrolls with the token and
                registers a systemd service, so metrics, services and the docker socket are readable.
              </p>
              <div className="flex items-start gap-2">
                <pre className="min-w-0 flex-1 overflow-x-auto rounded-md border border-border bg-elev-2 p-3 font-mono text-xs text-muted-foreground whitespace-pre">
                  {agentCommand}
                </pre>
                <Button variant="outline" size="icon" onClick={() => copy(agentCommand.replace(/ \\\n/g, " "), "Command")}>
                  <Copy className="h-4 w-4" />
                </Button>
              </div>
              <p className="text-xs text-muted-foreground">
                On first run the agent generates an ed25519 keypair, exchanges this join
                token for a long-lived agent token, and stores both in{" "}
                <span className="tabular-nums">/etc/ibrahim/agent.json</span> (0600). It then
                connects over WSS (HTTP-poll fallback) and starts streaming metrics —
                the node flips to <span className="text-ok">online</span> here
                within its report interval. Only outbound HTTPS/WSS is needed; no inbound ports.
              </p>
            </div>

            {/* ── Opt-in capabilities / policy ── */}
            <div className="space-y-1.5">
              <div className="flex items-center gap-1.5 tabular-nums text-[11px] font-medium text-fg-subtle">
                <ShieldCheck className="h-3.5 w-3.5" /> Optional capabilities (deny by default)
              </div>
              <div className="divide-y divide-border rounded-md border border-border bg-elev-2">
                {AGENT_CAPABILITIES.map((c) => (
                  <div key={c.flag} className="px-3 py-2 text-xs flex flex-col gap-0.5">
                    <span className="tabular-nums text-primary">{c.flag}</span>
                    <span className="text-muted-foreground">{c.what}</span>
                  </div>
                ))}
              </div>
              <p className="text-xs text-muted-foreground">
                Remote commands are additionally gated by the platform-side per-node
                allowlist (node detail → Policy) and every envelope is ed25519-signed by
                the control plane — both the host flag and the policy must allow an action
                before it runs.
              </p>
            </div>

            <DialogFooter>
              <Button onClick={() => handleClose(false)}>Done</Button>
            </DialogFooter>
          </div>
        ) : (
          <div className="space-y-4">
            {/* ── Step 1: node details ── */}
            <div className="space-y-2">
              <label className="text-sm font-medium">Name</label>
              <Input
                placeholder="e.g., worker-01"
                value={name}
                onChange={(e) => setName(e.target.value)}
              />
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div className="space-y-2">
                <label className="text-sm font-medium">
                  Cloud provider <span className="text-muted-foreground">(optional)</span>
                </label>
                <Select value={provider} onValueChange={(v) => setProvider(v ?? "none")}>
                  <SelectTrigger className="w-full">
                    <SelectValue placeholder="Where does it run?" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="none">Not specified</SelectItem>
                    {NODE_PROVIDERS.map((p) => (
                      <SelectItem key={p.value} value={p.value}>
                        {p.label}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-2">
                <label className="text-sm font-medium">Operating system</label>
                <Select value={os} onValueChange={(v) => setOs(v ?? "linux")}>
                  <SelectTrigger className="w-full">
                    <SelectValue placeholder="OS" />
                  </SelectTrigger>
                  <SelectContent>
                    {NODE_OS.map((o) => (
                      <SelectItem key={o.value} value={o.value}>
                        {o.label}
                        {!o.supported ? " — not supported yet" : ""}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            </div>

            {provider !== "none" && (
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div className="space-y-2">
                  <label className="text-sm font-medium">
                    Region <span className="text-muted-foreground">(optional)</span>
                  </label>
                  <Input
                    placeholder="e.g., us-east-1"
                    value={region}
                    onChange={(e) => setRegion(e.target.value)}
                  />
                </div>
                <div className="space-y-2">
                  <label className="text-sm font-medium">
                    Instance type <span className="text-muted-foreground">(optional)</span>
                  </label>
                  <Input
                    placeholder="e.g., t3.medium"
                    value={instanceType}
                    onChange={(e) => setInstanceType(e.target.value)}
                  />
                </div>
              </div>
            )}

            <div className="space-y-2">
              <label className="text-sm font-medium">
                Role tags <span className="text-muted-foreground">(optional)</span>
              </label>
              <Input
                placeholder="comma separated, e.g. worker, gpu"
                value={rolesRaw}
                onChange={(e) => setRolesRaw(e.target.value)}
              />
            </div>

            {!osSupported && (
              <div className="flex items-start gap-2 rounded-md border border-border bg-warn/12 p-3 text-xs text-muted-foreground">
                <AlertTriangle className="h-4 w-4 shrink-0 text-warn" />
                <div>
                  The agent currently runs on <span className="text-foreground font-medium">Linux only</span> —
                  it reads host metrics from <span className="tabular-nums">/proc</span> and container
                  stats from the docker socket. Windows and macOS support are on the roadmap.
                </div>
              </div>
            )}

            {/* ── What is supported / what will happen ── */}
            <div className="space-y-2 rounded-md border border-border bg-elev-2 p-3 text-xs text-muted-foreground">
              <div className="font-semibold text-foreground flex items-center gap-1.5">
                <CheckCircle2 className="h-3.5 w-3.5 text-ok" /> What the agent supports
              </div>
              <ul className="list-disc pl-4 space-y-0.5">
                <li>Any Linux distro with <span className="tabular-nums">/proc</span> — VM, bare metal or Docker host, on any provider; one static binary, no runtime to install</li>
                <li>CPU / memory / disk / network metrics, running containers, service status</li>
                <li>Remote commands, browser terminal, file browser — each individually opt-in</li>
                <li>Outbound-only networking (HTTPS + WSS) — no inbound ports on the server</li>
              </ul>
              <div className="font-semibold text-foreground pt-1">What happens when you enroll</div>
              <ol className="list-decimal pl-4 space-y-0.5">
                <li>The node is registered in this workspace and a one-time join token is generated</li>
                <li>You run the single-file agent on the server with that token (exact command shown next)</li>
                <li>The agent creates its keypair, exchanges the token for a long-lived credential, and connects</li>
                <li>Metrics stream in and the node shows <span className="text-ok">online</span>; manage it from its detail page</li>
              </ol>
            </div>

            <DialogFooter>
              <Button variant="outline" onClick={() => handleClose(false)}>
                Cancel
              </Button>
              <Button onClick={handleCreate} disabled={createNode.isPending || !osSupported}>
                {createNode.isPending && (
                  <Loader2 className="h-4 w-4 animate-spin" />
                )}
                Enroll
              </Button>
            </DialogFooter>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}

