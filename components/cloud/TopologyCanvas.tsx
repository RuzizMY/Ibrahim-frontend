"use client";

// Topology canvas — the service graph. Two modes:
//   Designer  · a hand-built reference architecture (illustrative figures)
//   Live VPC  · a real graph built from a connected cloud account's inventory
// Rendered as the Topology tab of /cloud. Expects a flex parent with a height.

import { useMemo, useState, useCallback } from "react";
import ReactFlow, {
  Background,
  Controls,
  Handle,
  Position,
  BackgroundVariant,
  type Node,
  type Edge,
  type NodeProps,
  type NodeTypes,
  type OnConnect,
} from "reactflow";
import "reactflow/dist/style.css";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { useLayoutStore } from "@/lib/store";
import { cn } from "@/lib/utils";
import {
  Globe,
  Server,
  Database,
  Shield,
  Zap,
  Layers,
  Monitor,
  Archive,
  CreditCard,
  Activity,
  Cpu,
  HardDrive,
  Network,
  Plus,
  Minus,
  Package,
  CheckCircle2,
  AlertTriangle,
  BarChart3,
  GitFork,
  MemoryStick,
  X,
  Pencil,
  Cloud,
  RefreshCw,
  ChevronLeft,
  ChevronRight,
  Target,
  Boxes,
  Waypoints,
  ArrowLeftRight,
  ArrowUpDown,
} from "lucide-react";
import { useTopologyGraph } from "@/hooks/api/useObserve";
import { useCloudAccounts, useCloudResources } from "@/hooks/api/useCloudAccounts";
import type { CloudResource } from "@/lib/api/endpoints/cloud-accounts";
import { useServiceEdges } from "@/hooks/api/useTelemetry";
import type { ServiceEdgeGraph } from "@/lib/api/endpoints/telemetry";
import { QueryState } from "@/components/api/QueryState";
import { AccountPicker, MiniChart } from "@/components/cloud/shared";
import { CloudAccountsModal } from "@/components/cloud/CloudAccountsModal";
import {
  OK_STATUS,
  pickMeta,
  ResourceMetricSpark,
  resourceMetrics,
} from "@/components/cloud/CloudResources";

// ─── Types ────────────────────────────────────────────────────────────────────

type CloudProvider = "aws" | "gcp" | "azure";
type LbType = "application" | "network";
type NodeStatus = "healthy" | "degraded" | "critical";

type InfraNodeData = {
  label: string;
  nodeType: string;
  status: NodeStatus;
  subtitle?: string;
  cpu?: number;
  mem?: number;
  index?: number;
  category?: string;
  serviceProvider?: string;
  vertical?: boolean;
};

type ExtraService = {
  id: string;
  label: string;
  category: string;
  serviceProvider: string;
};

type WorkspaceConfig = {
  id: string;
  name: string;
  provider: CloudProvider;
  showReverseProxy: boolean;
  showApiGateway: boolean;
  showLoadBalancer: boolean;
  lbType: LbType;
  serverCount: number;
  extraServices: ExtraService[];
};

// ─── Mock data ─────────────────────────────────────────────────────────────────

const CPU_HISTORY = [
  { t: "10:00", v: 45 }, { t: "10:05", v: 52 }, { t: "10:10", v: 38 },
  { t: "10:15", v: 71 }, { t: "10:20", v: 65 }, { t: "10:25", v: 49 }, { t: "10:30", v: 55 },
];
const MEM_HISTORY = [
  { t: "10:00", v: 62 }, { t: "10:05", v: 63 }, { t: "10:10", v: 61 },
  { t: "10:15", v: 68 }, { t: "10:20", v: 67 }, { t: "10:25", v: 65 }, { t: "10:30", v: 66 },
];
const NET_HISTORY = [
  { t: "10:00", v: 120 }, { t: "10:05", v: 135 }, { t: "10:10", v: 98 },
  { t: "10:15", v: 210 }, { t: "10:20", v: 185 }, { t: "10:25", v: 142 }, { t: "10:30", v: 160 },
];

type SvcStatus = "active" | "degraded" | "stopped";
const RUNNING_SERVICES: { name: string; status: SvcStatus; pid: number; port: number | null }[] = [
  { name: "nginx", status: "active", pid: 1234, port: 80 },
  { name: "node (app)", status: "active", pid: 5678, port: 3000 },
  { name: "cron", status: "active", pid: 9012, port: null },
  { name: "sshd", status: "active", pid: 345, port: 22 },
  { name: "datadog-agent", status: "degraded", pid: 678, port: null },
];
const INSTALLED_PACKAGES = [
  "nodejs v20.11", "nginx 1.24", "postgresql-client 16",
  "redis-cli 7.2", "docker 24.0", "git 2.43", "python3 3.11", "curl 8.4",
];

// ─── Category icon / color maps ─────────────────────────────────────────────

const CATEGORY_ICONS: Record<string, React.ElementType> = {
  compute: Server,
  storage: HardDrive,
  database: Database,
  networking: Network,
  messaging: Zap,
  devops: GitFork,
  security: Shield,
  monitoring: Activity,
  integration: Layers,
  payments: CreditCard,
  analytics: BarChart3,
  ai: Cpu,
};

const CATEGORY_COLORS: Record<string, string> = {
  compute: "text-sky-400",
  storage: "text-amber-400",
  database: "text-emerald-400",
  networking: "text-blue-400",
  messaging: "text-purple-400",
  devops: "text-orange-400",
  security: "text-red-400",
  monitoring: "text-green-400",
  integration: "text-yellow-400",
  payments: "text-pink-400",
  analytics: "text-cyan-400",
  ai: "text-violet-400",
};

const CATEGORY_BG: Record<string, string> = {
  compute: "bg-sky-500/10",
  storage: "bg-amber-500/10",
  database: "bg-emerald-500/10",
  networking: "bg-blue-500/10",
  messaging: "bg-purple-500/10",
  devops: "bg-orange-500/10",
  security: "bg-red-500/10",
  monitoring: "bg-green-500/10",
  integration: "bg-yellow-500/10",
  payments: "bg-pink-500/10",
  analytics: "bg-cyan-500/10",
  ai: "bg-violet-500/10",
};

// ─── Default workspace ────────────────────────────────────────────────────────

