"use client";

// Topology canvas — the Architecture tab of /cloud. Three modes:
//   Live infrastructure · a real graph built from a connected account's inventory (default)
//   Services            · the service map observed from traces
//   Architecture draft  · a hand-built drawing — NOT connected to live data, and
//                         labelled so nobody mistakes its figures for their cloud
// docs/CLOUD.md: live and illustrative must never sit ambiguously together.
// Expects a flex parent with a height.

import { useMemo, useState, useCallback, useRef } from "react";
import ReactFlow, {
  Background,
  Controls,
  MiniMap,
  type ReactFlowInstance,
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
import { Button } from "@/components/ui/button";
import { useLayoutStore } from "@/lib/store";
import {
  LayoutCache,
  blastRadius,
  buildRelationGraph,
  classifyEdges,
  clusterGroupFor,
  clusterResources,
  graphOutline,
  nearestNode,
  nodeAriaLabel,
  serviceOf,
  type ClusterInfo,
  type NavDirection,
  type OutlineItem,
} from "@/lib/cloud-graph";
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
  List,
} from "lucide-react";
import { useTopologyGraph } from "@/hooks/api/useObserve";
import { useCloudAccounts, useCloudResources } from "@/hooks/api/useCloudAccounts";
import type { CloudResource } from "@/lib/api/endpoints/cloud-accounts";
import { useServiceEdges } from "@/hooks/api/useTelemetry";
import type { ServiceEdgeGraph } from "@/lib/api/endpoints/telemetry";
import { QueryState } from "@/components/api/QueryState";
import { EmptyState, Pill, StatusDot, StatusPill, statusTone, type Status } from "@/components/ops";
import { FLOW_CONTROLS_CLASS } from "@/components/workflow/RunDag";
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

/** A category is not a state, so its icon stays neutral (STYLING.md §2.2). */
const CATEGORY_COLORS: Record<string, string> = Object.fromEntries(
  Object.keys(CATEGORY_ICONS).map((k) => [k, "text-muted-foreground"]),
);

