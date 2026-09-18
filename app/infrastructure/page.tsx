"use client";

// Fleet Agents — the node registry and agent enrollment.
// Cloud spend lives at /cost; Kubernetes lives at /kubernetes.

import { useMemo, useState } from "react";
import Link from "next/link";
import {
  AlertTriangle,
  Box,
  CheckCircle2,
  Clock,
  Cpu,
  HardDrive,
  MemoryStick,
  Copy,
  Loader2,
  Plus,
  RefreshCw,
  Server,
  ShieldCheck,
  TerminalSquare,
} from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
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
import { toast } from "@/components/api/toast";
import { AgentUpdates } from "@/components/infra/AgentUpdates";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { AddDataWizard } from "@/components/telemetry/AddDataWizard";
import { FleetTokens } from "@/components/telemetry/FleetTokens";
import { api, isApiError } from "@/lib/api";
import { API_BASE } from "@/lib/api/config";
import type { CreateNodeInput, InfraNode } from "@/lib/api/endpoints/infra";
import { useCreateInfraNode, useInfraNodes } from "@/hooks/api/useInfra";
import { relativeTime, statusColor } from "@/lib/infra-format";

// ---------------------------------------------------------------------------
// Page
// ---------------------------------------------------------------------------

export default function InfrastructurePage() {
  return (
    <div className="p-6 space-y-6">
      <div className="space-y-1">
        <h1 className="text-3xl font-bold tracking-tight">Fleet Agents</h1>
        <p className="text-muted-foreground">
          Hosts running the Ibrahim agent. Kubernetes workloads live under Clusters;
          spend lives under Cost.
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
  const nodesQuery = useInfraNodes();
  const [enrollOpen, setEnrollOpen] = useState(false);
  const [addDataOpen, setAddDataOpen] = useState(false);
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState("all");
  const [roleFilter, setRoleFilter] = useState("all");

  const all = nodesQuery.data?.items ?? [];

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

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between gap-2">
        <div>
          <h2 className="text-lg font-semibold">Nodes</h2>
          <p className="text-sm text-muted-foreground">
            {items.length === all.length
              ? `${all.length} node${all.length === 1 ? "" : "s"} enrolled in this workspace.`
              : `${items.length} of ${all.length} nodes shown.`}
          </p>
        </div>
        <div className="flex items-center gap-2">
          <Button
            variant="outline"
            size="icon"
            onClick={() => nodesQuery.refetch()}
            aria-label="Refresh nodes"
          >
            <RefreshCw className="h-4 w-4" />
          </Button>
          {/* PLAN_7 T6: the guided path — pick Linux / Docker / Kubernetes / Direct
              OTLP and end on a live "receiving" indicator. "Enroll node" stays for the
              registry case: recording a host with its cloud metadata, no install yet. */}
          <Button variant="outline" onClick={() => setEnrollOpen(true)}>
            Enroll node
          </Button>
          <Button onClick={() => setAddDataOpen(true)}>
            <Plus className="h-4 w-4" />
            Add data
          </Button>
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <Input
          placeholder="Filter by name…"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          className="w-56"
        />
        <Select value={statusFilter} onValueChange={(v) => setStatusFilter(v ?? "all")}>
          <SelectTrigger className="w-36">
            <SelectValue placeholder="Status" />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">All statuses</SelectItem>
            <SelectItem value="online">online</SelectItem>
            <SelectItem value="degraded">degraded</SelectItem>
            <SelectItem value="upgrading">upgrading</SelectItem>
            <SelectItem value="offline">offline</SelectItem>
          </SelectContent>
        </Select>
        <Select value={roleFilter} onValueChange={(v) => setRoleFilter(v ?? "all")}>
          <SelectTrigger className="w-40">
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
      </div>

      <QueryState
        isLoading={nodesQuery.isLoading}
        isError={nodesQuery.isError}
        error={nodesQuery.error}
        isEmpty={items.length === 0}
        emptyIcon={Server}
        emptyTitle="No nodes yet"
        emptyText="Enroll a node to start collecting metrics and running workloads."
        onRetry={() => nodesQuery.refetch()}
      >
        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3 2xl:grid-cols-4">
          {items.map((node) => (
            <NodeCard key={node.id} node={node} />
          ))}
        </div>
      </QueryState>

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

function statusDot(status: string): string {
  const s = status.toLowerCase();
  if (s === "online") return "bg-emerald-500";
  if (s.includes("offline") || s.includes("error") || s.includes("fail")) return "bg-destructive";
  return "bg-amber-500";
}

function NodeCard({ node }: { node: InfraNode }) {
  const host = node.host;
  const online = node.status.toLowerCase() === "online";
  // Load per core is the one number that says "oversubscribed" rather than "busy";
  // it reads against the core count, never against 100. Absent = not reported.
  const loadPerCore =
    host?.loadAvg?.length && host.cpuCores ? host.loadAvg[0] / host.cpuCores : null;
  const loadPct = loadPerCore == null ? 0 : Math.min(100, loadPerCore * 100);
  const loadTone =
    loadPerCore == null
      ? "bg-muted-foreground/40"
      : loadPerCore >= 1
        ? "bg-destructive"
        : loadPerCore >= 0.7
          ? "bg-amber-500"
          : "bg-emerald-500";

  const specs: { key: string; icon: typeof Cpu; label: string }[] = [];
  if (host?.cpuCores) specs.push({ key: "cpu", icon: Cpu, label: `${host.cpuCores} vCPU` });
  if (host?.memTotalMb)
    specs.push({ key: "mem", icon: MemoryStick, label: `${Math.round(host.memTotalMb / 1024)} GB RAM` });
  if (host?.diskTotalGb) specs.push({ key: "disk", icon: HardDrive, label: `${Math.round(host.diskTotalGb)} GB disk` });

  const platform = [host?.os, host?.arch].filter(Boolean).join(" · ");
  const cloud = node.cloud
    ? [node.cloud.provider, node.cloud.region, node.cloud.instanceType].filter(Boolean).join(" · ")
    : null;

  return (
    <Link href={`/infrastructure/nodes/${node.id}`} className="group block focus-visible:outline-none">
      <Card className="h-full transition-colors group-hover:border-primary/50 group-hover:bg-muted/30 group-focus-visible:ring-2 group-focus-visible:ring-ring">
        <CardContent className="flex h-full flex-col gap-4 p-5">
          {/* header */}
          <div className="flex items-start justify-between gap-3">
            <div className="flex min-w-0 items-center gap-3">
              <div className="relative flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-primary/10 text-primary">
                <Server className="h-5 w-5" />
                <span
                  className={`absolute -right-0.5 -top-0.5 h-3 w-3 rounded-full border-2 border-card ${statusDot(node.status)}`}
                >
                  {online && (
                    <span className="absolute inset-0 animate-ping rounded-full bg-emerald-500/60" />
                  )}
                </span>
              </div>
              <div className="min-w-0">
                <div className="truncate font-semibold">{node.name}</div>
                <div className="truncate text-xs text-muted-foreground">
                  {platform || cloud || "platform not reported"}
                </div>
              </div>
            </div>
            <Badge variant="outline" className={statusColor(node.status)}>
              {node.status}
            </Badge>
          </div>

          {/* machine size */}
          <div className="flex flex-wrap gap-2">
            {specs.length === 0 ? (
              <span className="text-xs text-muted-foreground">Capacity not reported yet</span>
            ) : (
              specs.map(({ key, icon: Icon, label }) => (
                <span
                  key={key}
                  className="inline-flex items-center gap-1.5 rounded-md bg-muted/60 px-2 py-1 text-xs tabular-nums"
                >
                  <Icon className="h-3.5 w-3.5 text-muted-foreground" />
                  {label}
                </span>
              ))
            )}
          </div>

          {/* load per core */}
          <div className="space-y-1.5">
            <div className="flex items-center justify-between text-xs">
              <span className="text-muted-foreground">Load per core</span>
              <span className="tabular-nums">
                {loadPerCore == null ? "—" : loadPerCore.toFixed(2)}
              </span>
            </div>
            <div className="h-1.5 overflow-hidden rounded-full bg-muted">
              <div className={`h-full rounded-full ${loadTone}`} style={{ width: `${loadPct}%` }} />
            </div>
          </div>

          {/* stats */}
          <div className="grid grid-cols-3 gap-2 rounded-md border border-border/60 bg-muted/20 p-2 text-center">
            <div>
              <div className="text-sm font-semibold tabular-nums">
                {node.runningContainerCount}
                {node.containerCount > node.runningContainerCount && (
                  <span className="font-normal text-muted-foreground">/{node.containerCount}</span>
                )}
              </div>
              <div className="flex items-center justify-center gap-1 text-[11px] text-muted-foreground">
                <Box className="h-3 w-3" /> containers
              </div>
            </div>
            <div>
              <div className="truncate text-sm font-semibold">{node.agentVersion ?? "—"}</div>
              <div className="text-[11px] text-muted-foreground">agent</div>
            </div>
            <div>
              <div className="truncate text-sm font-semibold">{relativeTime(node.lastSeenAt)}</div>
              <div className="flex items-center justify-center gap-1 text-[11px] text-muted-foreground">
                <Clock className="h-3 w-3" /> last seen
              </div>
            </div>
          </div>

          {/* footer */}
          <div className="mt-auto flex items-center justify-between gap-2">
            <div className="flex min-w-0 flex-wrap gap-1">
              {node.roleTags.length === 0 ? (
                <span className="text-xs text-muted-foreground">No role tags</span>
              ) : (
                node.roleTags.map((tag) => (
                  <Badge key={tag} variant="outline" className="text-xs">
                    {tag}
                  </Badge>
                ))
              )}
            </div>
            {node.enrolled ? (
              <Badge variant="outline" className="shrink-0 border-emerald-500 text-emerald-500">
                enrolled
              </Badge>
            ) : (
              <Badge variant="outline" className="shrink-0 border-amber-500 text-amber-500">
                pending
              </Badge>
            )}
          </div>
        </CardContent>
      </Card>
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
              <div className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                Join token
              </div>
              <div className="flex items-start gap-2">
                <pre className="flex-1 overflow-x-auto rounded-md border border-border bg-muted/50 p-3 font-mono text-xs">
                  {joinToken}
                </pre>
                <Button variant="outline" size="icon" onClick={() => copy(joinToken, "Join token")}>
                  <Copy className="h-4 w-4" />
                </Button>
              </div>
            </div>

            <div className="space-y-1.5">
              <div className="text-xs font-semibold uppercase tracking-wider text-muted-foreground flex items-center gap-1">
                <TerminalSquare className="h-3.5 w-3.5" /> Run on the server
              </div>
              <p className="text-xs text-muted-foreground">
                Copy the <span className="font-mono">ibrahim-agent</span> binary for the host&apos;s
                architecture to the server (one static file, nothing to install) and run{" "}
                <span className="font-mono">install</span> as root — it enrolls with the token and
                registers a systemd service, so metrics, services and the docker socket are readable.
              </p>
              <div className="flex items-start gap-2">
                <pre className="flex-1 overflow-x-auto rounded-md border border-border bg-muted/50 p-3 font-mono text-xs whitespace-pre">
                  {agentCommand}
                </pre>
                <Button variant="outline" size="icon" onClick={() => copy(agentCommand.replace(/ \\\n/g, " "), "Command")}>
                  <Copy className="h-4 w-4" />
                </Button>
              </div>
              <p className="text-xs text-muted-foreground">
                On first run the agent generates an ed25519 keypair, exchanges this join
                token for a long-lived agent token, and stores both in{" "}
                <span className="font-mono">/etc/ibrahim/agent.json</span> (0600). It then
                connects over WSS (HTTP-poll fallback) and starts streaming metrics —
                the node flips to <span className="text-emerald-500">online</span> here
                within its report interval. Only outbound HTTPS/WSS is needed; no inbound ports.
              </p>
            </div>

            {/* ── Opt-in capabilities / policy ── */}
            <div className="space-y-1.5">
              <div className="text-xs font-semibold uppercase tracking-wider text-muted-foreground flex items-center gap-1">
                <ShieldCheck className="h-3.5 w-3.5" /> Optional capabilities (deny by default)
              </div>
              <div className="rounded-md border border-border bg-muted/30 divide-y divide-border/60">
                {AGENT_CAPABILITIES.map((c) => (
                  <div key={c.flag} className="px-3 py-2 text-xs flex flex-col gap-0.5">
                    <span className="font-mono text-foreground">{c.flag}</span>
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

            <div className="grid grid-cols-2 gap-3">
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
              <div className="grid grid-cols-2 gap-3">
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
              <div className="flex items-start gap-2 rounded-md border border-amber-500/30 bg-amber-500/5 p-3 text-xs text-muted-foreground">
                <AlertTriangle className="h-4 w-4 shrink-0 text-amber-500" />
                <div>
                  The agent currently runs on <span className="text-foreground font-medium">Linux only</span> —
                  it reads host metrics from <span className="font-mono">/proc</span> and container
                  stats from the docker socket. Windows and macOS support are on the roadmap.
                </div>
              </div>
            )}

            {/* ── What is supported / what will happen ── */}
            <div className="rounded-md border border-border bg-muted/30 p-3 space-y-2 text-xs text-muted-foreground">
              <div className="font-semibold text-foreground flex items-center gap-1.5">
                <CheckCircle2 className="h-3.5 w-3.5 text-emerald-500" /> What the agent supports
              </div>
              <ul className="list-disc pl-4 space-y-0.5">
                <li>Any Linux distro with <span className="font-mono">/proc</span> — VM, bare metal or Docker host, on any provider; one static binary, no runtime to install</li>
                <li>CPU / memory / disk / network metrics, running containers, service status</li>
                <li>Remote commands, browser terminal, file browser — each individually opt-in</li>
                <li>Outbound-only networking (HTTPS + WSS) — no inbound ports on the server</li>
              </ul>
              <div className="font-semibold text-foreground pt-1">What happens when you enroll</div>
              <ol className="list-decimal pl-4 space-y-0.5">
                <li>The node is registered in this workspace and a one-time join token is generated</li>
                <li>You run the single-file agent on the server with that token (exact command shown next)</li>
                <li>The agent creates its keypair, exchanges the token for a long-lived credential, and connects</li>
                <li>Metrics stream in and the node shows <span className="text-emerald-500">online</span>; manage it from its detail page</li>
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