function makeWorkspace(name: string): WorkspaceConfig {
  return {
    id: `ws-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    name,
    provider: "aws",
    showReverseProxy: true,
    showApiGateway: true,
    showLoadBalancer: true,
    lbType: "application",
    serverCount: 2,
    extraServices: [],
  };
}


// ─── Detail Panels ────────────────────────────────────────────────────────────

function ServerDetail({ index, cpu, mem }: { index: number; cpu: number; mem: number }) {
  const disk = 34;
  const StatusIcon = cpu > 70 ? AlertTriangle : CheckCircle2;
  return (
    <div className="p-4 space-y-5">
      <div className="flex items-center justify-between">
        <div>
          <div className="text-sm font-semibold">app-server-{index + 1}</div>
          <div className="text-xs text-muted-foreground">Ubuntu 22.04 LTS · t3.medium</div>
        </div>
        <StatusIcon className={cn("h-4 w-4", cpu > 70 ? "text-amber-500" : "text-emerald-500")} />
      </div>
      <div className="space-y-3">
        <div>
          <div className="flex justify-between text-xs mb-1">
            <span className="flex items-center gap-1 text-muted-foreground"><Cpu className="h-3 w-3" />CPU</span>
            <span className={cpu > 70 ? "text-amber-400" : "text-foreground"}>{cpu}%</span>
          </div>
          <div className="h-2 rounded-full bg-muted overflow-hidden">
            <div className={cn("h-full rounded-full", cpu > 70 ? "bg-amber-500" : "bg-primary")} style={{ width: `${cpu}%` }} />
          </div>
          <MiniChart data={CPU_HISTORY} color="hsl(var(--primary))" />
        </div>
        <div>
          <div className="flex justify-between text-xs mb-1">
            <span className="flex items-center gap-1 text-muted-foreground"><MemoryStick className="h-3 w-3" />Memory</span>
            <span className="text-foreground">{mem}%</span>
          </div>
          <div className="h-2 rounded-full bg-muted overflow-hidden">
            <div className="h-full rounded-full bg-amber-500" style={{ width: `${mem}%` }} />
          </div>
          <MiniChart data={MEM_HISTORY} color="#f59e0b" />
        </div>
        <div>
          <div className="flex justify-between text-xs mb-1">
            <span className="flex items-center gap-1 text-muted-foreground"><HardDrive className="h-3 w-3" />Disk</span>
            <span className="text-foreground">{disk}%</span>
          </div>
          <div className="h-2 rounded-full bg-muted overflow-hidden">
            <div className="h-full rounded-full bg-sky-500" style={{ width: `${disk}%` }} />
          </div>
        </div>
        <div>
          <div className="flex justify-between text-xs mb-1">
            <span className="flex items-center gap-1 text-muted-foreground"><Network className="h-3 w-3" />Network</span>
            <span className="text-foreground">160 MB/s</span>
          </div>
          <MiniChart data={NET_HISTORY} color="#38bdf8" />
        </div>
      </div>
      <div>
        <div className="text-xs font-semibold text-muted-foreground uppercase tracking-wider mb-2">Running Services</div>
        <div className="space-y-1">
          {RUNNING_SERVICES.map((svc) => (
            <div key={svc.name} className="flex items-center justify-between text-xs py-1 border-b border-border/50 last:border-0">
              <div className="flex items-center gap-2">
                <div className={cn("h-1.5 w-1.5 rounded-full", svc.status === "active" ? "bg-emerald-500" : svc.status === "degraded" ? "bg-amber-500 animate-pulse" : "bg-destructive")} />
                <span className="font-mono">{svc.name}</span>
              </div>
              <div className="text-muted-foreground">{svc.port ? `:${svc.port}` : `PID ${svc.pid}`}</div>
            </div>
          ))}
        </div>
      </div>
      <div>
        <div className="text-xs font-semibold text-muted-foreground uppercase tracking-wider mb-2 flex items-center gap-1">
          <Package className="h-3 w-3" /> Installed
        </div>
        <div className="flex flex-wrap gap-1">
          {INSTALLED_PACKAGES.map((pkg) => (
            <span key={pkg} className="text-[10px] font-mono bg-muted px-1.5 py-0.5 rounded text-muted-foreground">{pkg}</span>
          ))}
        </div>
      </div>
      <div>
        <div className="text-xs font-semibold text-muted-foreground uppercase tracking-wider mb-2 flex items-center gap-1">
          <BarChart3 className="h-3 w-3" /> Request Analytics
        </div>
        <div className="grid grid-cols-2 gap-2">
          {[
            { label: "Req/s", value: "284" },
            { label: "P99 Latency", value: "42ms" },
            { label: "Error Rate", value: "0.3%" },
            { label: "Uptime", value: "99.98%" },
          ].map((m) => (
            <div key={m.label} className="bg-muted/50 rounded p-2">
              <div className="text-[10px] text-muted-foreground">{m.label}</div>
              <div className="text-sm font-semibold">{m.value}</div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

function GenericDetail({ title, subtitle, metrics }: {
  title: string;
  subtitle: string;
  metrics: { label: string; value: string; color?: string }[];
}) {
  return (
    <div className="p-4 space-y-4">
      <div>
        <div className="text-sm font-semibold">{title}</div>
        <div className="text-xs text-muted-foreground">{subtitle}</div>
      </div>
      <div className="grid grid-cols-2 gap-2">
        {metrics.map((m) => (
          <div key={m.label} className="bg-muted/50 rounded p-2">
            <div className="text-[10px] text-muted-foreground">{m.label}</div>
            <div className={cn("text-sm font-semibold", m.color ?? "text-foreground")}>{m.value}</div>
          </div>
        ))}
      </div>
    </div>
  );
}

function ServiceDetail({ service }: { service: ExtraService }) {
  const Icon = CATEGORY_ICONS[service.category] ?? Server;
  const iconColor = CATEGORY_COLORS[service.category] ?? "text-primary";
  const providerLabel = service.serviceProvider === "third_party" ? "Third Party" : service.serviceProvider.toUpperCase();
  return (
    <div className="p-4 space-y-4">
      <div className="flex items-center gap-3">
        <div className={cn("h-10 w-10 rounded-lg flex items-center justify-center", CATEGORY_BG[service.category] ?? "bg-primary/10")}>
          <Icon className={cn("h-5 w-5", iconColor)} />
        </div>
        <div>
          <div className="text-sm font-semibold">{service.label}</div>
          <div className="text-xs text-muted-foreground capitalize">{service.category} · {providerLabel}</div>
        </div>
      </div>
      <div className="grid grid-cols-2 gap-2">
        {[
          { label: "Status", value: "Active", color: "text-emerald-400" },
          { label: "Provider", value: providerLabel },
          { label: "Category", value: service.category.charAt(0).toUpperCase() + service.category.slice(1) },
          { label: "Health", value: "Healthy", color: "text-emerald-400" },
        ].map((m) => (
          <div key={m.label} className="bg-muted/50 rounded p-2">
            <div className="text-[10px] text-muted-foreground">{m.label}</div>
            <div className={cn("text-sm font-semibold", m.color ?? "text-foreground")}>{m.value}</div>
          </div>
        ))}
      </div>
      <div className="rounded-lg bg-muted/30 border border-border/50 p-3">
        <div className="text-xs text-muted-foreground">This service is connected to the application servers. Click connected nodes to trace the request path.</div>
      </div>
    </div>
  );
}


// ─── Add Service Modal ────────────────────────────────────────────────────────

type ServicesJson = Record<string, Record<string, string[]>>;

// ─── Backend topology adapter ────────────────────────────────────────────────
// The backend `/topology/graph` payload is opaque (Record<string, unknown>).
// These helpers defensively map it into the exact ServicesJson catalog shape the
// existing UI (AddServiceModal) already consumes, so the render never crashes on
// missing keys.

function asRecord(v: unknown): Record<string, unknown> {
  return v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : {};
}

function asArray(v: unknown): unknown[] {
  return Array.isArray(v) ? v : [];
}

/**
 * Map the opaque backend graph payload into the nested
 * category -> provider -> string[] catalog the UI consumes.
 * Primary source: `raw.services` (already-nested catalog). Fallback: derive the
 * catalog from `raw.nodes` by grouping node category/provider/label. Any absent
 * field defaults so nothing throws.
 */
function toServicesJson(raw: Record<string, unknown> | undefined): ServicesJson {
  const root = asRecord(raw);
  const out: ServicesJson = {};

  // Preferred: an explicit nested catalog under services/catalog/categories.
  const catalogSrc = asRecord(root.services ?? root.catalog ?? root.categories);
  for (const [category, providers] of Object.entries(catalogSrc)) {
    const provRecord = asRecord(providers);
    const catOut: Record<string, string[]> = {};
    for (const [provider, names] of Object.entries(provRecord)) {
      const list = asArray(names).map((n) => String(n)).filter(Boolean);
      if (list.length) catOut[provider] = list;
    }
    if (Object.keys(catOut).length) out[category] = catOut;
  }

  // Fallback: derive the catalog from a node list when no explicit catalog.
  if (Object.keys(out).length === 0) {
    for (const node of asArray(root.nodes)) {
      const n = asRecord(node);
      const category = typeof n.category === "string" ? n.category : undefined;
      const provider =
        typeof n.serviceProvider === "string"
          ? n.serviceProvider
          : typeof n.provider === "string"
            ? n.provider
            : undefined;
      const label =
        typeof n.label === "string" ? n.label : typeof n.name === "string" ? n.name : undefined;
      if (!category || !provider || !label) continue;
      const cat = (out[category] ??= {});
      const prov = (cat[provider] ??= []);
      if (!prov.includes(label)) prov.push(label);
    }
  }

  return out;
}

/**
 * Defensively extract the topology node list used for the empty-state check.
 * Uses `raw.nodes` when present; otherwise flattens the adapted catalog so a
 * catalog-only payload still counts as non-empty.
 */
function extractTopologyNodes(
  raw: Record<string, unknown> | undefined,
  services: ServicesJson,
): unknown[] {
  const nodes = asArray(asRecord(raw).nodes);
  if (nodes.length) return nodes;
  return Object.values(services).flatMap((prov) => Object.values(prov).flat());
}

const PROVIDER_FILTER_LABELS: Record<string, string> = {
  all: "All",
  aws: "AWS",
  google_cloud: "GCP",
  azure: "Azure",
  third_party: "3rd Party",
};

function AddServiceModal({
  services,
  existingIds,
  onAdd,
  onClose,
}: {
  services: ServicesJson;
  existingIds: Set<string>;
  onAdd: (svc: ExtraService) => void;
  onClose: () => void;
}) {
  const categories = Object.keys(services);
  const [activeCategory, setActiveCategory] = useState<string>(categories[0] ?? "");
  const [providerFilter, setProviderFilter] = useState<string>("all");

  const providerKeys = Object.keys(services[activeCategory] ?? {});

  const filteredProviders =
    providerFilter === "all" ? providerKeys : providerKeys.filter((p) => p === providerFilter);

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-background/60 backdrop-blur-sm">
      <Card className="w-[700px] max-h-[82vh] flex flex-col bg-card border border-border shadow-2xl overflow-hidden">
        {/* Header */}
        <div className="flex items-center justify-between px-5 py-4 border-b border-border shrink-0">
          <div>
            <div className="text-sm font-semibold">Add Service</div>
            <div className="text-xs text-muted-foreground">Pick a cloud service to add to the architecture</div>
          </div>
          <Button variant="ghost" size="icon" className="h-7 w-7" onClick={onClose}>
            <X className="h-4 w-4" />
          </Button>
        </div>

        {/* Provider filter */}
        <div className="flex items-center gap-1 px-5 py-2 border-b border-border shrink-0 bg-muted/20">
          <span className="text-xs text-muted-foreground mr-1">Provider:</span>
          {Object.entries(PROVIDER_FILTER_LABELS).map(([key, label]) => (
            <button
              key={key}
              onClick={() => setProviderFilter(key)}
              className={cn(
                "px-2.5 py-1 rounded text-xs font-medium transition-colors",
                providerFilter === key
                  ? "bg-primary/15 text-primary border border-primary/30"
                  : "text-muted-foreground hover:text-foreground hover:bg-muted/60"
              )}
            >
              {label}
            </button>
          ))}
        </div>

        {/* Body */}
        <div className="flex flex-1 min-h-0 overflow-hidden">
          {/* Category sidebar */}
          <div className="w-40 shrink-0 border-r border-border overflow-y-auto py-2">
            {categories.map((cat) => {
              const Icon = CATEGORY_ICONS[cat] ?? Server;
              return (
                <button
                  key={cat}
                  onClick={() => setActiveCategory(cat)}
                  className={cn(
                    "w-full flex items-center gap-2.5 px-3 py-2 text-xs font-medium transition-colors text-left",
                    activeCategory === cat
                      ? "bg-primary/10 text-primary"
                      : "text-muted-foreground hover:text-foreground hover:bg-muted/50"
                  )}
                >
                  <Icon className={cn("h-3.5 w-3.5 shrink-0", activeCategory === cat ? "text-primary" : CATEGORY_COLORS[cat])} />
                  <span className="capitalize">{cat}</span>
                </button>
              );
            })}
          </div>

          {/* Service list */}
          <div className="flex-1 overflow-y-auto p-4 space-y-5">
            {filteredProviders.length === 0 ? (
              <div className="flex flex-col items-center justify-center h-40 text-muted-foreground">
                <Server className="h-8 w-8 mb-2 opacity-30" />
                <div className="text-xs">No services for this filter</div>
              </div>
            ) : (
              filteredProviders.map((providerKey) => {
                const providerServices = services[activeCategory]?.[providerKey] ?? [];
                return (
                  <div key={providerKey}>
                    <div className="text-[10px] font-semibold uppercase tracking-wider text-muted-foreground mb-2">
                      {PROVIDER_FILTER_LABELS[providerKey] ?? providerKey}
                    </div>
                    <div className="grid grid-cols-2 gap-1.5">
                      {providerServices.map((svcName) => {
                        const svcId = `${activeCategory}:${providerKey}:${svcName}`;
                        const isAdded = existingIds.has(svcId);
                        const Icon = CATEGORY_ICONS[activeCategory] ?? Server;
                        return (
                          <div
                            key={svcName}
                            className={cn(
                              "flex items-center justify-between gap-2 px-3 py-2 rounded-lg border text-xs transition-colors",
                              isAdded
                                ? "border-emerald-500/30 bg-emerald-500/5 text-emerald-400"
                                : "border-border/60 bg-muted/20 hover:bg-muted/40 text-foreground"
                            )}
                          >
                            <div className="flex items-center gap-2 min-w-0">
                              <Icon className={cn("h-3.5 w-3.5 shrink-0", CATEGORY_COLORS[activeCategory])} />
                              <span className="truncate">{svcName}</span>
                            </div>
                            {isAdded ? (
                              <CheckCircle2 className="h-3.5 w-3.5 shrink-0 text-emerald-500" />
                            ) : (
                              <button
                                onClick={() =>
                                  onAdd({
                                    id: svcId,
                                    label: svcName,
                                    category: activeCategory,
                                    serviceProvider: providerKey,
                                  })
                                }
                                className="shrink-0 h-5 w-5 flex items-center justify-center rounded bg-primary/15 hover:bg-primary/30 text-primary transition-colors"
                              >
                                <Plus className="h-3 w-3" />
                              </button>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  </div>
                );
              })
            )}
          </div>
        </div>

        {/* Footer */}
        <div className="flex items-center justify-between px-5 py-3 border-t border-border shrink-0 bg-muted/20">
          <div className="text-xs text-muted-foreground">
            {existingIds.size} service{existingIds.size !== 1 ? "s" : ""} added
          </div>
          <Button size="sm" className="h-7 text-xs" onClick={onClose}>Done</Button>
        </div>
      </Card>
    </div>
  );
}

// ─── Custom ReactFlow Node ────────────────────────────────────────────────────

const NODE_ICONS: Record<string, React.ElementType> = {
  client: Monitor,
  cdn: Globe,
  reverseProxy: Shield,
  apiGateway: Zap,
  loadBalancer: GitFork,
  server: Server,
  database: Database,
  cache: Archive,
  service: Server,
};

const STATUS_DOT: Record<NodeStatus, string> = {
  healthy: "bg-emerald-500",
  degraded: "bg-amber-500 animate-pulse",
  critical: "bg-destructive animate-pulse",
};

function InfraNodeComponent({ data, selected }: NodeProps<InfraNodeData>) {
  const isService = data.nodeType === "service";
  const Icon = isService
    ? (CATEGORY_ICONS[data.category ?? ""] ?? Server)
    : (NODE_ICONS[data.nodeType] ?? Server);
  const iconColor = isService ? (CATEGORY_COLORS[data.category ?? ""] ?? "text-primary") : "text-primary";
  const iconBg = isService ? (CATEGORY_BG[data.category ?? ""] ?? "bg-primary/10") : "bg-primary/10";

  return (
    <div
      className={cn(
        "relative flex flex-col items-center gap-2 px-4 py-3 rounded-xl border bg-card text-card-foreground shadow-lg cursor-pointer select-none transition-all",
        selected
          ? "border-primary ring-2 ring-primary/30"
          : "border-border/80 hover:border-primary/50 hover:shadow-primary/10"
      )}
      style={{ minWidth: 130 }}
    >
      <Handle
        type="target"
        position={data.vertical ? Position.Top : Position.Left}
        style={{ background: "var(--color-border, #3f3f46)", border: "2px solid var(--color-border, #3f3f46)", width: 8, height: 8 }}
      />
      <div className={cn("absolute -top-1.5 -right-1.5 h-3 w-3 rounded-full border-2 border-card", STATUS_DOT[data.status])} />
      <div className={cn("flex h-10 w-10 items-center justify-center rounded-lg", iconBg)}>
        <Icon className={cn("h-5 w-5", iconColor)} />
      </div>
      <div className="text-center">
        <div className="text-xs font-semibold text-foreground leading-tight">{data.label}</div>
        {data.subtitle && <div className="text-[10px] text-muted-foreground mt-0.5 max-w-[180px] truncate" title={data.subtitle}>{data.subtitle}</div>}
      </div>
      {data.nodeType === "server" && data.cpu !== undefined && data.mem !== undefined && (
        <div className="w-full space-y-1 mt-0.5">
          <div className="flex items-center gap-1.5">
            <span className="text-[9px] text-muted-foreground w-6">CPU</span>
            <div className="flex-1 h-1.5 rounded-full bg-muted/80 overflow-hidden">
              <div className={cn("h-full rounded-full", data.cpu > 70 ? "bg-amber-500" : "bg-primary")} style={{ width: `${data.cpu}%` }} />
            </div>
            <span className="text-[9px] text-muted-foreground w-5 text-right">{data.cpu}%</span>
          </div>
          <div className="flex items-center gap-1.5">
            <span className="text-[9px] text-muted-foreground w-6">MEM</span>
            <div className="flex-1 h-1.5 rounded-full bg-muted/80 overflow-hidden">
              <div className="h-full rounded-full bg-amber-500" style={{ width: `${data.mem}%` }} />
            </div>
            <span className="text-[9px] text-muted-foreground w-5 text-right">{data.mem}%</span>
          </div>
        </div>
      )}
      <Handle
        type="source"
        position={data.vertical ? Position.Bottom : Position.Right}
        style={{ background: "var(--color-border, #3f3f46)", border: "2px solid var(--color-border, #3f3f46)", width: 8, height: 8 }}
      />
    </div>
  );
}

// ─── Live VPC topology node + graph (built from real cloud resources) ─────────

type CloudNodeData = { label: string; resType: string; status: string; subtitle?: string; resource: CloudResource; vertical?: boolean };

const CLOUD_NODE_META: Record<string, { icon: React.ElementType; color: string; bg: string }> = {
  vpc: { icon: Network, color: "text-blue-400", bg: "bg-blue-500/10" },
  subnet: { icon: Boxes, color: "text-sky-400", bg: "bg-sky-500/10" },
  ec2: { icon: Server, color: "text-emerald-400", bg: "bg-emerald-500/10" },
  nat_gateway: { icon: Waypoints, color: "text-amber-400", bg: "bg-amber-500/10" },
  elbv2: { icon: GitFork, color: "text-purple-400", bg: "bg-purple-500/10" },
  elbv2_listener: { icon: Activity, color: "text-cyan-400", bg: "bg-cyan-500/10" },
  elbv2_rule: { icon: GitFork, color: "text-fuchsia-400", bg: "bg-fuchsia-500/10" },
  elbv2_target_group: { icon: Target, color: "text-teal-400", bg: "bg-teal-500/10" },
  // DigitalOcean
  droplet: { icon: Server, color: "text-emerald-400", bg: "bg-emerald-500/10" },
  database: { icon: Database, color: "text-green-400", bg: "bg-green-500/10" },
  load_balancer: { icon: GitFork, color: "text-purple-400", bg: "bg-purple-500/10" },
  kubernetes: { icon: Boxes, color: "text-sky-400", bg: "bg-sky-500/10" },
};

// ── Per-provider resource-type filters for the Live VPC graph ──
// Keys match `metadata.service` on the live inventory; labels use each
// provider's own vocabulary. Providers absent here have no topology view yet.

type VpcTypeFilter = { key: string; label: string };

const VPC_TYPE_FILTERS: Record<string, VpcTypeFilter[]> = {
  aws: [
    { key: "vpc", label: "VPC" },
    { key: "subnet", label: "Subnets" },
    { key: "ec2", label: "EC2" },
    { key: "nat_gateway", label: "NAT" },
    { key: "elbv2", label: "Load Balancers" },
    { key: "elbv2_listener", label: "Listeners" },
    { key: "elbv2_rule", label: "Rules" },
  ],
  digitalocean: [
    { key: "vpc", label: "VPC" },
    { key: "droplet", label: "Droplets" },
    { key: "database", label: "Databases" },
    { key: "load_balancer", label: "Load Balancers" },
    { key: "kubernetes", label: "Kubernetes" },
  ],
};

type ShowFn = (key: string) => boolean;

const HEALTH_DOT: Record<string, string> = {
  healthy: "bg-emerald-500",
  degraded: "bg-amber-500 animate-pulse",
  unhealthy: "bg-destructive animate-pulse",
};

function CloudInfraNodeComponent({ data, selected }: NodeProps<CloudNodeData>) {
  const meta = CLOUD_NODE_META[data.resType] ?? { icon: Server, color: "text-primary", bg: "bg-primary/10" };
  const Icon = meta.icon;
  const ok = OK_STATUS.has(data.status);
  // Rule nodes carry a rolled-up target-group health status. Fall back to the
  // running/available check for everything else.
  const dotClass = HEALTH_DOT[data.status] ?? (ok ? "bg-emerald-500" : "bg-amber-500");
  return (
    <div
      className={cn(
        "relative flex flex-col items-center gap-1.5 px-3 py-2.5 rounded-xl border bg-card shadow-lg cursor-pointer select-none transition-all",
        selected ? "border-primary ring-2 ring-primary/30" : "border-border/80 hover:border-primary/50",
      )}
      style={{ minWidth: 130 }}
    >
      <Handle type="target" position={data.vertical ? Position.Top : Position.Left} style={{ background: "#3f3f46", width: 8, height: 8 }} />
      <div className={cn("absolute -top-1.5 -right-1.5 h-3 w-3 rounded-full border-2 border-card", dotClass)} />
      <div className={cn("flex h-9 w-9 items-center justify-center rounded-lg", meta.bg)}>
        <Icon className={cn("h-5 w-5", meta.color)} />
      </div>
      <div className="text-center">
        <div className="text-xs font-semibold text-foreground leading-tight max-w-[150px] truncate">{data.label}</div>
        {data.subtitle && (
          <div className="text-[10px] text-muted-foreground mt-0.5 max-w-[180px] truncate" title={data.subtitle}>
            {data.subtitle}
          </div>
        )}
      </div>
      <Handle type="source" position={data.vertical ? Position.Bottom : Position.Right} style={{ background: "#3f3f46", width: 8, height: 8 }} />
    </div>
  );
}

const rmeta = (r: CloudResource): Record<string, unknown> => (r.metadata ?? {}) as Record<string, unknown>;
const svcOf = (r: CloudResource): string => {
  const s = rmeta(r).service;
  return typeof s === "string" ? s : "";
};

const recordArray = (value: unknown): Array<Record<string, unknown>> =>
  Array.isArray(value)
    ? value.filter((item): item is Record<string, unknown> => typeof item === "object" && item !== null)
    : [];

const stringValue = (...values: unknown[]): string => {
  const value = values.find((item) => typeof item === "string" || typeof item === "number");
  return value === undefined ? "" : String(value);
};

const stringArray = (value: unknown): string[] =>
  Array.isArray(value)
    ? value.flatMap((item) => {
        if (typeof item === "string" || typeof item === "number") return [String(item)];
        if (typeof item !== "object" || item === null) return [];
        const record = item as Record<string, unknown>;
        const nested = stringValue(record.certificateArn, record.arn, record.value);
        return nested ? [nested] : [];
      })
    : typeof value === "string" || typeof value === "number"
      ? [String(value)]
      : [];

function arnLabel(value: string): string {
  const parts = value.split("/");
  return parts.length > 1 ? parts.slice(-2).join("/") : value;
}

function conditionSummary(condition: Record<string, unknown>): string {
  const field = stringValue(condition.field, condition.type) || "condition";
  let values = stringArray(condition.values);

  if (values.length === 0) {
    for (const configName of [
      "hostHeaderConfig",
      "pathPatternConfig",
      "httpHeaderConfig",
      "httpRequestMethodConfig",
      "queryStringConfig",
      "sourceIpConfig",
    ]) {
      const config = condition[configName];
      if (typeof config !== "object" || config === null) continue;
      const record = config as Record<string, unknown>;
      values = stringArray(record.values ?? record.regexValues);
      if (values.length > 0) break;
    }
  }

  return values.length > 0 ? `${field}: ${values.join(", ")}` : field;
}

function actionSummary(action: Record<string, unknown>): string {
  const type = stringValue(action.type) || "action";
  const forwardConfig = typeof action.forwardConfig === "object" && action.forwardConfig !== null
    ? action.forwardConfig as Record<string, unknown>
    : undefined;
  const targetGroups = recordArray(action.targetGroups ?? forwardConfig?.targetGroups);
  const directTarget = stringValue(action.targetGroupName, action.targetGroupArn);

  if (type === "forward") {
    const targets = [
      ...(directTarget ? [arnLabel(directTarget)] : []),
      ...targetGroups.map((target) => {
        const id = stringValue(target.name, target.targetGroupName, target.targetGroupArn, target.arn);
        const weight = stringValue(target.weight);
        return `${arnLabel(id || "target group")}${weight ? ` (${weight})` : ""}`;
      }),
    ];
    return targets.length > 0 ? `Forward → ${targets.join(", ")}` : "Forward";
  }

  if (type === "redirect") {
    const redirect = (action.redirect ?? action.redirectConfig) as Record<string, unknown> | undefined;
    if (redirect && typeof redirect === "object") {
      const protocol = stringValue(redirect.protocol) || "#{protocol}";
      const host = stringValue(redirect.host) || "#{host}";
      const port = stringValue(redirect.port);
      const path = stringValue(redirect.path);
      const status = stringValue(redirect.statusCode);
      return `Redirect → ${protocol.toLowerCase()}://${host}${port ? `:${port}` : ""}${path || ""}${status ? ` (${status})` : ""}`;
    }
    return "Redirect";
  }

  if (type === "fixed-response") {
    const response = (action.fixedResponse ?? action.fixedResponseConfig) as Record<string, unknown> | undefined;
    const status = response && typeof response === "object" ? stringValue(response.statusCode) : "";
    return `Fixed response${status ? ` · ${status}` : ""}`;
  }

  return type;
}