const CATEGORY_BG: Record<string, string> = Object.fromEntries(
  Object.keys(CATEGORY_ICONS).map((k) => [k, "bg-elev-3"]),
);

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
    <div className="space-y-5 p-4">
      <div className="flex items-center justify-between">
        <div>
          <div className="text-sm font-semibold text-foreground">app-server-{index + 1}</div>
          <div className="text-[11px] text-fg-subtle">Ubuntu 22.04 LTS · t3.medium</div>
        </div>
        <StatusIcon className={cn("size-4", cpu > 70 ? "text-warn" : "text-ok")} />
      </div>
      <div className="space-y-3">
        <div>
          <div className="mb-1 flex justify-between tabular-nums text-xs">
            <span className="flex items-center gap-1 text-fg-subtle"><Cpu className="size-3" />CPU</span>
            <span className={cpu > 70 ? "text-warn" : "text-foreground"}>{cpu}%</span>
          </div>
          <div className="h-1.5 overflow-hidden rounded-full bg-elev-3">
            <div className={cn("h-full rounded-full", cpu > 70 ? "bg-warn" : "bg-primary")} style={{ width: `${cpu}%` }} />
          </div>
          <MiniChart data={CPU_HISTORY} color="var(--chart-1)" />
        </div>
        <div>
          <div className="mb-1 flex justify-between tabular-nums text-xs">
            <span className="flex items-center gap-1 text-fg-subtle"><MemoryStick className="size-3" />Memory</span>
            <span className="text-foreground">{mem}%</span>
          </div>
          <div className="h-1.5 overflow-hidden rounded-full bg-elev-3">
            <div className={cn("h-full rounded-full", mem > 70 ? "bg-warn" : "bg-primary")} style={{ width: `${mem}%` }} />
          </div>
          <MiniChart data={MEM_HISTORY} color="var(--chart-2)" />
        </div>
        <div>
          <div className="mb-1 flex justify-between tabular-nums text-xs">
            <span className="flex items-center gap-1 text-fg-subtle"><HardDrive className="size-3" />Disk</span>
            <span className="text-foreground">{disk}%</span>
          </div>
          <div className="h-1.5 overflow-hidden rounded-full bg-elev-3">
            <div className="h-full rounded-full bg-primary" style={{ width: `${disk}%` }} />
          </div>
        </div>
        <div>
          <div className="mb-1 flex justify-between tabular-nums text-xs">
            <span className="flex items-center gap-1 text-fg-subtle"><Network className="size-3" />Network</span>
            <span className="text-foreground">160 MB/s</span>
          </div>
          <MiniChart data={NET_HISTORY} color="var(--chart-3)" />
        </div>
      </div>
      <div>
        <div className="mb-2 text-xs font-medium text-foreground">Running services</div>
        <div className="space-y-1">
          {RUNNING_SERVICES.map((svc) => (
            <div key={svc.name} className="flex h-8 items-center justify-between border-b border-border text-xs last:border-0">
              <div className="flex items-center gap-2">
                <StatusDot status={statusTone(svc.status)} />
                <span className="text-foreground">{svc.name}</span>
              </div>
              <div className="tabular-nums text-[11px] text-fg-subtle">{svc.port ? `:${svc.port}` : `PID ${svc.pid}`}</div>
            </div>
          ))}
        </div>
      </div>
      <div>
        <div className="mb-2 flex items-center gap-1.5 text-xs font-medium text-foreground">
          <Package className="size-3.5 text-fg-subtle" /> Installed
        </div>
        <div className="flex flex-wrap gap-1">
          {INSTALLED_PACKAGES.map((pkg) => (
            <Pill key={pkg} className="px-2 py-0 text-[11px]">{pkg}</Pill>
          ))}
        </div>
      </div>
      <div>
        <div className="mb-2 flex items-center gap-1.5 text-xs font-medium text-foreground">
          <BarChart3 className="size-3.5 text-fg-subtle" /> Request analytics
        </div>
        <div className="grid grid-cols-2 gap-2">
          {[
            { label: "Req/s", value: "284" },
            { label: "P99 Latency", value: "42ms" },
            { label: "Error Rate", value: "0.3%" },
            { label: "Uptime", value: "99.98%" },
          ].map((m) => (
            <div key={m.label} className="rounded-md border border-border bg-elev-2 p-2.5">
              <div className="text-[11px] text-fg-subtle">{m.label}</div>
              <div className="mt-0.5 text-sm font-semibold tabular-nums text-foreground">{m.value}</div>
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
    <div className="space-y-4 p-4">
      <div>
        <div className="text-sm font-semibold text-foreground">{title}</div>
        <div className="text-[11px] text-fg-subtle">{subtitle}</div>
      </div>
      <div className="grid grid-cols-2 gap-2">
        {metrics.map((m) => (
          <div key={m.label} className="rounded-md border border-border bg-elev-2 p-2.5">
            <div className="text-[11px] text-fg-subtle">{m.label}</div>
            <div className={cn("mt-0.5 text-sm font-semibold tabular-nums", m.color ?? "text-foreground")}>{m.value}</div>
          </div>
        ))}
      </div>
    </div>
  );
}

function ServiceDetail({ service }: { service: ExtraService }) {
  const Icon = CATEGORY_ICONS[service.category] ?? Server;
  const iconColor = CATEGORY_COLORS[service.category] ?? "text-muted-foreground";
  const providerLabel = service.serviceProvider === "third_party" ? "Third Party" : service.serviceProvider.toUpperCase();
  return (
    <div className="space-y-4 p-4">
      <div className="flex items-center gap-3">
        <div className={cn("flex size-10 items-center justify-center rounded-lg border border-border", CATEGORY_BG[service.category] ?? "bg-elev-3")}>
          <Icon className={cn("size-5", iconColor)} />
        </div>
        <div>
          <div className="text-sm font-semibold text-foreground">{service.label}</div>
          <div className="text-[11px] capitalize text-fg-subtle">{service.category} · {providerLabel}</div>
        </div>
      </div>
      <div className="grid grid-cols-2 gap-2">
        {[
          { label: "Status", value: "Active", color: "text-ok" },
          { label: "Provider", value: providerLabel },
          { label: "Category", value: service.category.charAt(0).toUpperCase() + service.category.slice(1) },
          { label: "Health", value: "Healthy", color: "text-ok" },
        ].map((m) => (
          <div key={m.label} className="rounded-md border border-border bg-elev-2 p-2.5">
            <div className="text-[11px] text-fg-subtle">{m.label}</div>
            <div className={cn("mt-0.5 text-sm font-semibold tabular-nums", m.color ?? "text-foreground")}>{m.value}</div>
          </div>
        ))}
      </div>
      <div className="rounded-md bg-elev-2 p-3">
        <div className="text-[13px] text-muted-foreground">This service is connected to the application servers. Click connected nodes to trace the request path.</div>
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
      <div className="surface-highlight flex max-h-[82vh] w-[700px] max-w-[calc(100vw-2rem)] flex-col overflow-hidden rounded-xl border border-border bg-card">
        {/* Header */}
        <div className="flex items-center justify-between px-5 py-4 border-b border-border shrink-0">
          <div>
            <div className="text-sm font-semibold text-foreground">Add service</div>
            <div className="text-[13px] text-muted-foreground">Pick a cloud service to add to the architecture</div>
          </div>
          <Button variant="ghost" size="icon" className="size-7" aria-label="Close" onClick={onClose}>
            <X className="size-4" />
          </Button>
        </div>

        {/* Provider filter */}
        <div className="flex shrink-0 items-center gap-1.5 border-b border-border px-5 py-2.5 max-md:overflow-x-auto max-md:[scrollbar-width:none] max-md:[&::-webkit-scrollbar]:hidden">
          <span className="mr-1 shrink-0 text-[11px] text-fg-subtle">Provider</span>
          {Object.entries(PROVIDER_FILTER_LABELS).map(([key, label]) => (
            <button
              key={key}
              type="button"
              aria-pressed={providerFilter === key}
              onClick={() => setProviderFilter(key)}
              className={cn(
                "shrink-0 whitespace-nowrap rounded-md px-2 py-1 text-xs transition-colors duration-200",
                providerFilter === key ? "bg-elev-3 text-foreground" : "text-fg-subtle hover:text-foreground",
              )}
            >
              {label}
            </button>
          ))}
        </div>

        {/* Body */}
        <div className="flex flex-1 min-h-0 overflow-hidden">
          {/* Category sidebar */}
          <div className="w-32 shrink-0 border-r border-border overflow-y-auto py-2 sm:w-40">
            {categories.map((cat) => {
              const Icon = CATEGORY_ICONS[cat] ?? Server;
              return (
                <button
                  key={cat}
                  type="button"
                  aria-pressed={activeCategory === cat}
                  onClick={() => setActiveCategory(cat)}
                  className={cn(
                    "flex h-9 w-full items-center gap-2.5 px-3 text-left text-xs transition-colors duration-200 hover:bg-elev-3",
                    activeCategory === cat ? "bg-elev-3 text-foreground" : "text-muted-foreground",
                  )}
                >
                  <Icon className="size-3.5 shrink-0 text-fg-subtle" />
                  <span className="capitalize">{cat}</span>
                </button>
              );
            })}
          </div>

          {/* Service list */}
          <div className="flex-1 overflow-y-auto p-3 space-y-5 sm:p-4">
            {filteredProviders.length === 0 ? (
              <EmptyState icon={<Server />} title="No services for this filter" className="py-10" />
            ) : (
              filteredProviders.map((providerKey) => {
                const providerServices = services[activeCategory]?.[providerKey] ?? [];
                return (
                  <div key={providerKey}>
                    <div className="mb-2 text-xs font-medium text-foreground">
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
                              "flex items-center justify-between gap-2 rounded-md border border-border px-3 py-2 text-xs transition-colors duration-200",
                              isAdded ? "bg-elev-3 text-foreground" : "bg-elev-2 text-muted-foreground hover:bg-elev-3 hover:text-foreground",
                            )}
                          >
                            <div className="flex min-w-0 items-center gap-2">
                              <Icon className="size-3.5 shrink-0 text-fg-subtle" />
                              <span className="truncate">{svcName}</span>
                            </div>
                            {isAdded ? (
                              <CheckCircle2 className="size-3.5 shrink-0 text-ok" />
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
                                type="button"
                                aria-label={`Add ${svcName}`}
                                className="flex size-5 shrink-0 items-center justify-center rounded-md text-fg-subtle transition-colors duration-200 hover:bg-card hover:text-foreground"
                              >
                                <Plus className="size-3" />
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
        <div className="flex shrink-0 items-center justify-between border-t border-border bg-elev-2 px-5 py-3">
          <div className="tabular-nums text-[11px] text-fg-subtle">
            {existingIds.size} service{existingIds.size !== 1 ? "s" : ""} added
          </div>
          <Button size="sm" className="h-7 text-xs" onClick={onClose}>Done</Button>
        </div>
      </div>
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
  healthy: "bg-ok",
  degraded: "bg-warn",
  critical: "bg-error",
};

/** Node chrome shared by all three node kinds: hairline card, teal only when selected. */
const nodeShell = (selected: boolean | undefined) =>
  cn(
    "relative flex cursor-pointer flex-col items-center rounded-lg border bg-card select-none transition-colors duration-200",
    selected ? "border-primary ring-1 ring-primary/30" : "border-border hover:border-border-strong",
  );

const HANDLE_STYLE = { background: "var(--border-strong)", border: "none", width: 7, height: 7 } as const;

function InfraNodeComponent({ data, selected }: NodeProps<InfraNodeData>) {
  const isService = data.nodeType === "service";
  const Icon = isService
    ? (CATEGORY_ICONS[data.category ?? ""] ?? Server)
    : (NODE_ICONS[data.nodeType] ?? Server);
  const iconColor = isService ? (CATEGORY_COLORS[data.category ?? ""] ?? "text-muted-foreground") : "text-muted-foreground";
  const iconBg = isService ? (CATEGORY_BG[data.category ?? ""] ?? "bg-elev-3") : "bg-elev-3";

  return (
    <div
      className={cn(nodeShell(selected), "gap-2 px-4 py-3")}
      style={{ minWidth: 130 }}
    >
      <Handle
        type="target"
        position={data.vertical ? Position.Top : Position.Left}
        style={HANDLE_STYLE}
      />
      <div className={cn("absolute -top-1 -right-1 size-2.5 rounded-full border-2 border-card", STATUS_DOT[data.status])} />
      <div className={cn("flex size-9 items-center justify-center rounded-md", iconBg)}>
        <Icon className={cn("size-4", iconColor)} />
      </div>
      <div className="text-center">
        <div className="text-xs font-medium leading-tight text-foreground">{data.label}</div>
        {data.subtitle && <div className="mt-0.5 max-w-[180px] truncate text-[11px] text-fg-subtle" title={data.subtitle}>{data.subtitle}</div>}
      </div>
      {data.nodeType === "server" && data.cpu !== undefined && data.mem !== undefined && (
        <div className="w-full space-y-1 mt-0.5">
          <div className="flex items-center gap-1.5">
            <span className="w-7 text-[11px] text-fg-subtle">cpu</span>
            <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-elev-3">
              <div className={cn("h-full rounded-full", data.cpu > 70 ? "bg-warn" : "bg-primary")} style={{ width: `${data.cpu}%` }} />
            </div>
            <span className="w-7 text-right tabular-nums text-[11px] text-fg-subtle">{data.cpu}%</span>
          </div>
          <div className="flex items-center gap-1.5">
            <span className="w-7 text-[11px] text-fg-subtle">mem</span>
            <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-elev-3">
              <div className={cn("h-full rounded-full", data.mem > 70 ? "bg-warn" : "bg-primary")} style={{ width: `${data.mem}%` }} />
            </div>
            <span className="w-7 text-right tabular-nums text-[11px] text-fg-subtle">{data.mem}%</span>
          </div>
        </div>
      )}
      <Handle
        type="source"
        position={data.vertical ? Position.Bottom : Position.Right}
        style={HANDLE_STYLE}
      />
    </div>
  );
}

// ─── Live VPC topology node + graph (built from real cloud resources) ─────────

type CloudNodeData = { label: string; resType: string; status: string; subtitle?: string; resource: CloudResource; vertical?: boolean };

const CLOUD_NODE_META: Record<string, { icon: React.ElementType; color: string; bg: string }> = {
  vpc: { icon: Network, color: "text-muted-foreground", bg: "bg-elev-3" },
  subnet: { icon: Boxes, color: "text-muted-foreground", bg: "bg-elev-3" },
  ec2: { icon: Server, color: "text-muted-foreground", bg: "bg-elev-3" },
  nat_gateway: { icon: Waypoints, color: "text-muted-foreground", bg: "bg-elev-3" },
  elbv2: { icon: GitFork, color: "text-muted-foreground", bg: "bg-elev-3" },
  elbv2_listener: { icon: Activity, color: "text-muted-foreground", bg: "bg-elev-3" },
  elbv2_rule: { icon: GitFork, color: "text-muted-foreground", bg: "bg-elev-3" },
  elbv2_target_group: { icon: Target, color: "text-muted-foreground", bg: "bg-elev-3" },
  // DigitalOcean
  droplet: { icon: Server, color: "text-muted-foreground", bg: "bg-elev-3" },
  database: { icon: Database, color: "text-muted-foreground", bg: "bg-elev-3" },
  load_balancer: { icon: GitFork, color: "text-muted-foreground", bg: "bg-elev-3" },
  kubernetes: { icon: Boxes, color: "text-muted-foreground", bg: "bg-elev-3" },
  // Azure · GCP · Linode · Cloudflare (the generic relationship builder)
  subscription: { icon: Layers, color: "text-muted-foreground", bg: "bg-elev-3" },
  resource_group: { icon: Layers, color: "text-muted-foreground", bg: "bg-elev-3" },
  project: { icon: Layers, color: "text-muted-foreground", bg: "bg-elev-3" },
  account: { icon: Layers, color: "text-muted-foreground", bg: "bg-elev-3" },
  region: { icon: Globe, color: "text-muted-foreground", bg: "bg-elev-3" },
  vnet: { icon: Network, color: "text-muted-foreground", bg: "bg-elev-3" },
  vpc_network: { icon: Network, color: "text-muted-foreground", bg: "bg-elev-3" },
  vm: { icon: Server, color: "text-muted-foreground", bg: "bg-elev-3" },
  instance: { icon: Server, color: "text-muted-foreground", bg: "bg-elev-3" },
  linode: { icon: Server, color: "text-muted-foreground", bg: "bg-elev-3" },
  instance_group: { icon: Boxes, color: "text-muted-foreground", bg: "bg-elev-3" },
  backend_service: { icon: GitFork, color: "text-muted-foreground", bg: "bg-elev-3" },
  forwarding_rule: { icon: Waypoints, color: "text-muted-foreground", bg: "bg-elev-3" },
  nodebalancer: { icon: GitFork, color: "text-muted-foreground", bg: "bg-elev-3" },
  aks: { icon: Boxes, color: "text-muted-foreground", bg: "bg-elev-3" },
  gke: { icon: Boxes, color: "text-muted-foreground", bg: "bg-elev-3" },
  lke: { icon: Boxes, color: "text-muted-foreground", bg: "bg-elev-3" },
  postgres_flexible: { icon: Database, color: "text-muted-foreground", bg: "bg-elev-3" },
  cloud_sql: { icon: Database, color: "text-muted-foreground", bg: "bg-elev-3" },
  volume: { icon: HardDrive, color: "text-muted-foreground", bg: "bg-elev-3" },
  zone: { icon: Globe, color: "text-muted-foreground", bg: "bg-elev-3" },
  dns_record: { icon: Waypoints, color: "text-muted-foreground", bg: "bg-elev-3" },
  origin: { icon: Server, color: "text-muted-foreground", bg: "bg-elev-3" },
  worker: { icon: Zap, color: "text-muted-foreground", bg: "bg-elev-3" },
  r2: { icon: Archive, color: "text-muted-foreground", bg: "bg-elev-3" },
};

// ── Per-provider resource-type filters for the Live infrastructure graph ──
// Keys match `metadata.service` on the live inventory; labels use each
// provider's own vocabulary. For the generic providers a service not listed
// here falls under `other` ("Everything else"), which starts HIDDEN — Azure's
// flat list carries NICs, disks and NSGs that would bury the shape otherwise.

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
  azure: [
    { key: "resource_group", label: "Resource groups" },
    { key: "vnet", label: "VNets" },
    { key: "subnet", label: "Subnets" },
    { key: "vm", label: "VMs" },
    { key: "load_balancer", label: "Load balancers" },
    { key: "aks", label: "AKS" },
    { key: "postgres_flexible", label: "PostgreSQL" },
    { key: "other", label: "Everything else" },
  ],
  gcp: [
    { key: "vpc_network", label: "VPC networks" },
    { key: "subnet", label: "Subnets" },
    { key: "instance", label: "VMs" },
    { key: "instance_group", label: "Instance groups" },
    { key: "backend_service", label: "Backend services" },
    { key: "forwarding_rule", label: "Forwarding rules" },
    { key: "cloud_sql", label: "Cloud SQL" },
    { key: "gke", label: "GKE" },
    { key: "other", label: "Everything else" },
  ],
  linode: [
    { key: "region", label: "Regions" },
    { key: "vpc", label: "VPCs" },
    { key: "subnet", label: "Subnets" },
    { key: "linode", label: "Linodes" },
    { key: "nodebalancer", label: "NodeBalancers" },
    { key: "volume", label: "Volumes" },
    { key: "lke", label: "LKE" },
    { key: "database", label: "Databases" },
    { key: "other", label: "Everything else" },
  ],
  cloudflare: [
    { key: "zone", label: "Zones" },
    { key: "dns_record", label: "DNS records" },
    { key: "origin", label: "Origins" },
    { key: "worker", label: "Workers" },
    { key: "r2", label: "R2" },
    { key: "other", label: "Everything else" },
  ],
};

/** Providers drawn by the generic `parentId` + `links` builder (lib/cloud-graph.ts). */
const RELATION_PROVIDERS = new Set(["azure", "gcp", "linode", "cloudflare"]);

/** One cache across mounts: re-opening a tab or flipping a filter back is free. */
const layoutCache = new LayoutCache<{ nodes: Node[]; edges: Edge[] }>(8);

type ShowFn = (key: string) => boolean;

const HEALTH_DOT: Record<string, string> = {
  healthy: "bg-ok",
  degraded: "bg-warn",
  unhealthy: "bg-error",
};

function CloudInfraNodeComponent({ data, selected }: NodeProps<CloudNodeData>) {
  const meta = CLOUD_NODE_META[data.resType] ?? { icon: Server, color: "text-muted-foreground", bg: "bg-elev-3" };
  const Icon = meta.icon;
  const ok = OK_STATUS.has(data.status);
  // Rule nodes carry a rolled-up target-group health status. Fall back to the
  // running/available check for everything else.
  const dotClass = HEALTH_DOT[data.status] ?? (ok ? "bg-ok" : "bg-warn");
  return (
    <div
      className={cn(nodeShell(selected), "gap-1.5 px-3 py-2.5")}
      style={{ minWidth: 130 }}
    >
      <Handle type="target" position={data.vertical ? Position.Top : Position.Left} style={HANDLE_STYLE} />
      <div className={cn("absolute -top-1 -right-1 size-2.5 rounded-full border-2 border-card", dotClass)} />
      <div className={cn("flex size-8 items-center justify-center rounded-md", meta.bg)}>
        <Icon className={cn("size-4", meta.color)} />
      </div>
      <div className="text-center">
        <div className="max-w-[150px] truncate text-xs font-medium leading-tight text-foreground">{data.label}</div>
        {data.subtitle && (
          <div className="mt-0.5 max-w-[180px] truncate text-[11px] text-fg-subtle" title={data.subtitle}>
            {data.subtitle}
          </div>
        )}
        {/* the dot is colour only; a status that is not normal is also written out */}
        {!ok && data.status && (
          <div className="mt-0.5 flex items-center justify-center gap-1 text-[11px] text-warn">
            <AlertTriangle className="size-3" aria-hidden />
            {data.status}
          </div>
        )}
      </div>
      <Handle type="source" position={data.vertical ? Position.Bottom : Position.Right} style={HANDLE_STYLE} />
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

const TG_STATE_TONE: Record<string, Status> = {
  healthy: "ok",
  unhealthy: "error",
  degraded: "warn",
  draining: "warn",
  initial: "warn",
  unused: "neutral",
  unavailable: "neutral",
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
  const edgeStyle = { stroke: "var(--border-strong)", strokeWidth: 1.5 };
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
  const edgeStyle = { stroke: "var(--border-strong)", strokeWidth: 1.5 };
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
      <div className="rounded-md bg-elev-2 px-2.5 py-1.5 text-[11px] text-fg-subtle">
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
          <div key={tg.id} className="space-y-1 rounded-md border border-border bg-elev-2 px-2.5 py-2 text-[11px]">
            <div className="flex items-center justify-between gap-2">
              <span className="truncate text-xs text-foreground" title={tg.name}>{tg.name}</span>
              <StatusPill status={TG_STATE_TONE[tgStatus(health)] ?? "neutral"} className="tabular-nums">
                {health.length ? `${healthy}/${health.length} healthy` : "no targets"}
              </StatusPill>
            </div>
            {tgProto && <div className="tabular-nums text-fg-subtle">{tgProto}</div>}
            {health.map((h, hi) => (
              <div key={`${h.target}-${hi}`} className="flex items-center justify-between gap-2">
                <span className="truncate tabular-nums text-muted-foreground" title={h.target}>{h.target || "—"}</span>
                <StatusPill status={TG_STATE_TONE[h.state] ?? "neutral"} className="w-[74px] justify-center">{h.state || "unknown"}</StatusPill>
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
        <div className="text-xs font-medium text-foreground">Listeners</div>
        <div className="rounded-md bg-elev-2 px-2.5 py-1.5 text-[11px] text-fg-subtle">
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
        <div className="text-xs font-medium text-foreground">Listeners <span className="tabular-nums text-fg-subtle">{listeners.length}</span></div>
        {listeners.map((l, i) => {
          const proto = stringValue(l.protocol).toUpperCase();
          const port = stringValue(l.port);
          const rules = recordArray(l.rules);
          return (
            <button
              key={listenerKey(l, i)}
              type="button"
              onClick={() => setOpenArn(listenerKey(l, i))}
              className="flex h-9 w-full items-center justify-between rounded-md border border-border bg-elev-2 px-2.5 text-xs transition-colors duration-200 hover:border-border-strong hover:bg-elev-3"
            >
              <span className="tabular-nums text-foreground">{[proto, port].filter(Boolean).join(":") || "Listener"}</span>
              <span className="flex items-center gap-1.5 tabular-nums text-[11px] text-fg-subtle">
                {l.sslPolicy ? <Pill className="px-1.5 py-0 text-[11px]">tls</Pill> : null}
                <span>{rules.length} rule{rules.length === 1 ? "" : "s"}</span>
                <ChevronRight className="size-3" />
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
      <button type="button" onClick={() => setOpenArn(null)} className="flex items-center gap-1 text-[11px] text-fg-subtle transition-colors duration-200 hover:text-foreground">
        <ChevronLeft className="size-3" /> All listeners
      </button>

      <div className="grid grid-cols-2 gap-2">
        <div className="min-w-0 rounded-md border border-border bg-elev-2 p-2">
          <div className="text-[11px] text-fg-subtle">Protocol</div>
          <div className="tabular-nums text-xs text-foreground">{proto || "—"}</div>
        </div>
        <div className="min-w-0 rounded-md border border-border bg-elev-2 p-2">
          <div className="text-[11px] text-fg-subtle">Port</div>
          <div className="tabular-nums text-xs text-foreground">{port || "—"}</div>
        </div>
        {selected.sslPolicy ? (
          <div className="col-span-2 min-w-0 rounded-md border border-border bg-elev-2 p-2">
            <div className="text-[11px] text-fg-subtle">SSL policy</div>
            <div className="truncate tabular-nums text-xs text-foreground" title={String(selected.sslPolicy)}>{String(selected.sslPolicy)}</div>
          </div>
        ) : null}
      </div>

      {certificates.length > 0 && (
        <div className="space-y-1">
          <div className="text-xs font-medium text-foreground">TLS certificates</div>
          {certificates.map((c) => (
            <div key={c} className="truncate rounded-md border border-border bg-elev-2 px-2.5 py-1.5 tabular-nums text-[11px] text-muted-foreground" title={c}>{arnLabel(c)}</div>
          ))}
        </div>
      )}

      {defaultActions.length > 0 && (
        <div className="space-y-1">
          <div className="text-xs font-medium text-foreground">Default actions</div>
          {defaultActions.map((a, i) => (
            <div key={i} className="rounded-md border border-border bg-elev-2 px-2.5 py-1.5 text-[11px] text-muted-foreground">{actionSummary(a)}</div>
          ))}
        </div>
      )}

      {rules.length > 0 && (
        <div className="space-y-1">
          <div className="text-xs font-medium text-foreground">Rules <span className="tabular-nums text-fg-subtle">{rules.length}</span></div>
          {rules.map((r, i) => {
            const conds = recordArray(r.conditions);
            const acts = recordArray(r.actions);
            const isDefault = r.isDefault === true;
            return (
              <div key={i} className="space-y-1 rounded-md border border-border bg-elev-2 px-2.5 py-2 text-[11px]">
                <div className="text-xs text-foreground">{isDefault ? "Default rule" : `Priority ${stringValue(r.priority) || i + 1}`}</div>
                {conds.length > 0 && <div className="text-fg-subtle">{conds.map(conditionSummary).join(" · ")}</div>}
                {acts.map((a, ai) => <div key={ai} className="text-muted-foreground">{actionSummary(a)}</div>)}
              </div>
            );
          })}
        </div>
      )}

      <div className="space-y-1">
        <div className="text-xs font-medium text-foreground">
          Target groups{tgNames.size > 0 ? " · attached" : ""}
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
  const nm = CLOUD_NODE_META[svcOf(resource)] ?? { icon: Server, color: "text-muted-foreground", bg: "bg-elev-3" };
  const Icon = nm.icon;
  return (
    <div className="space-y-4 p-4">
      <div className="flex items-center gap-3">
        <div className={cn("flex size-10 items-center justify-center rounded-lg border border-border", nm.bg)}>
          <Icon className={cn("size-5", nm.color)} />
        </div>
        <div className="min-w-0">
          <div className="truncate text-sm font-semibold text-foreground">{resource.name || resource.id}</div>
          <div className="text-[11px] text-fg-subtle">{svcOf(resource) || resource.type} · {resource.region ?? "—"}</div>
        </div>
      </div>

      {meta.length > 0 && (
        <div className="grid grid-cols-2 gap-2">
          {meta.map((m) => (
            <div key={m.label} className="min-w-0 rounded-md border border-border bg-elev-2 p-2">
              <div className="text-[11px] text-fg-subtle">{m.label}</div>
              <div className="truncate tabular-nums text-xs text-foreground" title={m.value}>{m.value}</div>
            </div>
          ))}
        </div>
      )}

      {svcOf(resource) === "elbv2" && <AlbRoutingPanel resource={resource} />}

      {tunnels.length > 0 && (
        <div className="space-y-1">
          <div className="text-xs font-medium text-foreground">VPN tunnels</div>
          {tunnels.map((t, i) => (
            <div key={i} className="flex items-center justify-between rounded-md border border-border bg-elev-2 px-2.5 py-1.5 text-[11px]">
              <span className="tabular-nums text-foreground">{String(t.outsideIp ?? "—")}</span>
              <StatusPill status={t.status === "UP" ? "ok" : "error"} className="w-[74px] justify-center">
                {String(t.status ?? "?").toLowerCase()}
              </StatusPill>
            </div>
          ))}
        </div>
      )}

      {(svcOf(resource) === "elbv2_rule" || svcOf(resource) === "elbv2_listener") && forwardedTgs.length > 0 && (
        <div className="space-y-1">
          <div className="text-xs font-medium text-foreground">
            Target group health
          </div>
          <TargetGroupHealthList tgs={forwardedTgs} />
        </div>
      )}

      {certificates.length > 0 && (
        <div className="space-y-1">
          <div className="text-xs font-medium text-foreground">TLS certificates</div>
          {certificates.map((certificate) => (
            <div key={certificate} className="truncate rounded-md border border-border bg-elev-2 px-2.5 py-1.5 tabular-nums text-[11px] text-muted-foreground" title={certificate}>
              {arnLabel(certificate)}
            </div>
          ))}
        </div>
      )}

      {routingConditions.length > 0 && (
        <div className="space-y-1">
          <div className="text-xs font-medium text-foreground">Match conditions</div>
          {routingConditions.map((condition, index) => (
            <div key={index} className="rounded-md border border-border bg-elev-2 px-2.5 py-1.5 text-[11px] text-muted-foreground">
              {conditionSummary(condition)}
            </div>
          ))}
        </div>
      )}

      {routingActions.length > 0 && (
        <div className="space-y-1">
          <div className="text-xs font-medium text-foreground">Actions</div>
          {routingActions.map((action, index) => (
            <div key={index} className="flex items-center justify-between gap-2 rounded-md border border-border bg-elev-2 px-2.5 py-1.5 text-[11px] text-muted-foreground">
              <span className="min-w-0 truncate" title={actionSummary(action)}>{actionSummary(action)}</span>
              {action.order !== undefined && <Pill className="shrink-0 px-1.5 py-0 tabular-nums text-[11px]">#{String(action.order)}</Pill>}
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
        <div className="text-[11px] text-fg-subtle">No CloudWatch metrics for this resource type.</div>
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
      className={cn(nodeShell(selected), "gap-1.5 px-3 py-2.5")}
      style={{ minWidth: 140 }}
    >
      <Handle type="target" position={data.vertical ? Position.Top : Position.Left} style={HANDLE_STYLE} />
      <div
        className={cn(
          "absolute -top-1 -right-1 size-2.5 rounded-full border-2 border-card",
          errorRate > 0.05 ? "bg-error" : errorRate > 0 ? "bg-warn" : "bg-ok",
        )}
      />
      <div className="flex size-8 items-center justify-center rounded-md bg-elev-3">
        <Waypoints className="size-4 text-muted-foreground" />
      </div>
      <div className="text-center">
        <div className="max-w-[160px] truncate text-xs font-medium leading-tight text-foreground">{data.label}</div>
        <div className="mt-0.5 tabular-nums text-[11px] text-fg-subtle">
          p95 {Math.round(data.p95DurationMs)}ms · {data.spanCount} spans
        </div>
      </div>
      <Handle type="source" position={data.vertical ? Position.Bottom : Position.Right} style={HANDLE_STYLE} />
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
    labelStyle: { fontSize: 11, fill: "var(--fg-subtle)", fontVariantNumeric: "tabular-nums" },
    labelBgStyle: { fill: "var(--card)", fillOpacity: 0.9 },
    style: {
      // a failing dependency should be visible without reading the label
      stroke: e.errorRate > 0.05 ? "var(--error)" : "var(--border-strong)",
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

  const edgeStyle = { stroke: "var(--border-strong)", strokeWidth: 1.5 };
  const dashedStyle = { stroke: "var(--border-strong)", strokeWidth: 1.2, strokeDasharray: "5 4" };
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

/**
 * The live graph as a nested list — the canvas's text alternative. Containment
 * is the nesting; every traffic relationship is written out on both ends, and
 * each row opens the same detail panel a click on the node does.
 */
function TopologyOutline({ items, onOpen }: { items: OutlineItem[]; onOpen: (id: string) => void }) {
  const total = (list: OutlineItem[]): [number, number] =>
    list.reduce<[number, number]>(
      ([n, p], i) => {
        const [cn_, cp] = total(i.children);
        return [n + 1 + cn_, p + (i.problem ? 1 : 0) + cp];
      },
      [0, 0],
    );
  const [count, problems] = total(items);
  const row = (i: OutlineItem) => (
    <li key={i.id}>
      <button
        type="button"
        onClick={() => onOpen(i.id)}
        className="flex w-full items-start gap-2 rounded-md px-2 py-1.5 text-left hover:bg-muted/40 focus-visible:bg-muted/40 focus-visible:outline-none"
      >
        <StatusDot status={i.problem ? "warn" : "ok"} className="mt-1.5" />
        <span className="min-w-0 flex-1">
          <span className="text-[13px] font-medium text-foreground">{i.label}</span>
          <span className="ml-2 text-xs text-muted-foreground">{i.resType.replace(/_/g, " ")}</span>
          {i.status && (
            <span className={cn("ml-2 text-xs", i.problem ? "text-warn" : "text-muted-foreground")}>
              {i.problem ? `needs attention: ${i.status}` : i.status}
            </span>
          )}
          {i.sendsTo.length > 0 && (
            <span className="block text-xs text-muted-foreground">sends traffic to {i.sendsTo.join(", ")}</span>
          )}
          {i.receivesFrom.length > 0 && (
            <span className="block text-xs text-muted-foreground">receives traffic from {i.receivesFrom.join(", ")}</span>
          )}
        </span>
      </button>
      {i.children.length > 0 && <ul className="ml-4 border-l border-border pl-2">{i.children.map(row)}</ul>}
    </li>
  );
  return (
    <div className="h-full overflow-auto p-3 sm:p-4">
      <p className="mb-2 text-xs text-muted-foreground">
        {count} resource{count === 1 ? "" : "s"} · {problems === 0 ? "none need attention" : `${problems} need attention`}. Nesting is
        where a resource lives; only relationships the provider reported are listed.
      </p>
      <ul aria-label="Live infrastructure as a list">{items.map(row)}</ul>
    </div>
  );
}

/**
 * "If this fails": what goes down with the selection (its contents and
 * everything that sends traffic to them) and what it relies on. Built only from
 * the relationships drawn — a dependency the provider never told us about is
 * absent, and the panel says so.
 */
function BlastSummary({
  selected,
  nodes,
  affected,
  dependsOn,
}: {
  selected: Node | undefined;
  nodes: Node[];
  affected: Set<string>;
  dependsOn: Set<string>;
}) {
  if (!selected) return null;
  const label = (id: string) => (nodes.find((n) => n.id === id)?.data as CloudNodeData | undefined)?.label ?? id;
  const list = (ids: Set<string>) => [...ids].slice(0, 6).map(label);
  return (
    <div className="pointer-events-auto absolute bottom-3 left-3 z-10 w-72 max-w-[calc(100%-1.5rem)] rounded-lg border border-border bg-card p-3 text-xs shadow-xs">
      <p className="font-medium text-foreground">If {(selected.data as CloudNodeData).label} fails</p>
      <p className="mt-1 flex items-center gap-1.5 text-muted-foreground">
        <span className="size-2 rounded-full bg-error" />
        {affected.size === 0 ? "nothing drawn here depends on it" : `${affected.size} resource${affected.size === 1 ? "" : "s"} affected`}
      </p>
      {affected.size > 0 && <p className="mt-0.5 truncate pl-3.5 text-foreground">{list(affected).join(", ")}{affected.size > 6 && "…"}</p>}
      <p className="mt-1.5 flex items-center gap-1.5 text-muted-foreground">
        <span className="size-2 rounded-full bg-info" />
        {dependsOn.size === 0 ? "depends on nothing drawn here" : `depends on ${dependsOn.size}`}
      </p>
      {dependsOn.size > 0 && <p className="mt-0.5 truncate pl-3.5 text-foreground">{list(dependsOn).join(", ")}{dependsOn.size > 6 && "…"}</p>}
      <p className="mt-2 text-[11px] text-fg-subtle">Only relationships the provider reported are counted.</p>
    </div>
  );
}

/** A live node whose own status is not normal — what "Only problems" keeps in focus. */
function isProblem(n: Node): boolean {
  const tone = statusTone((n.data as CloudNodeData | undefined)?.status);
  return tone === "error" || tone === "warn";
}

export function TopologyCanvas({
  initialAccountId,
  hideAccountPicker = false,
  problemsOnly = false,
  onProblemsOnlyChange,
}: {
  initialAccountId?: string;
  /** the page already has an account switcher (the /cloud topbar) — follow it, draw none */
  hideAccountPicker?: boolean;
  /** controlled by the page, so a saved view can carry it */
  problemsOnly?: boolean;
  onProblemsOnlyChange?: (on: boolean) => void;
}) {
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
  const [viewMode, setViewMode] = useState<"designer" | "vpc" | "services">("vpc");
  const [orientation, setOrientation] = useState<GraphOrientation>("horizontal");
  const [vpcAccountId, setVpcAccountId] = useState<string>("");
  // Hidden resource types on the live graph, keyed by `metadata.service`.
  const [vpcHidden, setVpcHidden] = useState<Record<string, boolean>>({});

  // Live VPC topology — built from a connected account's real /resources
  // inventory. Any provider with a VPC_TYPE_FILTERS entry has a graph builder.
  const vpcCapableAccounts = cloudAccounts.filter((a) => VPC_TYPE_FILTERS[a.provider] !== undefined);
  const preferredVpcAccountId = vpcCapableAccounts.find((a) => a.id === initialAccountId)?.id;
  const effectiveVpcAccountId =
    (hideAccountPicker ? "" : vpcAccountId) || preferredVpcAccountId || vpcCapableAccounts[0]?.id || "";
  // "Show only problems": healthy nodes fade back rather than disappear, so a
  // failing instance is still seen inside the subnet and VPC it belongs to.
  const setProblemsOnly = (v: boolean | ((p: boolean) => boolean)) =>
    onProblemsOnlyChange?.(typeof v === "function" ? v(problemsOnly) : v);
  const vpcAccount = cloudAccounts.find((a) => a.id === effectiveVpcAccountId);
  const vpcProvider = vpcAccount?.provider ?? "aws";
  const vpcTypeFilters = VPC_TYPE_FILTERS[vpcProvider] ?? VPC_TYPE_FILTERS.aws;
  const vpcResources = useCloudResources(effectiveVpcAccountId);
  // Groups a person opened; everything else crowded is drawn as one cluster.
  const [expanded, setExpanded] = useState<Set<string>>(() => new Set());
  const [blastOn, setBlastOn] = useState(true);
  const [search, setSearch] = useState("");
  // the text alternative to the drawing: same graph, as a nested list
  const [liveAs, setLiveAs] = useState<"map" | "list">("map");
  const flowRef = useRef<ReactFlowInstance | null>(null);
  const canvasRef = useRef<HTMLDivElement | null>(null);

  const vpcGraph = useMemo(() => {
    const items = vpcResources.data?.items ?? [];
    const relational = RELATION_PROVIDERS.has(vpcProvider);
    const listed = new Set((VPC_TYPE_FILTERS[vpcProvider] ?? []).map((f) => f.key));
    // `other` starts hidden: it only shows once somebody turns it on.
    const shown: ShowFn = (k) => {
      const key = relational && !listed.has(k) ? "other" : k;
      return key === "other" ? vpcHidden.other === false : !vpcHidden[key];
    };
    const key = [effectiveVpcAccountId, vpcResources.dataUpdatedAt, JSON.stringify(vpcHidden), orientation, [...expanded].sort().join("|")].join("::");
    return layoutCache.get(key, () => {
      const { resources } = clusterResources(items, clusterGroupFor(vpcProvider), expanded);
      const graph = relational
        ? buildRelationGraph(resources, shown)
        : vpcProvider === "digitalocean"
          ? buildDoGraph(resources, shown)
          : buildVpcGraph(resources, shown);
      const oriented = orientGraph(graph, orientation);
      return { nodes: oriented.nodes, edges: classifyEdges(oriented.nodes, oriented.edges) };
    });
  }, [vpcResources.data, vpcResources.dataUpdatedAt, vpcProvider, vpcHidden, orientation, expanded, effectiveVpcAccountId]);
  const vpcProblemCount = useMemo(() => vpcGraph.nodes.filter(isProblem).length, [vpcGraph.nodes]);

  // Search runs over the RAW inventory, so a hit folded inside a cluster can open it.
  const searchHits = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (q.length < 2) return [] as string[];
    return (vpcResources.data?.items ?? [])
      .filter((r) => r.name.toLowerCase().includes(q) || r.id.toLowerCase().includes(q) || serviceOf(r) === q)
      .map((r) => r.id);
  }, [search, vpcResources.data]);
  const searchHitSet = useMemo(() => new Set(searchHits), [searchHits]);

  const inVpcMode = viewMode === "vpc";
  const blast = useMemo(
    () => (inVpcMode && blastOn && selectedNodeId ? blastRadius(selectedNodeId, vpcGraph.edges) : null),
    [inVpcMode, blastOn, selectedNodeId, vpcGraph.edges],
  );

  const vpcNodesShown = useMemo(
    () =>
      vpcGraph.nodes.map((node) => {
        const n = { ...node, ariaLabel: nodeAriaLabel(node.data as CloudNodeData) };
        const hit = searchHitSet.has(n.id);
        if (blast) {
          const role = n.id === selectedNodeId ? "self" : blast.affected.has(n.id) ? "affected" : blast.dependsOn.has(n.id) ? "depends" : null;
          return {
            ...n,
            className: cn(
              role === "affected" && "rounded-lg ring-2 ring-error/70",
              role === "depends" && "rounded-lg ring-2 ring-info/70",
              hit && "rounded-lg ring-2 ring-foreground/60",
            ),
            style: { ...n.style, opacity: role ? 1 : 0.2 },
          };
        }
        if (problemsOnly && !isProblem(n)) return { ...n, style: { ...n.style, opacity: 0.25 } };
        return hit ? { ...n, className: "rounded-lg ring-2 ring-foreground/60" } : n;
      }),
    [vpcGraph.nodes, problemsOnly, blast, selectedNodeId, searchHitSet],
  );
  const vpcEdgesShown = useMemo(() => {
    if (!blast || !selectedNodeId) return vpcGraph.edges;
    const lit = new Set([selectedNodeId, ...blast.affected, ...blast.dependsOn]);
    return vpcGraph.edges.map((e) =>
      lit.has(e.source) && lit.has(e.target) ? { ...e, animated: e.data?.kind !== "contains" } : { ...e, style: { ...e.style, opacity: 0.15 } },
    );
  }, [vpcGraph.edges, blast, selectedNodeId]);

  /** Opens every cluster holding a hit, then frames the hits. */
  const runSearch = () => {
    if (searchHits.length === 0) return;
    const items = vpcResources.data?.items ?? [];
    const { memberOf, clusters } = clusterResources(items, clusterGroupFor(vpcProvider), expanded);
    const open = new Set(expanded);
    for (const id of searchHits) {
      const c = memberOf.get(id);
      if (c) open.add(clusters.get(c)!.key);
    }
    if (open.size !== expanded.size) setExpanded(open);
    // after the re-layout lands, frame the hits
    window.setTimeout(() => {
      flowRef.current?.fitView({ nodes: searchHits.map((id) => ({ id })), padding: 0.4, duration: 400, maxZoom: 1.2 });
    }, 50);
  };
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
          ? { stroke: "var(--primary)", strokeWidth: 2 }
          : { stroke: "var(--border)", strokeWidth: 1, opacity: 0.4 },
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
        const cluster = cd.resource?.metadata?.cluster as ClusterInfo | undefined;
        if (cluster) {
          setSelectedNodeId(null);
          setExpanded((prev) => new Set(prev).add(cluster.key));
          return;
        }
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
          setRightPanel(d.subtitle ?? "CDN", <GenericDetail title={d.subtitle ?? "CDN"} subtitle="Content delivery network edge" metrics={[{ label: "Cache Hit Rate", value: "94.2%", color: "text-ok" }, { label: "Bandwidth", value: "2.4 TB/mo" }, { label: "Edge Locations", value: "45" }, { label: "Req/s (peak)", value: "3,800" }, { label: "Avg TTL", value: "86400s" }, { label: "Origin Shield", value: "ON", color: "text-ok" }]} />);
          break;
        case "reverseProxy":
          setRightPanel("Reverse Proxy", <GenericDetail title="Nginx / Traefik" subtitle="Terminates TLS, routes to upstream" metrics={[{ label: "Connections", value: "1,842" }, { label: "Req/s", value: "920" }, { label: "Worker CPU", value: "18%" }, { label: "TLS Off-load", value: "YES", color: "text-ok" }, { label: "Rate Limit", value: "500 r/s" }, { label: "Upstream OK", value: "100%", color: "text-ok" }]} />);
          break;
        case "apiGateway":
          setRightPanel("API Gateway", <GenericDetail title={d.subtitle ?? "API Gateway"} subtitle="Auth, routing, rate limiting" metrics={[{ label: "Routes", value: "48" }, { label: "Auth Methods", value: "JWT, API Key" }, { label: "Rate Limit", value: "1000/min" }, { label: "Req/s", value: "840" }, { label: "4xx Rate", value: "1.2%" }, { label: "5xx Rate", value: "0.1%", color: "text-ok" }]} />);
          break;
        case "loadBalancer":
          setRightPanel(d.label, <GenericDetail title={d.subtitle ?? "Load Balancer"} subtitle={ws.lbType === "application" ? "HTTP/HTTPS routing, path-based rules" : "TCP/UDP layer-4, ultra-low latency"} metrics={[{ label: "Type", value: ws.lbType === "application" ? "Application (L7)" : "Network (L4)" }, { label: "Algorithm", value: ws.lbType === "application" ? "Round Robin" : "Flow Hash" }, { label: "Active Conns", value: "3,210" }, { label: "Healthy Upstreams", value: `${ws.serverCount}/${ws.serverCount}`, color: "text-ok" }, { label: "Req/s", value: "880" }, { label: "Health Check", value: "PASS", color: "text-ok" }]} />);
          break;
        case "database":
          setRightPanel(d.subtitle ?? "Database", <GenericDetail title={d.subtitle ?? "Database"} subtitle="Primary + replica PostgreSQL" metrics={[{ label: "Connections", value: "42 / 100" }, { label: "Queries/s", value: "284" }, { label: "Slow Queries", value: "3", color: "text-warn" }, { label: "Storage Used", value: "18.4 GB" }, { label: "Replication Lag", value: "12ms" }, { label: "Cache Hit %", value: "98.7%", color: "text-ok" }]} />);
          break;
        case "cache":
          setRightPanel(d.subtitle ?? "Cache", <GenericDetail title={d.subtitle ?? "Cache / Redis"} subtitle="In-memory key-value store" metrics={[{ label: "Hit Rate", value: "97.3%", color: "text-ok" }, { label: "Memory Used", value: "412 MB" }, { label: "Total Keys", value: "84,210" }, { label: "Evicted Keys", value: "0", color: "text-ok" }, { label: "Cmds/s", value: "1,840" }, { label: "Connections", value: "18" }]} />);
          break;
      }
    },
    [setRightPanel, setSelectedNodeId, ws, inVpc, effectiveVpcAccountId, vpcAccount],
  );

  /** Enter on a focused node (or a list row) does what a click does, and keeps it selected. */
  const openNode = (id: string) => {
    const node = flowRef.current?.getNode(id) ?? vpcGraph.nodes.find((n) => n.id === id);
    if (!node) return;
    onNodeClick({} as React.MouseEvent, node);
    setSelectedNodeId(id);
  };

  /**
   * Keyboard on the canvas: Tab reaches a node (React Flow makes each one a
   * focusable button), arrows move to the nearest node in that direction
   * instead of dragging it, Enter/Space opens it, Escape clears the selection.
   */
  const onCanvasKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    const el = (e.target as HTMLElement).closest<HTMLElement>(".react-flow__node");
    const id = el?.dataset.id;
    if (!id) return;
    const dir = ({ ArrowUp: "up", ArrowDown: "down", ArrowLeft: "left", ArrowRight: "right" } as Record<string, NavDirection>)[e.key];
    if (dir) {
      e.preventDefault();
      e.stopPropagation();
      const flow = flowRef.current;
      const next = flow ? nearestNode(flow.getNodes(), id, dir) : null;
      if (!next || !flow) return;
      const target = flow.getNode(next);
      if (target) {
        const { zoom } = flow.getViewport();
        flow.setCenter(target.position.x + (target.width ?? 0) / 2, target.position.y + (target.height ?? 0) / 2, { zoom, duration: 150 });
      }
      // a node off screen may not be in the DOM until the pan lands
      const focus = () => canvasRef.current?.querySelector<HTMLElement>(`.react-flow__node[data-id="${CSS.escape(next)}"]`)?.focus();
      focus();
      window.setTimeout(focus, 180);
    } else if (e.key === "Enter" || e.key === " ") {
      e.preventDefault();
      e.stopPropagation();
      openNode(id);
    } else if (e.key === "Escape") {
      e.preventDefault();
      e.stopPropagation();
      setSelectedNodeId(null);
    }
  };

  const handleConnect: OnConnect = useCallback(() => {}, []);

  const providerLabel: Record<CloudProvider, string> = { aws: "AWS", gcp: "Google Cloud", azure: "Azure" };

  return (
    <div className="flex flex-col flex-1 min-h-0 overflow-hidden">
      {/* ── Draft workspaces — only in the drawing mode ── */}
      {!inVpc && !inServices && (
      <div className="flex shrink-0 items-center gap-1 overflow-x-auto border-b border-border px-3 py-2 sm:px-4">
        {workspaces.map((w) => (
          <div
            key={w.id}
            className={cn(
              "group flex shrink-0 cursor-pointer items-center gap-1.5 rounded-md px-2 py-1 text-xs transition-colors duration-200",
              effectiveActiveId === w.id ? "bg-elev-3 text-foreground" : "text-fg-subtle hover:text-foreground",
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
                <Pencil className="size-2.5" />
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
          type="button"
          className="flex shrink-0 items-center gap-1 rounded-md px-2 py-1 text-xs text-fg-subtle transition-colors duration-200 hover:text-foreground"
        >
          <Plus className="size-3.5" />
          New
        </button>
      </div>
      )}

      {/* ── Toolbar ── */}
      <div className="flex shrink-0 flex-wrap items-center gap-3 border-b border-border px-3 py-2.5 sm:px-4">
        <div className="shrink-0">
          <div className="text-xs font-medium leading-none text-foreground">Topology</div>
          <div className="mt-1 tabular-nums text-[11px] text-fg-subtle">
            {inServices
              ? `Service map from traces · ${serviceEdges.data?.sampled ?? 0} spans sampled${serviceEdges.data?.truncated ? " (recent window)" : ""}`
              : inVpc
                ? "Live inventory from the connected account · known relationships only"
                : "A drawing — click any node to inspect"}
          </div>
        </div>

        {/* Designer is a drawing surface — its node figures are illustrative,
            not measurements. Live VPC is the mode backed by real inventory. */}
        {!inVpc && !inServices && (
          <StatusPill status="warn" className="shrink-0">
            architecture draft — not connected to live cloud data
          </StatusPill>
        )}

        <div className="h-5 w-px bg-border shrink-0" />

        {/* View mode: mock designer vs live VPC topology */}
        <div className="flex shrink-0 items-center gap-0.5 rounded-md border border-border p-0.5">
          {(["vpc", "services", "designer"] as const).map((m) => (
            <button
              key={m}
              type="button"
              aria-pressed={viewMode === m}
              onClick={() => { setViewMode(m); setSelectedNodeId(null); }}
              className={cn(
                "rounded px-2 py-1 text-xs transition-colors duration-200",
                viewMode === m ? "bg-elev-3 text-foreground" : "text-fg-subtle hover:text-foreground",
              )}
            >
              {m === "designer" ? "Architecture draft" : m === "vpc" ? "Live infrastructure" : "Services"}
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
          {orientation === "horizontal" ? <ArrowLeftRight className="size-3.5" /> : <ArrowUpDown className="size-3.5" />}
          {orientation === "horizontal" ? "Horizontal" : "Vertical"}
        </Button>

        {!inVpc && !inServices && (
        <>
        <div className="h-5 w-px bg-border shrink-0" />

        {/* Cloud provider */}
        <div className="flex items-center gap-1 shrink-0">
          <span className="mr-1 text-[11px] text-fg-subtle">Provider</span>
          {(["aws", "gcp", "azure"] as CloudProvider[]).map((p) => (
            <Button
              key={p}
              variant="ghost"
              size="sm"
              aria-pressed={ws.provider === p}
              className={cn(
                "h-7 px-2 text-xs font-normal transition-colors duration-200",
                ws.provider === p ? "bg-elev-3 text-foreground" : "text-fg-subtle hover:text-foreground",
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
              <label key={label} className="flex cursor-pointer select-none items-center gap-2 text-xs text-muted-foreground transition-colors duration-200 hover:text-foreground">
                <div
                  className={cn("relative h-4 w-7 rounded-full transition-colors duration-200", value ? "bg-primary" : "bg-elev-3")}
                  onClick={() => updateWs({ [key]: !value })}
                >
                  <div className={cn("absolute top-0.5 size-3 rounded-full transition-transform duration-200", value ? "translate-x-3.5 bg-primary-foreground" : "translate-x-0.5 bg-fg-subtle")} />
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
              <span className="text-[11px] text-fg-subtle">LB type</span>
              {(["application", "network"] as LbType[]).map((t) => (
                <button
                  key={t}
                  type="button"
                  aria-pressed={ws.lbType === t}
                  onClick={() => updateWs({ lbType: t })}
                  className={cn(
                    "rounded-md px-2 py-1 text-xs transition-colors duration-200",
                    ws.lbType === t ? "bg-elev-3 text-foreground" : "text-fg-subtle hover:text-foreground",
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
          <span className="text-[11px] text-fg-subtle">Servers</span>
          <div className="flex items-center gap-1">
            <Button variant="ghost" size="icon" className="size-6" aria-label="Fewer servers" disabled={ws.serverCount <= 1} onClick={() => updateWs({ serverCount: Math.max(1, ws.serverCount - 1) })}>
              <Minus className="size-3" />
            </Button>
            <span className="w-4 text-center text-sm font-semibold tabular-nums text-foreground">{ws.serverCount}</span>
            <Button variant="ghost" size="icon" className="size-6" aria-label="More servers" disabled={ws.serverCount >= 4} onClick={() => updateWs({ serverCount: Math.min(4, ws.serverCount + 1) })}>
              <Plus className="size-3" />
            </Button>
          </div>
          <Pill className="px-2 py-0 text-[11px]">
            {ws.serverCount === 1 ? "single" : "horizontal scale"}
          </Pill>
        </div>
        </>
        )}

        {inVpc && (
          <div className="flex items-center gap-2 flex-wrap">
            {vpcCapableAccounts.length === 0 ? (
              <span className="flex items-center gap-1 text-[11px] text-warn">
                <AlertTriangle className="size-3" /> Connect a cloud account to view its live infrastructure
              </span>
            ) : (
              <>
                {hideAccountPicker ? (
                  <span className="text-[11px] text-fg-subtle">
                    {vpcAccount?.name}
                    {initialAccountId && initialAccountId !== effectiveVpcAccountId && " — the picked account has no live map, showing this one"}
                  </span>
                ) : (
                  <>
                    <span className="text-[11px] text-fg-subtle">Account</span>
                    <AccountPicker accounts={vpcCapableAccounts} selectedId={effectiveVpcAccountId} onSelect={setVpcAccountId} />
                  </>
                )}
                <Button
                  variant="ghost"
                  size="sm"
                  className="h-7 px-2 text-xs gap-1"
                  disabled={vpcResources.isFetching}
                  onClick={() => vpcResources.refetch()}
                >
                  <RefreshCw className={cn("size-3.5", vpcResources.isFetching && "animate-spin")} />
                  Refresh
                </Button>
                <Pill className="px-2 py-0 tabular-nums text-[11px]">
                  {vpcGraph.nodes.length} nodes
                </Pill>
                <div role="group" aria-label="Show live infrastructure as" className="flex items-center rounded-md border border-border p-0.5">
                  {(["map", "list"] as const).map((v) => (
                    <button
                      key={v}
                      type="button"
                      aria-pressed={liveAs === v}
                      onClick={() => setLiveAs(v)}
                      className={cn(
                        "flex h-6 items-center gap-1 rounded px-2 text-[11px] text-muted-foreground hover:text-foreground",
                        liveAs === v && "bg-elev-3 text-foreground",
                      )}
                    >
                      {v === "map" ? <Network className="size-3" /> : <List className="size-3" />}
                      {v === "map" ? "Map" : "List"}
                    </button>
                  ))}
                </div>
                <Button
                  variant="ghost"
                  size="sm"
                  aria-pressed={problemsOnly}
                  className={cn("h-7 px-2 text-xs gap-1", problemsOnly && "bg-elev-3 text-foreground")}
                  disabled={vpcProblemCount === 0 && !problemsOnly}
                  onClick={() => setProblemsOnly((v) => !v)}
                  title="Fade everything that reports a normal status"
                >
                  <AlertTriangle className="size-3.5" />
                  {vpcProblemCount === 0 ? "No problems" : `Only problems (${vpcProblemCount})`}
                </Button>
                <Button
                  variant="ghost"
                  size="sm"
                  aria-pressed={blastOn}
                  className={cn("h-7 px-2 text-xs gap-1", blastOn && "bg-elev-3 text-foreground")}
                  onClick={() => setBlastOn((v) => !v)}
                  title="Select a node to see what fails with it and what it depends on"
                >
                  <Target className="size-3.5" />
                  Blast radius
                </Button>
                <form
                  className="flex items-center gap-1"
                  onSubmit={(e) => {
                    e.preventDefault();
                    runSearch();
                  }}
                >
                  <input
                    value={search}
                    onChange={(e) => setSearch(e.target.value)}
                    placeholder="Find a resource…"
                    aria-label="Find a resource on the canvas"
                    className="h-7 w-40 rounded-md border border-border bg-background px-2 text-xs outline-none focus:border-border-strong"
                  />
                  {search.trim().length >= 2 && (
                    <span className="tabular-nums text-[11px] text-fg-subtle">{searchHits.length} found</span>
                  )}
                </form>
                {expanded.size > 0 && (
                  <button
                    type="button"
                    onClick={() => setExpanded(new Set())}
                    className="text-[11px] text-fg-subtle hover:text-foreground"
                  >
                    Re-group {expanded.size} expanded
                  </button>
                )}

                <div className="h-5 w-px bg-border shrink-0" />

                {/* Resource-type filters — hide layers to declutter the graph */}
                <span className="text-[11px] text-fg-subtle">Show</span>
                {vpcTypeFilters.map((f) => {
                  // `other` is opt-in: hidden unless explicitly set to false
                  const on = f.key === "other" ? vpcHidden.other === false : !vpcHidden[f.key];
                  return (
                    <button
                      key={f.key}
                      type="button"
                      aria-pressed={on}
                      onClick={() => setVpcHidden((prev) => ({ ...prev, [f.key]: on }))}
                      className={cn(
                        "rounded-md px-2 py-1 text-xs transition-colors duration-200",
                        on ? "bg-elev-3 text-foreground" : "text-fg-subtle line-through hover:text-foreground",
                      )}
                    >
                      {f.label}
                    </button>
                  );
                })}
                {Object.entries(vpcHidden).some(([k, v]) => (k === "other" ? v === false : v)) && (
                  <button
                    type="button"
                    onClick={() => setVpcHidden({})}
                    className="text-[11px] text-fg-subtle transition-colors duration-200 hover:text-foreground"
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
            <StatusDot
              status={cloudAccountsQuery.isLoading ? "neutral" : connectedCount > 0 ? "ok" : hasAccounts ? "warn" : "neutral"}
            />
            <Cloud className="size-3.5" />
            <span className="tabular-nums">
              {hasAccounts ? `Cloud accounts · ${connectedCount}/${cloudAccounts.length}` : "Connect cloud"}
            </span>
          </Button>
          {/* Add Service */}
          <Button variant="outline" size="sm" className="h-7 gap-1.5 text-xs" onClick={() => setShowAddService(true)}>
            <Plus className="size-3.5" />
            Add service
            {ws.extraServices.length > 0 && (
              <span className="ml-0.5 tabular-nums text-[11px] text-fg-subtle">{ws.extraServices.length}</span>
            )}
          </Button>
        </div>
      </div>

      {/* Extra service quick-remove bar */}
      {!inVpc && !inServices && ws.extraServices.length > 0 && (
        <div className="flex shrink-0 items-center gap-1.5 overflow-x-auto border-b border-border bg-elev-2 px-3 py-1.5 sm:px-4">
          <span className="shrink-0 text-[11px] text-fg-subtle">Services</span>
          {ws.extraServices.map((es) => {
            const Icon = CATEGORY_ICONS[es.category] ?? Server;
            return (
              <div key={es.id} className="flex shrink-0 items-center gap-1 rounded-full border border-border bg-card px-2 py-0.5 text-[11px]">
                <Icon className="size-3 text-fg-subtle" />
                <span className="text-foreground">{es.label}</span>
                <button
                  type="button"
                  aria-label={`Remove ${es.label}`}
                  onClick={() => updateWs({ extraServices: ws.extraServices.filter((s) => s.id !== es.id) })}
                  className="ml-0.5 text-fg-subtle transition-colors duration-200 hover:text-error"
                >
                  <X className="size-2.5" />
                </button>
              </div>
            );
          })}
          <button
            type="button"
            onClick={() => updateWs({ extraServices: [] })}
            className="ml-1 shrink-0 text-[11px] text-fg-subtle transition-colors duration-200 hover:text-error"
          >
            Clear all
          </button>
        </div>
      )}

      {/* ── ReactFlow Canvas ── */}
      <div
        ref={canvasRef}
        className="relative flex-1 min-h-0"
        role="region"
        aria-label={inServices ? "Service map" : inVpc ? "Live infrastructure" : "Architecture draft"}
        aria-describedby="topology-keys"
        onKeyDownCapture={onCanvasKeyDown}
      >
        <p id="topology-keys" className="sr-only">
          Tab to a resource, then use the arrow keys to move between resources, Enter to open one and Escape to clear the
          selection.{inVpc ? " The List view shows the same infrastructure as text." : ""}
        </p>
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
          {inVpc && liveAs === "list" ? (
            <TopologyOutline items={graphOutline(vpcGraph.nodes, vpcGraph.edges)} onOpen={openNode} />
          ) : (
          <ReactFlow
            key={`${inServices ? "services" : inVpc ? `vpc-${effectiveVpcAccountId}` : effectiveActiveId}-${orientation}`}
            nodes={inServices ? serviceGraph.nodes : inVpc ? vpcNodesShown : nodes}
            edges={inServices ? serviceGraph.edges : inVpc ? vpcEdgesShown : edges}
            nodeTypes={nodeTypes}
            onNodeClick={onNodeClick}
            onConnect={handleConnect}
            onPaneClick={() => setSelectedNodeId(null)}
            onInit={(instance) => {
              flowRef.current = instance;
            }}
            // Past a few hundred nodes the DOM is the cost; draw only what is on screen.
            onlyRenderVisibleElements={inVpc && vpcGraph.nodes.length > 150}
            fitView
            fitViewOptions={{ padding: 0.25 }}
            minZoom={0.2}
            maxZoom={2}
            proOptions={{ hideAttribution: true }}
            style={{ background: "var(--card)" }}
          >
            <Background variant={BackgroundVariant.Dots} gap={24} size={1} color="var(--border-strong)" />
            <Controls className={FLOW_CONTROLS_CLASS} />
            {inVpc && vpcGraph.nodes.length > 40 && (
              <MiniMap
                pannable
                zoomable
                className="!rounded-md !border !border-border !bg-card"
                maskColor="color-mix(in oklch, var(--background) 70%, transparent)"
                nodeColor={(n) => (isProblem(n) ? "var(--warn)" : "var(--border-strong)")}
              />
            )}
          </ReactFlow>
          )}
          {inVpc && liveAs === "map" && blast && selectedNodeId && (
            <BlastSummary
              selected={vpcGraph.nodes.find((n) => n.id === selectedNodeId)}
              nodes={vpcGraph.nodes}
              affected={blast.affected}
              dependsOn={blast.dependsOn}
            />
          )}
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