function listenerResource(lb: CloudResource, listener: Record<string, unknown>, index: number): CloudResource {
  const listenerArn = stringValue(listener.listenerArn, listener.arn, listener.id) || `${lb.id}:listener:${index}`;
  const protocol = stringValue(listener.protocol).toUpperCase();
  const port = stringValue(listener.port);
  const certificates = stringArray(listener.certificateArns ?? listener.certificates);
  return {
    id: listenerArn,
    type: "loadbalancer",
    name: stringValue(listener.name) || [protocol || "Listener", port].filter(Boolean).join(":"),
    region: lb.region,
    status: "active",
    metadata: {
      service: "elbv2_listener",
      loadBalancerId: lb.id,
      listenerArn,
      protocol,
      port,
      sslPolicy: listener.sslPolicy,
      certificateArns: certificates,
      defaultActions: recordArray(listener.defaultActions),
    },
  };
}

function ruleResource(
  lb: CloudResource,
  listener: CloudResource,
  rule: Record<string, unknown>,
  index: number,
): CloudResource {
  const ruleArn = stringValue(rule.ruleArn, rule.arn, rule.id) || `${listener.id}:rule:${index}`;
  const priority = stringValue(rule.priority);
  const isDefault = rule.isDefault === true || priority.toLowerCase() === "default";
  const conditions = recordArray(rule.conditions);
  const actions = recordArray(rule.actions);
  const subtitle = isDefault
    ? "Default action"
    : conditions.map(conditionSummary).filter(Boolean).join(" · ") || actions.map(actionSummary).join(" · ");

  return {
    id: ruleArn,
    type: "loadbalancer",
    name: stringValue(rule.name) || (isDefault ? "Default rule" : `Rule ${priority || index + 1}`),
    region: lb.region,
    status: "active",
    metadata: {
      service: "elbv2_rule",
      loadBalancerId: lb.id,
      listenerId: listener.id,
      ruleArn,
      priority: priority || index + 1,
      isDefault,
      conditions,
      actions,
      subtitle,
    },
  };
}

// ── Target groups: the backend pool of registered backends a listener/rule
// forwards to. Attached (with live per-target health) under
// lb.metadata.targetGroups = [{ name, protocol, port, health: [{target,state}] }].

type TgTarget = { target: string; state: string };

const TG_STATE_BADGE: Record<string, string> = {
  healthy: "border-emerald-500/50 text-emerald-400",
  unhealthy: "border-destructive/50 text-destructive",
  draining: "border-amber-500/50 text-amber-400",
  initial: "border-amber-500/50 text-amber-400",
  unused: "border-border text-muted-foreground",
  unavailable: "border-border text-muted-foreground",
};

function tgHealthList(tg: Record<string, unknown>): TgTarget[] {
  return recordArray(tg.health).map((h) => ({
    target: stringValue(h.target, h.id, h.instanceId),
    state: stringValue(h.state, h.status).toLowerCase(),
  }));
}

/** Roll per-target states up into one node status. */
function tgStatus(health: TgTarget[]): string {
  if (health.length === 0) return "unknown";
  const healthy = health.filter((h) => h.state === "healthy").length;
  if (healthy === health.length) return "healthy";
  if (healthy === 0) return "unhealthy";
  return "degraded";
}

function targetGroupResource(lb: CloudResource, tg: Record<string, unknown>, index: number): CloudResource {
  const name = stringValue(tg.name, tg.targetGroupName) || `target-group-${index + 1}`;
  const protocol = stringValue(tg.protocol).toUpperCase();
  const port = stringValue(tg.port);
  const health = tgHealthList(tg);
  return {
    id: `${lb.id}:tg:${name}`,
    type: "loadbalancer",
    name,
    region: lb.region,
    status: tgStatus(health),
    metadata: { service: "elbv2_target_group", loadBalancerId: lb.id, protocol, port, health },
  };
}

/** Short target-group name from an ARN (…:targetgroup/NAME/ID). */
function tgNameFromArn(arn: string): string {
  const after = arn.split("targetgroup/")[1];
  return after ? after.split("/")[0] : arnLabel(arn);
}

/** Target-group names a listener/rule action forwards to. */
function actionTargetGroupNames(action: Record<string, unknown>): string[] {
  const arns = [
    stringValue(action.targetGroupArn, action.targetGroupName),
    ...recordArray(action.targetGroups).map((t) =>
      stringValue(t.targetGroupArn, t.targetGroupName, t.name, t.arn),
    ),
  ].filter(Boolean);
  return arns.map((a) => (a.includes("targetgroup/") ? tgNameFromArn(a) : a));
}

/**
 * Build a VPC → subnet → EC2/NAT and VPC → ALB → listener → rule graph
 * purely from the live
 * `/resources` inventory. EC2 carries vpcId/subnetId, subnets carry vpcId, NAT
 * carries subnet/vpc, and LB carries vpcId plus nested listeners/rules — enough to draw the containment tree with
 * no backend topology endpoint. Resources that don't match a parent land in an
 * "unassigned" column so nothing is silently dropped.
 *
 * `show` toggles resource types on/off. Hidden layers collapse instead of
 * orphaning children: subnets hidden → EC2/NAT edge straight to their VPC;
 * VPC hidden → subnets become top-level bands; listeners hidden → single LB node.
 */
function buildVpcGraph(resources: CloudResource[], show: ShowFn = () => true): { nodes: Node[]; edges: Edge[] } {
  const showVpc = show("vpc");
  const showSubnet = show("subnet");
  const vpcs = showVpc ? resources.filter((r) => svcOf(r) === "vpc") : [];
  const subnets = showSubnet ? resources.filter((r) => svcOf(r) === "subnet") : [];
  const instances = show("ec2") ? resources.filter((r) => svcOf(r) === "ec2") : [];
  const nats = show("nat_gateway") ? resources.filter((r) => svcOf(r) === "nat_gateway") : [];
  const lbs = show("elbv2") ? resources.filter((r) => svcOf(r) === "elbv2") : [];

  const nodes: Node[] = [];
  const edges: Edge[] = [];
  const edgeStyle = { stroke: "hsl(220 10% 40%)", strokeWidth: 1.5 };
  let eid = 0;
  const addEdge = (source: string, target: string) => { edges.push({ id: `ve-${eid++}`, source, target, style: edgeStyle }); };

  const mkNode = (r: CloudResource, resType: string, x: number, yy: number, subtitle?: string): Node => ({
    id: r.id,
    type: "cloud",
    position: { x, y: yy },
    data: { label: r.name || r.id, resType, status: r.status, subtitle, resource: r } satisfies CloudNodeData,
  });

  const COL_VPC = 40, COL_SUBNET = 320, COL_LEAF = 620, COL_RULE = 920;
  const ROW_H = 96, GROUP_GAP = 28, BAND_GAP = 60;
  let y = 20;
  const seen = new Set<string>();

  // The ALB expands into listener → rule wiring nodes. Target groups are NOT drawn
  // as nodes; instead each rule (and each default-only listener) carries the
  // resolved target groups + live target health in its metadata, surfaced in the
  // right panel on click (see CloudNodeDetail / TargetGroupHealthList).
  const addLoadBalancerTree = (lb: CloudResource, top: number, vpcId?: string): number => {
    const listeners = show("elbv2_listener") ? recordArray(rmeta(lb).listeners) : [];
    const tgDefs = recordArray(rmeta(lb).targetGroups);
    const tgByName = new Map<string, Record<string, unknown>>();
    tgDefs.forEach((tg) => {
      const name = stringValue(tg.name, tg.targetGroupName);
      if (name) tgByName.set(name, tg);
    });
    // Resolve an action list's forward targets into full TG resources (with health).
    const resolveTgs = (actions: Array<Record<string, unknown>>): CloudResource[] => {
      const names = new Set<string>();
      for (const a of actions) for (const n of actionTargetGroupNames(a)) names.add(n);
      return [...names]
        .map((n) => tgByName.get(n))
        .filter((tg): tg is Record<string, unknown> => tg !== undefined)
        .map((tg, i) => targetGroupResource(lb, tg, i));
    };

    const tgCount = tgDefs.length;
    const lbSubtitle = (listenerN: number) => {
      const listenerLabel = listenerN > 0 ? ` · ${listenerN} listener${listenerN === 1 ? "" : "s"}` : "";
      const tgLabel = tgCount > 0 ? ` · ${tgCount} TG${tgCount === 1 ? "" : "s"}` : "";
      const unassignedLabel = vpcId ? "" : " · unassigned";
      return `${String(rmeta(lb).lbType ?? "lb")}${listenerLabel}${tgLabel}${unassignedLabel}`;
    };

    // No listeners (or token lacks DescribeListeners) → single LB node.
    if (listeners.length === 0) {
      nodes.push(mkNode(lb, "elbv2", COL_SUBNET, top, lbSubtitle(0)));
      seen.add(lb.id);
      if (vpcId) addEdge(vpcId, lb.id);
      return ROW_H;
    }

    let listenerY = top;
    for (const [listenerIndex, listener] of listeners.entries()) {
      const rules = show("elbv2_rule") ? recordArray(listener.rules) : [];
      const listenerRes = listenerResource(lb, listener, listenerIndex);
      // Default-only listeners (NLB / no extra rules) carry their TGs directly.
      if (rules.length === 0) {
        listenerRes.metadata = { ...rmeta(listenerRes), targetGroups: resolveTgs(recordArray(listener.defaultActions)) };
      }
      const listenerBlockH = Math.max(ROW_H, rules.length * ROW_H);
      const listenerNodeId = `listener:${listenerRes.id}`;
      const listenerLabel = [stringValue(listener.protocol).toUpperCase(), stringValue(listener.port)].filter(Boolean).join(":") || "Listener";
      nodes.push({
        ...mkNode(listenerRes, "elbv2_listener", COL_LEAF, listenerY + (listenerBlockH - ROW_H) / 2, listenerLabel),
        id: listenerNodeId,
      });
      addEdge(lb.id, listenerNodeId);

      rules.forEach((rule, ruleIndex) => {
        const ruleRes = ruleResource(lb, listenerRes, rule, ruleIndex);
        const resolved = resolveTgs(recordArray(rmeta(ruleRes).actions));
        const health = resolved.flatMap((tg) => (rmeta(tg).health as TgTarget[] | undefined) ?? []);
        ruleRes.metadata = { ...rmeta(ruleRes), targetGroups: resolved };
        if (resolved.length > 0) ruleRes.status = tgStatus(health);
        const ruleNodeId = `rule:${ruleRes.id}`;
        nodes.push({
          ...mkNode(ruleRes, "elbv2_rule", COL_RULE, listenerY + ruleIndex * ROW_H, stringValue(rmeta(ruleRes).subtitle)),
          id: ruleNodeId,
        });
        addEdge(listenerNodeId, ruleNodeId);
      });

      listenerY += listenerBlockH + GROUP_GAP;
    }

    const blockH = Math.max(ROW_H, listenerY - top - GROUP_GAP);
    nodes.push(mkNode(lb, "elbv2", COL_SUBNET, top + (blockH - ROW_H) / 2, lbSubtitle(listeners.length)));
    seen.add(lb.id);
    if (vpcId) addEdge(vpcId, lb.id);
    return blockH;
  };

  for (const vpc of vpcs) {
    const bandTop = y;
    const vpcSubnets = subnets.filter((s) => rmeta(s).vpcId === vpc.id);
    let subY = y;

    for (const subnet of vpcSubnets) {
      const leaves = [
        ...instances.filter((i) => rmeta(i).subnetId === subnet.id),
        ...nats.filter((n) => rmeta(n).subnetId === subnet.id),
      ];
      const blockH = Math.max(ROW_H, leaves.length * ROW_H);
      nodes.push(mkNode(subnet, "subnet", COL_SUBNET, subY + (blockH - ROW_H) / 2, String(rmeta(subnet).cidr ?? rmeta(subnet).az ?? "")));
      seen.add(subnet.id);
      addEdge(vpc.id, subnet.id);

      let leafY = subY;
      for (const leaf of leaves) {
        const rt = svcOf(leaf) === "nat_gateway" ? "nat_gateway" : "ec2";
        const sub = rt === "ec2" ? String(rmeta(leaf).instanceType ?? "") : "NAT";
        nodes.push(mkNode(leaf, rt, COL_LEAF, leafY, sub));
        seen.add(leaf.id);
        addEdge(subnet.id, leaf.id);
        leafY += ROW_H;
      }
      subY += blockH + GROUP_GAP;
    }

    // Subnets hidden → wire this VPC's EC2/NAT straight to the VPC node.
    if (!showSubnet) {
      const direct = [
        ...instances.filter((i) => rmeta(i).vpcId === vpc.id),
        ...nats.filter((n) => rmeta(n).vpcId === vpc.id),
      ];
      let leafY = subY;
      for (const leaf of direct) {
        const rt = svcOf(leaf) === "nat_gateway" ? "nat_gateway" : "ec2";
        const sub = rt === "ec2" ? String(rmeta(leaf).instanceType ?? "") : "NAT";
        nodes.push(mkNode(leaf, rt, COL_LEAF, leafY, sub));
        seen.add(leaf.id);
        addEdge(vpc.id, leaf.id);
        leafY += ROW_H;
      }
      if (direct.length > 0) subY += direct.length * ROW_H + GROUP_GAP;
    }

    for (const lb of lbs.filter((l) => rmeta(l).vpcId === vpc.id)) {
      subY += addLoadBalancerTree(lb, subY, vpc.id) + GROUP_GAP;
    }

    const bandH = Math.max(ROW_H, subY - bandTop);
    nodes.push(mkNode(vpc, "vpc", COL_VPC, bandTop + (bandH - ROW_H) / 2, String(rmeta(vpc).cidr ?? "")));
    y = bandTop + bandH + BAND_GAP;
  }

  // VPCs hidden → promote subnets to top-level bands so leaves stay grouped.
  if (!showVpc && showSubnet) {
    for (const subnet of subnets) {
      const leaves = [
        ...instances.filter((i) => rmeta(i).subnetId === subnet.id),
        ...nats.filter((n) => rmeta(n).subnetId === subnet.id),
      ];
      const blockH = Math.max(ROW_H, leaves.length * ROW_H);
      nodes.push(mkNode(subnet, "subnet", COL_SUBNET, y + (blockH - ROW_H) / 2, String(rmeta(subnet).cidr ?? rmeta(subnet).az ?? "")));
      seen.add(subnet.id);
      let leafY = y;
      for (const leaf of leaves) {
        const rt = svcOf(leaf) === "nat_gateway" ? "nat_gateway" : "ec2";
        const sub = rt === "ec2" ? String(rmeta(leaf).instanceType ?? "") : "NAT";
        nodes.push(mkNode(leaf, rt, COL_LEAF, leafY, sub));
        seen.add(leaf.id);
        addEdge(subnet.id, leaf.id);
        leafY += ROW_H;
      }
      y += blockH + GROUP_GAP;
    }
  }

  const orphans = [...instances, ...nats].filter((r) => !seen.has(r.id));
  let oy = y;
  for (const r of orphans) {
    const rt = svcOf(r) === "nat_gateway" ? "nat_gateway" : "ec2";
    nodes.push(mkNode(r, rt, COL_LEAF, oy, "unassigned"));
    oy += ROW_H;
  }

  for (const lb of lbs.filter((r) => !seen.has(r.id))) {
    oy += addLoadBalancerTree(lb, oy) + GROUP_GAP;
  }

  return { nodes, edges };
}

/**
 * DigitalOcean network graph: VPC → droplets / databases / load balancers /
 * k8s clusters (each carries `metadata.vpcId`). Load balancers additionally
 * edge to the droplets they front via `metadata.dropletIds`. Same `show`
 * filter contract as the AWS builder, with DO's own type names.
 */
const DO_LEAF_TYPES = ["droplet", "database", "load_balancer", "kubernetes"];

function buildDoGraph(resources: CloudResource[], show: ShowFn = () => true): { nodes: Node[]; edges: Edge[] } {
  const vpcs = show("vpc") ? resources.filter((r) => svcOf(r) === "vpc") : [];
  const leaves = resources.filter((r) => DO_LEAF_TYPES.includes(svcOf(r)) && show(svcOf(r)));

  const nodes: Node[] = [];
  const edges: Edge[] = [];
  const edgeStyle = { stroke: "hsl(220 10% 40%)", strokeWidth: 1.5 };
  let eid = 0;
  const addEdge = (source: string, target: string) => { edges.push({ id: `de-${eid++}`, source, target, style: edgeStyle }); };

  const mkNode = (r: CloudResource, resType: string, x: number, yy: number, subtitle?: string): Node => ({
    id: r.id,
    type: "cloud",
    position: { x, y: yy },
    data: { label: r.name || r.id, resType, status: r.status, subtitle, resource: r } satisfies CloudNodeData,
  });

  const subtitleOf = (r: CloudResource): string => {
    const md = rmeta(r);
    switch (svcOf(r)) {
      case "droplet": return String(md.size ?? "");
      case "database": return [md.engine, md.version].filter(Boolean).join(" ");
      case "load_balancer": return String(md.lbType ?? "lb");
      case "kubernetes": return md.version ? `k8s ${String(md.version)}` : "k8s";
      default: return "";
    }
  };

  const COL_VPC = 40, COL_LEAF = 360;
  const ROW_H = 96, BAND_GAP = 60;
  let y = 20;
  const seen = new Set<string>();

  for (const vpc of vpcs) {
    const bandTop = y;
    const members = leaves.filter((r) => rmeta(r).vpcId === vpc.id);
    const bandH = Math.max(ROW_H, members.length * ROW_H);
    let leafY = y;
    for (const leaf of members) {
      nodes.push(mkNode(leaf, svcOf(leaf), COL_LEAF, leafY, subtitleOf(leaf)));
      seen.add(leaf.id);
      addEdge(vpc.id, leaf.id);
      leafY += ROW_H;
    }
    nodes.push(mkNode(vpc, "vpc", COL_VPC, bandTop + (bandH - ROW_H) / 2, String(rmeta(vpc).cidr ?? "")));
    y = bandTop + bandH + BAND_GAP;
  }

  // Leaves with no (visible) VPC parent land in an unassigned column.
  let oy = y;
  for (const r of leaves.filter((l) => !seen.has(l.id))) {
    nodes.push(mkNode(r, svcOf(r), COL_LEAF, oy, subtitleOf(r) || "unassigned"));
    oy += ROW_H;
  }

  // LB → droplet membership edges, only when both endpoints are drawn.
  const drawn = new Set(nodes.map((n) => n.id));
  for (const lb of leaves.filter((r) => svcOf(r) === "load_balancer")) {
    for (const did of stringArray(rmeta(lb).dropletIds)) {
      if (drawn.has(did)) addEdge(lb.id, did);
    }
  }

  return { nodes, edges };
}

// ─── Graph orientation ────────────────────────────────────────────────────────
// All builders lay out left-to-right (depth on x, siblings on y). Vertical mode
// transposes positions (depth on y) and flags each node so its handles flip to
// Top/Bottom. Sibling rows are only ROW_H apart — tighter than node width — so
// the cross axis is spread out to keep transposed nodes from overlapping.

type GraphOrientation = "horizontal" | "vertical";

const VERTICAL_SPREAD = 1.8;

function orientGraph(
  graph: { nodes: Node[]; edges: Edge[] },
  orientation: GraphOrientation,
): { nodes: Node[]; edges: Edge[] } {
  if (orientation === "horizontal") return graph;
  return {
    nodes: graph.nodes.map((n) => ({
      ...n,
      position: { x: n.position.y * VERTICAL_SPREAD, y: n.position.x },
      data: { ...n.data, vertical: true },
    })),
    edges: graph.edges,
  };
}

/**
 * ALB routing, rendered in the right panel (never as canvas nodes). Two views:
 * a listener list, and — on selecting one — that listener's rules plus the
 * target groups its actions forward to (with live target health). Reads
 * everything from the ALB resource's nested `metadata.listeners` / `targetGroups`.
 */
/** Per-target-group health rows — shared by the ALB, listener and rule panels. */
function TargetGroupHealthList({ tgs }: { tgs: CloudResource[] }) {
  if (tgs.length === 0) {
    return (
      <div className="rounded-md border border-border/60 bg-muted/20 px-2 py-1 text-[11px] text-muted-foreground">
        No target groups.
      </div>
    );
  }
  return (
    <>
      {tgs.map((tg) => {
        const health = (rmeta(tg).health as TgTarget[] | undefined) ?? [];
        const healthy = health.filter((h) => h.state === "healthy").length;
        const tgProto = [stringValue(rmeta(tg).protocol), stringValue(rmeta(tg).port)].filter(Boolean).join(":");
        return (
          <div key={tg.id} className="rounded-md border border-border/60 bg-muted/20 px-2 py-1.5 text-[11px] space-y-1">
            <div className="flex items-center justify-between gap-2">
              <span className="font-medium truncate" title={tg.name}>{tg.name}</span>
              <Badge variant="outline" className={cn("text-[9px] shrink-0", TG_STATE_BADGE[tgStatus(health)] ?? "border-border text-muted-foreground")}>
                {health.length ? `${healthy}/${health.length} healthy` : "no targets"}
              </Badge>
            </div>
            {tgProto && <div className="text-muted-foreground font-mono text-[10px]">{tgProto}</div>}
            {health.map((h, hi) => (
              <div key={`${h.target}-${hi}`} className="flex items-center justify-between gap-2">
                <span className="font-mono truncate" title={h.target}>{h.target || "—"}</span>
                <Badge variant="outline" className={cn("text-[9px] shrink-0", TG_STATE_BADGE[h.state] ?? "border-border text-muted-foreground")}>{h.state || "unknown"}</Badge>
              </div>
            ))}
          </div>
        );
      })}
    </>
  );
}

function AlbRoutingPanel({ resource }: { resource: CloudResource }) {
  const md = rmeta(resource);
  const listeners = recordArray(md.listeners);
  const tgDefs = recordArray(md.targetGroups);
  const [openArn, setOpenArn] = useState<string | null>(null);

  const listenerKey = (l: Record<string, unknown>, i: number) =>
    stringValue(l.listenerArn, l.arn, l.id) || `idx:${i}`;

  if (listeners.length === 0) {
    return (
      <div className="space-y-1">
        <div className="text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">Listeners</div>
        <div className="rounded-md border border-border/60 bg-muted/20 px-2 py-1 text-[11px] text-muted-foreground">
          No listeners — none configured, or the token lacks DescribeListeners.
        </div>
      </div>
    );
  }

  const selectedIndex = listeners.findIndex((l, i) => listenerKey(l, i) === openArn);
  const selected = selectedIndex >= 0 ? listeners[selectedIndex] : undefined;

  if (!selected) {
    return (
      <div className="space-y-1">
        <div className="text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">Listeners · {listeners.length}</div>
        {listeners.map((l, i) => {
          const proto = stringValue(l.protocol).toUpperCase();
          const port = stringValue(l.port);
          const rules = recordArray(l.rules);
          return (
            <button
              key={listenerKey(l, i)}
              onClick={() => setOpenArn(listenerKey(l, i))}
              className="w-full flex items-center justify-between rounded-md border border-border/60 bg-muted/20 px-2 py-1.5 text-[11px] hover:border-primary/50"
            >
              <span className="font-mono font-medium">{[proto, port].filter(Boolean).join(":") || "Listener"}</span>
              <span className="flex items-center gap-1.5 text-muted-foreground">
                {l.sslPolicy ? <Badge variant="outline" className="text-[9px]">TLS</Badge> : null}
                <span>{rules.length} rule{rules.length === 1 ? "" : "s"}</span>
                <ChevronRight className="h-3 w-3" />
              </span>
            </button>
          );
        })}
      </div>
    );
  }

  const proto = stringValue(selected.protocol).toUpperCase();
  const port = stringValue(selected.port);
  const certificates = stringArray(selected.certificateArns ?? selected.certificates);
  const defaultActions = recordArray(selected.defaultActions);
  const rules = recordArray(selected.rules);

  // Target groups this listener forwards to (default actions + every rule action).
  const tgNames = new Set<string>();
  for (const a of defaultActions) for (const n of actionTargetGroupNames(a)) tgNames.add(n);
  for (const r of rules) for (const a of recordArray(r.actions)) for (const n of actionTargetGroupNames(a)) tgNames.add(n);
  const allTgs = tgDefs.map((tg, i) => targetGroupResource(resource, tg, i));
  // When action target-group names are derivable, show only the attached ones;
  // otherwise fall back to all of the ALB's groups so nothing is hidden.
  const attachedTgs = tgNames.size > 0 ? allTgs.filter((tg) => tgNames.has(tg.name)) : allTgs;

  return (
    <div className="space-y-3">
      <button onClick={() => setOpenArn(null)} className="flex items-center gap-1 text-[11px] text-muted-foreground hover:text-foreground">
        <ChevronLeft className="h-3 w-3" /> All listeners
      </button>

      <div className="grid grid-cols-2 gap-2">
        <div className="bg-muted/50 rounded p-2 min-w-0">
          <div className="text-[10px] text-muted-foreground">Protocol</div>
          <div className="text-[11px] font-mono font-semibold">{proto || "—"}</div>
        </div>
        <div className="bg-muted/50 rounded p-2 min-w-0">
          <div className="text-[10px] text-muted-foreground">Port</div>
          <div className="text-[11px] font-mono font-semibold">{port || "—"}</div>
        </div>
        {selected.sslPolicy ? (
          <div className="bg-muted/50 rounded p-2 min-w-0 col-span-2">
            <div className="text-[10px] text-muted-foreground">SSL Policy</div>
            <div className="text-[11px] font-mono font-semibold truncate" title={String(selected.sslPolicy)}>{String(selected.sslPolicy)}</div>
          </div>
        ) : null}
      </div>

      {certificates.length > 0 && (
        <div className="space-y-1">
          <div className="text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">TLS Certificates</div>
          {certificates.map((c) => (
            <div key={c} className="rounded-md border border-border/60 bg-muted/20 px-2 py-1 text-[11px] font-mono truncate" title={c}>{arnLabel(c)}</div>
          ))}
        </div>
      )}

      {defaultActions.length > 0 && (
        <div className="space-y-1">
          <div className="text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">Default Actions</div>
          {defaultActions.map((a, i) => (
            <div key={i} className="rounded-md border border-border/60 bg-muted/20 px-2 py-1 text-[11px]">{actionSummary(a)}</div>
          ))}
        </div>
      )}

      {rules.length > 0 && (
        <div className="space-y-1">
          <div className="text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">Rules · {rules.length}</div>
          {rules.map((r, i) => {
            const conds = recordArray(r.conditions);
            const acts = recordArray(r.actions);
            const isDefault = r.isDefault === true;
            return (
              <div key={i} className="rounded-md border border-border/60 bg-muted/20 px-2 py-1.5 text-[11px] space-y-1">
                <div className="font-medium">{isDefault ? "Default rule" : `Priority ${stringValue(r.priority) || i + 1}`}</div>
                {conds.length > 0 && <div className="text-muted-foreground">{conds.map(conditionSummary).join(" · ")}</div>}
                {acts.map((a, ai) => <div key={ai} className="font-mono text-[10px]">{actionSummary(a)}</div>)}
              </div>
            );
          })}
        </div>
      )}

      <div className="space-y-1">
        <div className="text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">
          Target Groups{tgNames.size > 0 ? " · attached" : ""}
        </div>
        <TargetGroupHealthList tgs={attachedTgs} />
      </div>
    </div>
  );
}

/** Right-panel detail for a live VPC node — curated metadata + CloudWatch sparks. */
function CloudNodeDetail({ accountId, provider, resource }: { accountId: string; provider: string; resource: CloudResource }) {
  const meta = pickMeta(resource);
  const metrics = provider === "aws" ? resourceMetrics(resource) : [];
  const md = rmeta(resource);
  const tunnels = Array.isArray(md.tunnels) ? (md.tunnels as Array<Record<string, unknown>>) : [];
  const routingConditions = recordArray(md.conditions);
  const routingActions = recordArray(md.actions ?? md.defaultActions);
  const certificates = stringArray(md.certificateArns);
  // Rules (and default-only listeners) carry the resolved target groups + health.
  const forwardedTgs = (md.targetGroups as CloudResource[] | undefined) ?? [];
  const nm = CLOUD_NODE_META[svcOf(resource)] ?? { icon: Server, color: "text-primary", bg: "bg-primary/10" };
  const Icon = nm.icon;
  return (
    <div className="p-4 space-y-4">
      <div className="flex items-center gap-3">
        <div className={cn("h-10 w-10 rounded-lg flex items-center justify-center", nm.bg)}>
          <Icon className={cn("h-5 w-5", nm.color)} />
        </div>
        <div className="min-w-0">
          <div className="text-sm font-semibold truncate">{resource.name || resource.id}</div>
          <div className="text-xs text-muted-foreground">{svcOf(resource) || resource.type} · {resource.region ?? "—"}</div>
        </div>
      </div>

      {meta.length > 0 && (
        <div className="grid grid-cols-2 gap-2">
          {meta.map((m) => (
            <div key={m.label} className="bg-muted/50 rounded p-2 min-w-0">
              <div className="text-[10px] text-muted-foreground">{m.label}</div>
              <div className="text-[11px] font-mono font-semibold truncate" title={m.value}>{m.value}</div>
            </div>
          ))}
        </div>
      )}

      {svcOf(resource) === "elbv2" && <AlbRoutingPanel resource={resource} />}

      {tunnels.length > 0 && (
        <div className="space-y-1">
          <div className="text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">VPN Tunnels</div>
          {tunnels.map((t, i) => (
            <div key={i} className="flex items-center justify-between rounded-md border border-border/60 bg-muted/20 px-2 py-1 text-[11px]">
              <span className="font-mono">{String(t.outsideIp ?? "—")}</span>
              <Badge variant="outline" className={cn("text-[9px]", t.status === "UP" ? "border-emerald-500/50 text-emerald-400" : "border-destructive/50 text-destructive")}>
                {String(t.status ?? "?")}
              </Badge>
            </div>
          ))}
        </div>
      )}

      {(svcOf(resource) === "elbv2_rule" || svcOf(resource) === "elbv2_listener") && forwardedTgs.length > 0 && (
        <div className="space-y-1">
          <div className="text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">
            Target Group Health
          </div>
          <TargetGroupHealthList tgs={forwardedTgs} />
        </div>
      )}

      {certificates.length > 0 && (
        <div className="space-y-1">
          <div className="text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">TLS Certificates</div>
          {certificates.map((certificate) => (
            <div key={certificate} className="rounded-md border border-border/60 bg-muted/20 px-2 py-1 text-[11px] font-mono truncate" title={certificate}>
              {arnLabel(certificate)}
            </div>
          ))}
        </div>
      )}

      {routingConditions.length > 0 && (
        <div className="space-y-1">
          <div className="text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">Match Conditions</div>
          {routingConditions.map((condition, index) => (
            <div key={index} className="rounded-md border border-border/60 bg-muted/20 px-2 py-1 text-[11px]">
              {conditionSummary(condition)}
            </div>
          ))}
        </div>
      )}

      {routingActions.length > 0 && (
        <div className="space-y-1">
          <div className="text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">Actions</div>
          {routingActions.map((action, index) => (
            <div key={index} className="flex items-center justify-between gap-2 rounded-md border border-border/60 bg-muted/20 px-2 py-1 text-[11px]">
              <span className="min-w-0 truncate" title={actionSummary(action)}>{actionSummary(action)}</span>
              {action.order !== undefined && <Badge variant="outline" className="text-[9px] shrink-0">#{String(action.order)}</Badge>}
            </div>
          ))}
        </div>
      )}

      {metrics.length > 0 ? (
        <div className="grid grid-cols-2 gap-1.5">
          {metrics.map((spec) => (
            <ResourceMetricSpark key={spec.metric} accountId={accountId} resourceId={resource.id} spec={spec} />
          ))}
        </div>
      ) : (
        <div className="text-[10px] text-muted-foreground">No CloudWatch metrics for this resource type.</div>
      )}
    </div>
  );
}

// ─── Service map (PLAN_7 T3) ─────────────────────────────────────────────────
//
// A third SOURCE for this canvas, not a third renderer: `/telemetry/traces/
// service-edges` is turned into the same ReactFlow node/edge shape the Designer
// and Live VPC modes already produce, so pan, zoom, orientation and selection all
// come for free.

type ServiceNodeData = {
  label: string;
  spanCount: number;
  errorCount: number;
  p95DurationMs: number;
  vertical?: boolean;
};

function ServiceMapNodeComponent({ data, selected }: NodeProps<ServiceNodeData>) {
  const errorRate = data.spanCount ? data.errorCount / data.spanCount : 0;
  return (
    <div
      className={cn(
        "relative flex flex-col items-center gap-1.5 rounded-xl border bg-card px-3 py-2.5 shadow-lg transition-all select-none cursor-pointer",
        selected ? "border-primary ring-2 ring-primary/30" : "border-border/80 hover:border-primary/50",
      )}
      style={{ minWidth: 140 }}
    >
      <Handle type="target" position={data.vertical ? Position.Top : Position.Left} style={{ background: "#3f3f46", width: 8, height: 8 }} />
      <div
        className={cn(
          "absolute -top-1.5 -right-1.5 h-3 w-3 rounded-full border-2 border-card",
          errorRate > 0.05 ? "bg-destructive" : errorRate > 0 ? "bg-amber-500" : "bg-emerald-500",
        )}
      />
      <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-primary/10">
        <Waypoints className="h-5 w-5 text-primary" />
      </div>
      <div className="text-center">
        <div className="max-w-[160px] truncate text-xs font-semibold leading-tight text-foreground">{data.label}</div>
        <div className="mt-0.5 text-[10px] text-muted-foreground">
          p95 {Math.round(data.p95DurationMs)}ms · {data.spanCount} spans
        </div>
      </div>
      <Handle type="source" position={data.vertical ? Position.Bottom : Position.Right} style={{ background: "#3f3f46", width: 8, height: 8 }} />
    </div>
  );
}

/**
 * Lay services out in dependency layers: a service nothing calls is a root and
 * sits leftmost, everything else one column right of its deepest caller. Cycles
 * (A calls B calls A — normal in a retry path) are broken by the visit guard
 * rather than looping forever.
 */
function buildServiceGraph(graph: ServiceEdgeGraph): { nodes: Node[]; edges: Edge[] } {
  const names = new Set<string>(graph.nodes.map((n) => n.name));
  for (const e of graph.edges) {
    names.add(e.source);
    names.add(e.target);
  }
  const callers = new Map<string, string[]>();
  for (const e of graph.edges) callers.set(e.target, [...(callers.get(e.target) ?? []), e.source]);

  const depth = new Map<string, number>();
  const resolve = (name: string, seen: Set<string>): number => {
    if (depth.has(name)) return depth.get(name)!;
    if (seen.has(name)) return 0; // cycle — treat this hop as a root
    seen.add(name);
    const parents = callers.get(name) ?? [];
    const value = parents.length === 0 ? 0 : Math.max(...parents.map((p) => resolve(p, seen))) + 1;
    depth.set(name, value);
    return value;
  };
  for (const name of names) resolve(name, new Set());

  const perColumn = new Map<number, number>();
  const stats = new Map(graph.nodes.map((n) => [n.name, n]));
  const nodes: Node[] = [...names].map((name) => {
    const col = depth.get(name) ?? 0;
    const row = perColumn.get(col) ?? 0;
    perColumn.set(col, row + 1);
    const stat = stats.get(name);
    return {
      id: name,
      type: "service",
      position: { x: col * 260, y: 120 + row * 150 },
      data: {
        label: name,
        spanCount: stat?.spanCount ?? 0,
        errorCount: stat?.errorCount ?? 0,
        p95DurationMs: stat?.p95DurationMs ?? 0,
      } satisfies ServiceNodeData,
    };
  });

  const edges: Edge[] = graph.edges.map((e, i) => ({
    id: `svc-${i}`,
    source: e.source,
    target: e.target,
    label: `${e.count} · p95 ${Math.round(e.p95DurationMs)}ms${e.errorRate > 0 ? ` · ${(e.errorRate * 100).toFixed(1)}% err` : ""}`,
    labelStyle: { fontSize: 10, fill: "hsl(var(--muted-foreground))" },
    style: {
      // a failing dependency should be visible without reading the label
      stroke: e.errorRate > 0.05 ? "var(--destructive)" : "hsl(220 10% 40%)",
      strokeWidth: e.errorRate > 0.05 ? 2 : 1.5,
    },
  }));

  return { nodes, edges };
}

const nodeTypes: NodeTypes = {
  infra: InfraNodeComponent,
  cloud: CloudInfraNodeComponent,
  service: ServiceMapNodeComponent,
};

// ─── Graph Builder ────────────────────────────────────────────────────────────

const X_STEP = 220;
const Y_CENTER = 250;
const SERVER_SPACING = 160;
const EXTRA_ROW_Y = 520;

function buildGraph(ws: WorkspaceConfig): { nodes: Node[]; edges: Edge[] } {
  const { provider, showReverseProxy, showApiGateway, showLoadBalancer, lbType, serverCount, extraServices } = ws;

  const stages: string[] = ["client", "cdn"];
  if (showReverseProxy) stages.push("reverseProxy");
  if (showApiGateway) stages.push("apiGateway");
  if (showLoadBalancer) stages.push("loadBalancer");
  stages.push("servers");

  const stageX: Record<string, number> = {};
  stages.forEach((s, i) => { stageX[s] = i * X_STEP + 60; });

  const serverX = stageX["servers"];
  const dbX = serverX + X_STEP;
  const serverCpus = [55, 71, 42, 63];
  const serverMems = [65, 78, 58, 70];

  const lbSubtitle =
    lbType === "application"
      ? provider === "aws" ? "ALB" : provider === "gcp" ? "HTTP(S) LB" : "Application GW"
      : provider === "aws" ? "NLB" : provider === "gcp" ? "TCP/UDP LB" : "Standard LB (L4)";

  const nodes: Node[] = [
    {
      id: "client",
      type: "infra",
      position: { x: stageX["client"], y: Y_CENTER },
      data: { label: "Internet", nodeType: "client", status: "healthy", subtitle: "Users / Browser" } satisfies InfraNodeData,
    },
    {
      id: "cdn",
      type: "infra",
      position: { x: stageX["cdn"], y: Y_CENTER },
      data: { label: "CDN", nodeType: "cdn", status: "healthy", subtitle: provider === "aws" ? "CloudFront" : provider === "gcp" ? "Cloud CDN" : "Azure CDN" } satisfies InfraNodeData,
    },
    ...(showReverseProxy ? [{
      id: "reverseProxy",
      type: "infra",
      position: { x: stageX["reverseProxy"], y: Y_CENTER },
      data: { label: "Reverse Proxy", nodeType: "reverseProxy", status: "healthy", subtitle: "Nginx / Traefik" } satisfies InfraNodeData,
    }] : []),
    ...(showApiGateway ? [{
      id: "apiGateway",
      type: "infra",
      position: { x: stageX["apiGateway"], y: Y_CENTER },
      data: { label: "API Gateway", nodeType: "apiGateway", status: "healthy", subtitle: provider === "aws" ? "AWS API GW" : provider === "gcp" ? "Cloud Endpoints" : "API Management" } satisfies InfraNodeData,
    }] : []),
    ...(showLoadBalancer ? [{
      id: "loadBalancer",
      type: "infra",
      position: { x: stageX["loadBalancer"], y: Y_CENTER },
      data: { label: lbType === "application" ? "App Load Balancer" : "Network Load Balancer", nodeType: "loadBalancer", status: "healthy", subtitle: lbSubtitle } satisfies InfraNodeData,
    }] : []),
    ...Array.from({ length: serverCount }, (_, i) => {
      const yOffset = (i - (serverCount - 1) / 2) * SERVER_SPACING;
      return {
        id: `server-${i}`,
        type: "infra",
        position: { x: serverX, y: Y_CENTER + yOffset },
        data: {
          label: `App Server ${i + 1}`,
          nodeType: "server",
          status: (serverCpus[i] > 70 ? "degraded" : "healthy") as NodeStatus,
          subtitle: provider === "aws" ? "EC2 t3.medium" : provider === "gcp" ? "e2-medium" : "VM B2s",
          cpu: serverCpus[i % 4],
          mem: serverMems[i % 4],
          index: i,
        } satisfies InfraNodeData,
      };
    }),
    {
      id: "database",
      type: "infra",
      position: { x: dbX, y: Y_CENTER - SERVER_SPACING * 0.4 },
      data: { label: "Database", nodeType: "database", status: "healthy", subtitle: provider === "aws" ? "RDS PostgreSQL" : provider === "gcp" ? "Cloud SQL" : "Azure DB" } satisfies InfraNodeData,
    },
    {
      id: "cache",
      type: "infra",
      position: { x: dbX, y: Y_CENTER + SERVER_SPACING * 0.6 },
      data: { label: "Cache", nodeType: "cache", status: "healthy", subtitle: provider === "aws" ? "ElastiCache" : provider === "gcp" ? "Memorystore" : "Azure Cache" } satisfies InfraNodeData,
    },
    // Extra service nodes
    ...extraServices.map((es, i) => ({
      id: `extra-${es.id}`,
      type: "infra",
      position: { x: 60 + i * (X_STEP * 0.95), y: EXTRA_ROW_Y },
      data: {
        label: es.label,
        nodeType: "service",
        status: "healthy" as NodeStatus,
        subtitle: es.serviceProvider === "third_party" ? "3rd Party" : es.serviceProvider.toUpperCase(),
        category: es.category,
        serviceProvider: es.serviceProvider,
      } satisfies InfraNodeData,
    })),
  ];

  const edgeStyle = { stroke: "hsl(220 10% 40%)", strokeWidth: 1.5 };
  const dashedStyle = { stroke: "hsl(220 10% 38%)", strokeWidth: 1.2, strokeDasharray: "5 4" };
  const edges: Edge[] = [];
  let idx = 0;

  // Chain: client → cdn → [rproxy] → [apigw] → [lb] → servers
  for (let i = 0; i < stages.length - 1; i++) {
    const source = stages[i];
    const target = stages[i + 1];
    if (target === "servers") {
      for (let s = 0; s < serverCount; s++) {
        edges.push({ id: `e-${idx++}`, source, target: `server-${s}`, animated: true, style: edgeStyle });
      }
    } else {
      edges.push({ id: `e-${idx++}`, source, target, animated: true, style: edgeStyle });
    }
  }

  // Servers → db / cache
  for (let s = 0; s < serverCount; s++) {
    edges.push({ id: `e-${idx++}`, source: `server-${s}`, target: "database", style: edgeStyle });
    edges.push({ id: `e-${idx++}`, source: `server-${s}`, target: "cache", style: edgeStyle });
  }

  // Servers → extra services (dashed)
  for (let s = 0; s < serverCount; s++) {
    for (const es of extraServices) {
      edges.push({ id: `e-extra-${es.id}-${s}`, source: `server-${s}`, target: `extra-${es.id}`, style: dashedStyle });
    }
  }

  return { nodes, edges };
}

// ─── Page ─────────────────────────────────────────────────────────────────────

export function TopologyCanvas() {
  const { setRightPanel } = useLayoutStore();

  // Backend topology graph (opaque payload) -> adapted into the service catalog
  // the UI consumes. See toServicesJson / extractTopologyNodes above.
  const topology = useTopologyGraph();
  const services = useMemo(() => toServicesJson(topology.data), [topology.data]);

  // Connected cloud accounts — drives toolbar status + panels.
  const cloudAccountsQuery = useCloudAccounts();
  const cloudAccounts = cloudAccountsQuery.data?.items ?? [];
  const connectedCount = cloudAccounts.filter((a) => a.status === "connected").length;
  const hasAccounts = cloudAccounts.length > 0;
  const adaptedNodes = useMemo(
    () => extractTopologyNodes(topology.data, services),
    [topology.data, services],
  );

  const [workspaces, setWorkspaces] = useState<WorkspaceConfig[]>(() => [makeWorkspace("Production")]);
  const [activeWsId, setActiveWsId] = useState<string>(() => "");
  const [renamingId, setRenamingId] = useState<string | null>(null);
  const [renameValue, setRenameValue] = useState("");
  const [showAddService, setShowAddService] = useState(false);
  const [showCloudAccounts, setShowCloudAccounts] = useState(false);
  const [selectedNodeId, setSelectedNodeId] = useState<string | null>(null);
  const [viewMode, setViewMode] = useState<"designer" | "vpc" | "services">("designer");
  const [orientation, setOrientation] = useState<GraphOrientation>("horizontal");
  const [vpcAccountId, setVpcAccountId] = useState<string>("");
  // Hidden resource types on the live graph, keyed by `metadata.service`.
  const [vpcHidden, setVpcHidden] = useState<Record<string, boolean>>({});

  // Live VPC topology — built from a connected account's real /resources
  // inventory. Any provider with a VPC_TYPE_FILTERS entry has a graph builder.
  const vpcCapableAccounts = cloudAccounts.filter((a) => VPC_TYPE_FILTERS[a.provider] !== undefined);
  const effectiveVpcAccountId = vpcAccountId || vpcCapableAccounts[0]?.id || "";
  const vpcAccount = cloudAccounts.find((a) => a.id === effectiveVpcAccountId);
  const vpcProvider = vpcAccount?.provider ?? "aws";
  const vpcTypeFilters = VPC_TYPE_FILTERS[vpcProvider] ?? VPC_TYPE_FILTERS.aws;
  const vpcResources = useCloudResources(effectiveVpcAccountId);
  const vpcGraph = useMemo(() => {
    const items = vpcResources.data?.items ?? [];
    const shown: ShowFn = (k) => !vpcHidden[k];
    const graph = vpcProvider === "digitalocean" ? buildDoGraph(items, shown) : buildVpcGraph(items, shown);
    return orientGraph(graph, orientation);
  }, [vpcResources.data, vpcProvider, vpcHidden, orientation]);
  const inVpc = viewMode === "vpc";
  // PLAN_7 T3: the service map, built from observed parent→child span edges
  const inServices = viewMode === "services";
  const serviceEdges = useServiceEdges(inServices ? { from: "now-1h" } : undefined);
  const serviceGraph = useMemo(
    () =>
      orientGraph(
        buildServiceGraph(serviceEdges.data ?? { nodes: [], edges: [], sampled: 0, truncated: false }),
        orientation,
      ),
    [serviceEdges.data, orientation],
  );

  // Keep activeWsId in sync with first workspace
  const effectiveActiveId = activeWsId || workspaces[0]?.id;
  const ws = workspaces.find((w) => w.id === effectiveActiveId) ?? workspaces[0];

  function updateWs(patch: Partial<WorkspaceConfig>) {
    setWorkspaces((prev) => prev.map((w) => (w.id === ws.id ? { ...w, ...patch } : w)));
  }

  function addWorkspace() {
    const idx = workspaces.length + 1;
    const newWs = makeWorkspace(`Workspace ${idx}`);
    setWorkspaces((prev) => [...prev, newWs]);
    setActiveWsId(newWs.id);
  }

  function removeWorkspace(id: string) {
    if (workspaces.length <= 1) return;
    const remaining = workspaces.filter((w) => w.id !== id);
    setWorkspaces(remaining);
    if (effectiveActiveId === id) setActiveWsId(remaining[0].id);
  }

  function commitRename() {
    if (renamingId && renameValue.trim()) {
      setWorkspaces((prev) => prev.map((w) => (w.id === renamingId ? { ...w, name: renameValue.trim() } : w)));
    }
    setRenamingId(null);
  }

  // Graph derived from workspace config
  const { nodes: rawNodes, edges: rawEdges } = useMemo(() => orientGraph(buildGraph(ws), orientation), [ws, orientation]);

  // Highlighting: dim unrelated nodes/edges when a node is selected
  const nodes = useMemo(() => {
    if (!selectedNodeId) return rawNodes;
    const connected = new Set<string>([selectedNodeId]);
    rawEdges.forEach((e) => {
      if (e.source === selectedNodeId) connected.add(e.target);
      if (e.target === selectedNodeId) connected.add(e.source);
    });
    return rawNodes.map((n) => ({
      ...n,
      style: connected.has(n.id) ? {} : { opacity: 0.2, filter: "grayscale(0.9)" },
    }));
  }, [rawNodes, rawEdges, selectedNodeId]);

  const edges = useMemo(() => {
    if (!selectedNodeId) return rawEdges;
    return rawEdges.map((e) => {
      const active = e.source === selectedNodeId || e.target === selectedNodeId;
      return {
        ...e,
        animated: active,
        style: active
          ? { stroke: "hsl(var(--primary))", strokeWidth: 2.5 }
          : { stroke: "hsl(220 10% 25%)", strokeWidth: 1, opacity: 0.15 },
      };
    });
  }, [rawEdges, selectedNodeId]);

  const existingServiceIds = useMemo(
    () => new Set(ws.extraServices.map((s) => s.id)),
    [ws.extraServices],
  );

  const onNodeClick = useCallback(
    (_: React.MouseEvent, node: Node) => {
      setSelectedNodeId((prev) => (prev === node.id ? null : node.id));

      if (inVpc) {
        const cd = node.data as CloudNodeData;
        setRightPanel(cd.label, <CloudNodeDetail accountId={effectiveVpcAccountId} provider={vpcAccount?.provider ?? "aws"} resource={cd.resource} />);
        return;
      }

      const d = node.data as InfraNodeData;

      if (d.nodeType === "service") {
        const svc = ws.extraServices.find((s) => `extra-${s.id}` === node.id);
        if (svc) setRightPanel(svc.label, <ServiceDetail service={svc} />);
        return;
      }

      switch (d.nodeType) {
        case "server":
          setRightPanel(`${d.label} — Details`, <ServerDetail index={d.index ?? 0} cpu={d.cpu ?? 55} mem={d.mem ?? 65} />);
          break;
        case "client":
          setRightPanel("Internet / Client", <GenericDetail title="Internet Traffic" subtitle="Inbound user requests globally" metrics={[{ label: "Req/s", value: "1,240" }, { label: "Unique IPs", value: "8,402" }, { label: "Avg Latency", value: "87ms" }, { label: "TLS Version", value: "TLS 1.3" }, { label: "Top Region", value: "US-EAST" }, { label: "Error Rate", value: "0.4%" }]} />);
          break;
        case "cdn":
          setRightPanel(d.subtitle ?? "CDN", <GenericDetail title={d.subtitle ?? "CDN"} subtitle="Content delivery network edge" metrics={[{ label: "Cache Hit Rate", value: "94.2%", color: "text-emerald-400" }, { label: "Bandwidth", value: "2.4 TB/mo" }, { label: "Edge Locations", value: "45" }, { label: "Req/s (peak)", value: "3,800" }, { label: "Avg TTL", value: "86400s" }, { label: "Origin Shield", value: "ON", color: "text-emerald-400" }]} />);
          break;
        case "reverseProxy":
          setRightPanel("Reverse Proxy", <GenericDetail title="Nginx / Traefik" subtitle="Terminates TLS, routes to upstream" metrics={[{ label: "Connections", value: "1,842" }, { label: "Req/s", value: "920" }, { label: "Worker CPU", value: "18%" }, { label: "TLS Off-load", value: "YES", color: "text-emerald-400" }, { label: "Rate Limit", value: "500 r/s" }, { label: "Upstream OK", value: "100%", color: "text-emerald-400" }]} />);
          break;
        case "apiGateway":
          setRightPanel("API Gateway", <GenericDetail title={d.subtitle ?? "API Gateway"} subtitle="Auth, routing, rate limiting" metrics={[{ label: "Routes", value: "48" }, { label: "Auth Methods", value: "JWT, API Key" }, { label: "Rate Limit", value: "1000/min" }, { label: "Req/s", value: "840" }, { label: "4xx Rate", value: "1.2%" }, { label: "5xx Rate", value: "0.1%", color: "text-emerald-400" }]} />);
          break;
        case "loadBalancer":
          setRightPanel(d.label, <GenericDetail title={d.subtitle ?? "Load Balancer"} subtitle={ws.lbType === "application" ? "HTTP/HTTPS routing, path-based rules" : "TCP/UDP layer-4, ultra-low latency"} metrics={[{ label: "Type", value: ws.lbType === "application" ? "Application (L7)" : "Network (L4)" }, { label: "Algorithm", value: ws.lbType === "application" ? "Round Robin" : "Flow Hash" }, { label: "Active Conns", value: "3,210" }, { label: "Healthy Upstreams", value: `${ws.serverCount}/${ws.serverCount}`, color: "text-emerald-400" }, { label: "Req/s", value: "880" }, { label: "Health Check", value: "PASS", color: "text-emerald-400" }]} />);
          break;
        case "database":
          setRightPanel(d.subtitle ?? "Database", <GenericDetail title={d.subtitle ?? "Database"} subtitle="Primary + replica PostgreSQL" metrics={[{ label: "Connections", value: "42 / 100" }, { label: "Queries/s", value: "284" }, { label: "Slow Queries", value: "3", color: "text-amber-400" }, { label: "Storage Used", value: "18.4 GB" }, { label: "Replication Lag", value: "12ms" }, { label: "Cache Hit %", value: "98.7%", color: "text-emerald-400" }]} />);
          break;
        case "cache":
          setRightPanel(d.subtitle ?? "Cache", <GenericDetail title={d.subtitle ?? "Cache / Redis"} subtitle="In-memory key-value store" metrics={[{ label: "Hit Rate", value: "97.3%", color: "text-emerald-400" }, { label: "Memory Used", value: "412 MB" }, { label: "Total Keys", value: "84,210" }, { label: "Evicted Keys", value: "0", color: "text-emerald-400" }, { label: "Cmds/s", value: "1,840" }, { label: "Connections", value: "18" }]} />);
          break;
      }
    },
    [setRightPanel, ws, inVpc, effectiveVpcAccountId, vpcAccount],
  );

  const handleConnect: OnConnect = useCallback(() => {}, []);

  const providerLabel: Record<CloudProvider, string> = { aws: "AWS", gcp: "Google Cloud", azure: "Azure" };

  return (
    <div className="flex flex-col flex-1 min-h-0 overflow-hidden">
      {/* ── Workspace tabs ── */}
      <div className="shrink-0 flex items-center gap-1 px-4 pt-2 border-b border-border bg-background overflow-x-auto">
        {workspaces.map((w) => (
          <div
            key={w.id}
            className={cn(
              "group flex items-center gap-1.5 px-3 py-1.5 rounded-t-lg border border-b-0 text-xs font-medium cursor-pointer shrink-0 transition-colors",
              effectiveActiveId === w.id
                ? "bg-card border-border text-foreground"
                : "bg-transparent border-transparent text-muted-foreground hover:text-foreground hover:bg-muted/40"
            )}
            onClick={() => { setActiveWsId(w.id); setSelectedNodeId(null); }}
          >
            {renamingId === w.id ? (
              <input
                autoFocus
                value={renameValue}
                onChange={(e) => setRenameValue(e.target.value)}
                onBlur={commitRename}
                onKeyDown={(e) => { if (e.key === "Enter") commitRename(); if (e.key === "Escape") setRenamingId(null); }}
                className="w-24 bg-transparent border-b border-primary text-xs outline-none"
                onClick={(e) => e.stopPropagation()}
              />
            ) : (
              <span
                onDoubleClick={(e) => { e.stopPropagation(); setRenamingId(w.id); setRenameValue(w.name); }}
                title="Double-click to rename"
              >
                {w.name}
              </span>
            )}
            {effectiveActiveId === w.id && renamingId !== w.id && (
              <button
                className="opacity-0 group-hover:opacity-60 hover:!opacity-100 transition-opacity"
                onClick={(e) => { e.stopPropagation(); setRenamingId(w.id); setRenameValue(w.name); }}
              >
                <Pencil className="h-2.5 w-2.5" />
              </button>
            )}
            {workspaces.length > 1 && (
              <button
                className="opacity-0 group-hover:opacity-50 hover:!opacity-100 transition-opacity ml-0.5"
                onClick={(e) => { e.stopPropagation(); removeWorkspace(w.id); }}
              >
                <X className="h-3 w-3" />
              </button>
            )}
          </div>
        ))}
        <button
          onClick={addWorkspace}
          className="flex items-center gap-1 px-2 py-1.5 text-xs text-muted-foreground hover:text-foreground transition-colors shrink-0"
        >
          <Plus className="h-3.5 w-3.5" />
          New
        </button>
      </div>

      {/* ── Toolbar ── */}
      <div className="shrink-0 px-5 py-3 border-b border-border bg-card/60 backdrop-blur flex flex-wrap items-center gap-4">
        <div className="shrink-0">
          <div className="text-sm font-semibold leading-none">Topology</div>
          <div className="text-[11px] text-muted-foreground mt-0.5">
            {inServices
              ? `Service map from traces · ${serviceEdges.data?.sampled ?? 0} spans sampled${serviceEdges.data?.truncated ? " (recent window)" : ""}`
              : inVpc
                ? "Live VPC topology from connected account"
                : "Click any node to inspect · Click again to deselect"}
          </div>
        </div>

        {/* Designer is a drawing surface — its node figures are illustrative,
            not measurements. Live VPC is the mode backed by real inventory. */}
        {!inVpc && !inServices && (
          <Badge variant="outline" className="shrink-0 border-amber-500/50 text-amber-400 text-[10px] px-1.5">
            Reference design · figures illustrative
          </Badge>
        )}

        <div className="h-5 w-px bg-border shrink-0" />

        {/* View mode: mock designer vs live VPC topology */}
        <div className="flex items-center gap-1 shrink-0 rounded-md border border-border/60 p-0.5">
          {(["designer", "vpc", "services"] as const).map((m) => (
            <button
              key={m}
              onClick={() => { setViewMode(m); setSelectedNodeId(null); }}
              className={cn(
                "px-2.5 py-1 rounded text-[11px] font-medium transition-colors",
                viewMode === m ? "bg-primary/10 text-primary" : "text-muted-foreground hover:text-foreground",
              )}
            >
              {m === "designer" ? "Designer" : m === "vpc" ? "Live VPC" : "Services"}
            </button>
          ))}
        </div>

        {/* Orientation toggle — flips layout between left→right and top→down */}
        <Button
          variant="outline"
          size="sm"
          className="h-7 gap-1.5 text-xs shrink-0"
          title="Toggle graph orientation"
          onClick={() => setOrientation((o) => (o === "horizontal" ? "vertical" : "horizontal"))}
        >
          {orientation === "horizontal" ? <ArrowLeftRight className="h-3.5 w-3.5" /> : <ArrowUpDown className="h-3.5 w-3.5" />}
          {orientation === "horizontal" ? "Horizontal" : "Vertical"}
        </Button>

        {!inVpc && !inServices && (
        <>
        <div className="h-5 w-px bg-border shrink-0" />

        {/* Cloud provider */}
        <div className="flex items-center gap-1 shrink-0">
          <span className="text-xs text-muted-foreground mr-1">Provider:</span>
          {(["aws", "gcp", "azure"] as CloudProvider[]).map((p) => (
            <Button
              key={p}
              variant="ghost"
              size="sm"
              className={cn(
                "h-7 px-3 text-xs font-medium transition-colors",
                ws.provider === p ? "bg-primary/10 text-primary border border-primary/30" : "text-muted-foreground hover:text-foreground"
              )}
              onClick={() => updateWs({ provider: p })}
            >
              {providerLabel[p]}
            </Button>
          ))}
        </div>

        <div className="h-5 w-px bg-border shrink-0" />

        {/* Component toggles */}
        <div className="flex items-center gap-3 flex-wrap">
          {(["Reverse Proxy", "API Gateway", "Load Balancer"] as const).map((label) => {
            const key = label === "Reverse Proxy" ? "showReverseProxy" : label === "API Gateway" ? "showApiGateway" : "showLoadBalancer";
            const value = ws[key] as boolean;
            return (
              <label key={label} className="flex items-center gap-2 text-xs text-muted-foreground cursor-pointer hover:text-foreground transition-colors select-none">
                <div
                  className={cn("h-4 w-7 rounded-full transition-colors relative", value ? "bg-primary" : "bg-muted")}
                  onClick={() => updateWs({ [key]: !value })}
                >
                  <div className={cn("absolute top-0.5 h-3 w-3 rounded-full bg-white transition-transform shadow-sm", value ? "translate-x-3.5" : "translate-x-0.5")} />
                </div>
                {label}
              </label>
            );
          })}
        </div>

        {/* LB type — only shown when LB is on */}
        {ws.showLoadBalancer && (
          <>
            <div className="h-5 w-px bg-border shrink-0" />
            <div className="flex items-center gap-1.5 shrink-0">
              <span className="text-xs text-muted-foreground">LB Type:</span>
              {(["application", "network"] as LbType[]).map((t) => (
                <button
                  key={t}
                  onClick={() => updateWs({ lbType: t })}
                  className={cn(
                    "px-2.5 py-1 rounded text-[11px] font-medium transition-colors border",
                    ws.lbType === t
                      ? "bg-primary/10 text-primary border-primary/30"
                      : "border-border/60 text-muted-foreground hover:text-foreground hover:bg-muted/50"
                  )}
                >
                  {t === "application" ? "Application" : "Network"}
                </button>
              ))}
            </div>
          </>
        )}

        <div className="h-5 w-px bg-border shrink-0" />

        {/* Server count */}
        <div className="flex items-center gap-2 shrink-0">
          <span className="text-xs text-muted-foreground">Servers:</span>
          <div className="flex items-center gap-1">
            <Button variant="ghost" size="icon" className="h-6 w-6" disabled={ws.serverCount <= 1} onClick={() => updateWs({ serverCount: Math.max(1, ws.serverCount - 1) })}>
              <Minus className="h-3 w-3" />
            </Button>
            <span className="text-sm font-semibold w-4 text-center">{ws.serverCount}</span>
            <Button variant="ghost" size="icon" className="h-6 w-6" disabled={ws.serverCount >= 4} onClick={() => updateWs({ serverCount: Math.min(4, ws.serverCount + 1) })}>
              <Plus className="h-3 w-3" />
            </Button>
          </div>
          <Badge variant="outline" className="text-[10px] border-border px-1.5">
            {ws.serverCount === 1 ? "Single" : "Horizontal Scale"}
          </Badge>
        </div>
        </>
        )}

        {inVpc && (
          <div className="flex items-center gap-2 flex-wrap">
            {vpcCapableAccounts.length === 0 ? (
              <span className="text-[11px] text-amber-400 flex items-center gap-1">
                <AlertTriangle className="h-3 w-3" /> Connect an AWS or DigitalOcean account to view VPC topology
              </span>
            ) : (
              <>
                <span className="text-xs text-muted-foreground">Account:</span>
                <AccountPicker accounts={vpcCapableAccounts} selectedId={effectiveVpcAccountId} onSelect={setVpcAccountId} />
                <Button
                  variant="ghost"
                  size="sm"
                  className="h-7 px-2 text-xs gap-1"
                  disabled={vpcResources.isFetching}
                  onClick={() => vpcResources.refetch()}
                >
                  <RefreshCw className={cn("h-3.5 w-3.5", vpcResources.isFetching && "animate-spin")} />
                  Refresh
                </Button>
                <Badge variant="outline" className="text-[10px] border-border px-1.5">
                  {vpcGraph.nodes.length} nodes
                </Badge>

                <div className="h-5 w-px bg-border shrink-0" />

                {/* Resource-type filters — hide layers to declutter the graph */}
                <span className="text-xs text-muted-foreground">Show:</span>
                {vpcTypeFilters.map((f) => {
                  const on = !vpcHidden[f.key];
                  return (
                    <button
                      key={f.key}
                      onClick={() => setVpcHidden((prev) => ({ ...prev, [f.key]: !prev[f.key] }))}
                      className={cn(
                        "px-2 py-1 rounded text-[11px] font-medium border transition-colors",
                        on
                          ? "bg-primary/10 text-primary border-primary/30"
                          : "border-border/60 text-muted-foreground/70 hover:text-foreground hover:bg-muted/50",
                      )}
                    >
                      {f.label}
                    </button>
                  );
                })}
                {Object.values(vpcHidden).some(Boolean) && (
                  <button
                    onClick={() => setVpcHidden({})}
                    className="text-[10px] text-muted-foreground hover:text-foreground transition-colors"
                  >
                    Reset
                  </button>
                )}
              </>
            )}
          </div>
        )}

        <div className="ml-auto flex items-center gap-2">
          {/* Cloud Accounts + connection status */}
          <Button variant="outline" size="sm" className="h-7 gap-1.5 text-xs" onClick={() => setShowCloudAccounts(true)}>
            <span
              className={cn(
                "h-1.5 w-1.5 rounded-full shrink-0",
                cloudAccountsQuery.isLoading
                  ? "bg-muted-foreground animate-pulse"
                  : connectedCount > 0
                    ? "bg-emerald-500"
                    : hasAccounts
                      ? "bg-amber-500"
                      : "bg-muted-foreground/50",
              )}
            />
            <Cloud className="h-3.5 w-3.5" />
            {hasAccounts ? `Cloud Accounts · ${connectedCount}/${cloudAccounts.length}` : "Connect Cloud"}
          </Button>
          {/* Add Service */}
          <Button variant="outline" size="sm" className="h-7 gap-1.5 text-xs" onClick={() => setShowAddService(true)}>
            <Plus className="h-3.5 w-3.5" />
            Add Service
            {ws.extraServices.length > 0 && (
              <Badge variant="outline" className="ml-0.5 h-4 px-1 text-[10px] border-primary/40 text-primary">{ws.extraServices.length}</Badge>
            )}
          </Button>
        </div>
      </div>

      {/* Extra service quick-remove bar */}
      {!inVpc && !inServices && ws.extraServices.length > 0 && (
        <div className="shrink-0 flex items-center gap-1.5 px-5 py-1.5 border-b border-border bg-muted/20 overflow-x-auto">
          <span className="text-[10px] text-muted-foreground shrink-0">Services:</span>
          {ws.extraServices.map((es) => {
            const Icon = CATEGORY_ICONS[es.category] ?? Server;
            return (
              <div key={es.id} className="flex items-center gap-1 bg-card border border-border/60 rounded px-2 py-0.5 text-[11px] shrink-0">
                <Icon className={cn("h-3 w-3", CATEGORY_COLORS[es.category])} />
                <span className="text-foreground">{es.label}</span>
                <button
                  onClick={() => updateWs({ extraServices: ws.extraServices.filter((s) => s.id !== es.id) })}
                  className="text-muted-foreground hover:text-destructive transition-colors ml-0.5"
                >
                  <X className="h-2.5 w-2.5" />
                </button>
              </div>
            );
          })}
          <button
            onClick={() => updateWs({ extraServices: [] })}
            className="text-[10px] text-muted-foreground hover:text-destructive transition-colors shrink-0 ml-1"
          >
            Clear all
          </button>
        </div>
      )}

      {/* ── ReactFlow Canvas ── */}
      <div className="flex-1 min-h-0">
        <QueryState
          isLoading={inServices ? serviceEdges.isLoading : inVpc ? vpcResources.isLoading : topology.isLoading}
          isError={inServices ? serviceEdges.isError : inVpc ? vpcResources.isError : topology.isError}
          error={inServices ? serviceEdges.error : inVpc ? vpcResources.error : topology.error}
          isEmpty={
            inServices
              ? serviceGraph.nodes.length === 0
              : inVpc
                ? vpcGraph.nodes.length === 0
                : adaptedNodes.length === 0
          }
          emptyIcon={Network}
          emptyTitle={inServices ? "No service map" : inVpc ? "No VPC topology" : "No topology"}
          emptyText={
            inServices
              ? "No spans in the last hour. Point an OTLP exporter at this workspace and the map builds itself from observed calls."
              : inVpc
              ? vpcCapableAccounts.length === 0
                ? "Connect an AWS or DigitalOcean account to enumerate its networks, instances and load balancers."
                : Object.values(vpcHidden).some(Boolean)
                  ? "Every discovered resource is hidden by the type filters. Re-enable a type or hit Reset."
                  : "No network resources were discovered for this account and region."
              : "No architecture topology has been reported yet. Connect a data source or add services to populate the graph."
          }
          onRetry={() =>
            inServices ? serviceEdges.refetch() : inVpc ? vpcResources.refetch() : topology.refetch()
          }
          className="h-full"
        >
          <ReactFlow
            key={`${inServices ? "services" : inVpc ? `vpc-${effectiveVpcAccountId}` : effectiveActiveId}-${orientation}`}
            nodes={inServices ? serviceGraph.nodes : inVpc ? vpcGraph.nodes : nodes}
            edges={inServices ? serviceGraph.edges : inVpc ? vpcGraph.edges : edges}
            nodeTypes={nodeTypes}
            onNodeClick={onNodeClick}
            onConnect={handleConnect}
            onPaneClick={() => setSelectedNodeId(null)}
            fitView
            fitViewOptions={{ padding: 0.25 }}
            minZoom={0.2}
            maxZoom={2}
            proOptions={{ hideAttribution: true }}
            style={{ background: "hsl(var(--background))" }}
          >
            <Background variant={BackgroundVariant.Dots} gap={24} size={1} color="hsl(var(--border))" />
            <Controls style={{ background: "hsl(var(--card))", border: "1px solid hsl(var(--border))", borderRadius: 8 }} />
          </ReactFlow>
        </QueryState>
      </div>

      {/* ── Add Service Modal ── */}
      {showAddService && (
        <AddServiceModal
          services={services}
          existingIds={existingServiceIds}
          onAdd={(svc) => updateWs({ extraServices: [...ws.extraServices, svc] })}
          onClose={() => setShowAddService(false)}
        />
      )}

      {/* ── Cloud Accounts Modal ── */}
      {showCloudAccounts && <CloudAccountsModal onClose={() => setShowCloudAccounts(false)} />}
    </div>
  );
}

