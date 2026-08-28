"use client";

// Live provider inventory — resources per connected cloud account, with
// per-resource CloudWatch sparks where the provider exposes them.

import { useState } from "react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import {
  Activity,
  AlertTriangle,
  ChevronDown,
  ChevronRight,
  Database,
  GitFork,
  Globe,
  HardDrive,
  Layers,
  Loader2,
  Network,
  Server,
  Zap,
} from "lucide-react";
import {
  useCloudAccounts,
  useCloudMetrics,
  useCloudResources,
} from "@/hooks/api/useCloudAccounts";
import type { CloudAccount, CloudResource } from "@/lib/api/endpoints/cloud-accounts";
import { AccountPicker, MiniChart, NoCloudAccounts } from "@/components/cloud/shared";

// ── Resources + metrics ──

export const RES_META: Record<string, { icon: React.ElementType; color: string; bg: string }> = {
  compute: { icon: Server, color: "text-sky-400", bg: "bg-sky-500/10" },
  database: { icon: Database, color: "text-emerald-400", bg: "bg-emerald-500/10" },
  storage: { icon: HardDrive, color: "text-amber-400", bg: "bg-amber-500/10" },
  loadbalancer: { icon: GitFork, color: "text-blue-400", bg: "bg-blue-500/10" },
  network: { icon: Network, color: "text-blue-400", bg: "bg-blue-500/10" },
  cdn: { icon: Globe, color: "text-purple-400", bg: "bg-purple-500/10" },
  serverless: { icon: Zap, color: "text-yellow-400", bg: "bg-yellow-500/10" },
  other: { icon: Layers, color: "text-muted-foreground", bg: "bg-muted/40" },
};

/** AWS-only CloudWatch spark (EC2 avg CPU, last 6h). */
export function AwsMetricSpark({ accountId }: { accountId: string }) {
  const m = useCloudMetrics(accountId, { namespace: "AWS/EC2", metric: "CPUUtilization", stat: "Average", range: "6h" });
  if (m.isLoading) {
    return <div className="h-[60px] flex items-center justify-center text-muted-foreground"><Loader2 className="h-4 w-4 animate-spin" /></div>;
  }
  if (m.isError || !m.data || m.data.points.length === 0) return null;
  const chartData = m.data.points.map((p) => ({ t: p.t.slice(11, 16), v: Math.round(p.value) }));
  return (
    <div className="rounded-lg border border-border/60 bg-muted/20 p-2">
      <div className="flex items-center gap-1 text-[10px] text-muted-foreground font-semibold uppercase tracking-wider mb-1">
        <Activity className="h-3 w-3" /> EC2 CPU · avg · 6h
      </div>
      <MiniChart data={chartData} color="#38bdf8" />
    </div>
  );
}

// ── Resource metadata + per-resource CloudWatch metrics ──

export function fmtBytes(n: number): string {
  if (!isFinite(n) || n <= 0) return "0 B";
  const u = ["B", "KB", "MB", "GB", "TB", "PB"];
  const i = Math.min(u.length - 1, Math.floor(Math.log(n) / Math.log(1024)));
  return `${(n / Math.pow(1024, i)).toFixed(i ? 1 : 0)} ${u[i]}`;
}

/** metadata.service → curated fields to surface (in order). */
const META_FIELDS: Record<string, string[]> = {
  ec2: ["instanceType", "privateIp", "publicIp", "vpcId", "subnetId", "availabilityZone"],
  vpc: ["cidr", "isDefault"],
  subnet: ["vpcId", "cidr", "az"],
  security_group: ["vpcId", "ingress", "egress"],
  nat_gateway: ["vpcId", "subnetId"],
  vpn_connection: ["customerGatewayId", "vpnGatewayId", "category"],
  elbv2: ["lbType", "scheme", "vpcId", "dnsName"],
  elbv2_listener: ["protocol", "port", "sslPolicy"],
  elbv2_rule: ["priority", "isDefault"],
  elbv2_target_group: ["protocol", "port"],
  rds: ["engine", "engineVersion", "instanceClass", "allocatedStorageGb", "multiAz"],
  s3: ["region", "versioning", "encryption", "sizeBytes", "objectCount"],
  lambda: ["runtime", "memoryMb", "timeoutSec"],
  elasticache: ["engine", "nodeType", "numNodes"],
  dynamodb: ["itemCount", "sizeBytes", "billingMode"],
  eks: ["version", "nodeCount", "podCount"],
  cloudfront: ["domainName", "priceClass", "enabled"],
  autoscaling: ["desiredCapacity", "minSize", "maxSize", "currentCapacity"],
  // DigitalOcean
  droplet: ["size", "vcpus", "memoryMb", "privateIp", "publicIp", "vpcId"],
  database: ["engine", "version", "size", "nodeCount", "vpcId"],
  load_balancer: ["lbType", "algorithm", "ip", "vpcId"],
  kubernetes: ["version", "endpoint", "clusterSubnet", "vpcId"],
};

const BYTE_FIELDS = new Set(["sizeBytes", "allocatedStorageGb"]);

export function pickMeta(r: CloudResource): Array<{ label: string; value: string }> {
  const md = (r.metadata ?? {}) as Record<string, unknown>;
  const svc = typeof md.service === "string" ? md.service : "";
  const fields = META_FIELDS[svc] ?? [];
  const out: Array<{ label: string; value: string }> = [];
  for (const f of fields) {
    const v = md[f];
    if (v === undefined || v === null || v === "") continue;
    let value: string;
    if (f === "sizeBytes") value = fmtBytes(Number(v));
    else if (f === "allocatedStorageGb") value = `${v} GB`;
    else if (typeof v === "boolean") value = v ? "yes" : "no";
    else value = String(v);
    out.push({ label: f.replace(/([A-Z])/g, " $1").replace(/^./, (c) => c.toUpperCase()), value });
  }
  return out;
}

export type MetricSpec = {
  namespace: string;
  metric: string;
  stat: "Average" | "Sum" | "Minimum" | "Maximum" | "SampleCount";
  dimensionName: string;
  label: string;
  color: string;
  bytes?: boolean;
};

/** Which CloudWatch metrics to spark for a given AWS resource (dimensionValue = r.id). */
export function resourceMetrics(r: CloudResource): MetricSpec[] {
  const svc = (r.metadata as Record<string, unknown> | undefined)?.service;
  if (r.type === "compute" && svc === "ec2") {
    return [
      { namespace: "AWS/EC2", metric: "CPUUtilization", stat: "Average", dimensionName: "InstanceId", label: "CPU %", color: "#38bdf8" },
      { namespace: "AWS/EC2", metric: "NetworkIn", stat: "Sum", dimensionName: "InstanceId", label: "Net In", color: "#a78bfa", bytes: true },
      { namespace: "AWS/EC2", metric: "NetworkOut", stat: "Sum", dimensionName: "InstanceId", label: "Net Out", color: "#34d399", bytes: true },
    ];
  }
  if (svc === "nat_gateway") {
    return [
      { namespace: "AWS/NATGateway", metric: "BytesOutToDestination", stat: "Sum", dimensionName: "NatGatewayId", label: "Bytes Out", color: "#38bdf8", bytes: true },
      { namespace: "AWS/NATGateway", metric: "ActiveConnectionCount", stat: "Maximum", dimensionName: "NatGatewayId", label: "Active Conn", color: "#a78bfa" },
    ];
  }
  if (r.type === "database" && svc === "rds") {
    return [
      { namespace: "AWS/RDS", metric: "CPUUtilization", stat: "Average", dimensionName: "DBInstanceIdentifier", label: "CPU %", color: "#38bdf8" },
      { namespace: "AWS/RDS", metric: "DatabaseConnections", stat: "Average", dimensionName: "DBInstanceIdentifier", label: "Conns", color: "#34d399" },
    ];
  }
  return [];
}

/** One CloudWatch metric → 6h sparkline (AWS accounts only). */
export function ResourceMetricSpark({ accountId, resourceId, spec }: { accountId: string; resourceId: string; spec: MetricSpec }) {
  const m = useCloudMetrics(accountId, {
    namespace: spec.namespace,
    metric: spec.metric,
    stat: spec.stat,
    dimensionName: spec.dimensionName,
    dimensionValue: resourceId,
    range: "6h",
  });
  const points = m.data?.points ?? [];
  const last = points[points.length - 1]?.value;
  const chartData = points.map((p) => ({ t: p.t.slice(11, 16), v: Math.round(p.value) }));
  return (
    <div className="rounded-md border border-border/50 bg-muted/20 p-1.5">
      <div className="flex items-center justify-between text-[9px] text-muted-foreground uppercase tracking-wider mb-0.5">
        <span className="flex items-center gap-1"><Activity className="h-2.5 w-2.5" /> {spec.label}</span>
        {last !== undefined && <span className="text-foreground font-semibold">{spec.bytes ? fmtBytes(last) : Math.round(last)}</span>}
      </div>
      {m.isLoading ? (
        <div className="h-[40px] flex items-center justify-center"><Loader2 className="h-3 w-3 animate-spin text-muted-foreground" /></div>
      ) : chartData.length === 0 ? (
        <div className="h-[40px] flex items-center justify-center text-[9px] text-muted-foreground">no data</div>
      ) : (
        <MiniChart data={chartData} color={spec.color} />
      )}
    </div>
  );
}

export const OK_STATUS = new Set(["running", "available", "active", "in-use"]);

/** Expandable resource row — reveals curated metadata + CloudWatch sparklines. */
export function ResourceItem({ accountId, provider, resource, bg }: { accountId: string; provider: string; resource: CloudResource; bg: string }) {
  const [open, setOpen] = useState(false);
  const metrics = provider === "aws" ? resourceMetrics(resource) : [];
  const meta = pickMeta(resource);
  const expandable = meta.length > 0 || metrics.length > 0;
  const ok = OK_STATUS.has(resource.status);
  return (
    <div className={cn("rounded-md border border-border/50 overflow-hidden", bg)}>
      <button
        disabled={!expandable}
        onClick={() => setOpen((o) => !o)}
        className={cn("w-full flex items-center justify-between gap-2 px-2.5 py-1.5 text-xs text-left", expandable && "hover:bg-muted/30 transition-colors")}
      >
        <div className="flex items-center gap-1.5 min-w-0">
          {expandable && (open ? <ChevronDown className="h-3 w-3 shrink-0 text-muted-foreground" /> : <ChevronRight className="h-3 w-3 shrink-0 text-muted-foreground" />)}
          <div className="min-w-0">
            <div className="font-medium text-foreground truncate">{resource.name || resource.id}</div>
            <div className="text-[10px] text-muted-foreground">{resource.region ?? "—"}</div>
          </div>
        </div>
        <Badge variant="outline" className={cn("text-[9px] shrink-0", ok ? "border-emerald-500/50 text-emerald-400" : "border-border text-muted-foreground")}>
          {resource.status}
        </Badge>
      </button>
      {open && expandable && (
        <div className="border-t border-border/50 p-2 space-y-2 bg-background/40">
          {meta.length > 0 && (
            <div className="grid grid-cols-2 gap-1">
              {meta.map((m) => (
                <div key={m.label} className="min-w-0">
                  <div className="text-[9px] text-muted-foreground">{m.label}</div>
                  <div className="text-[11px] font-mono text-foreground truncate" title={m.value}>{m.value}</div>
                </div>
              ))}
            </div>
          )}
          {metrics.length > 0 && (
            <div className="grid grid-cols-2 gap-1.5">
              {metrics.map((spec) => (
                <ResourceMetricSpark key={spec.metric} accountId={accountId} resourceId={resource.id} spec={spec} />
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
}

/** Live resources for one connected account, grouped by normalized type. */
export function AccountResourcesView({ account }: { account: CloudAccount }) {
  const res = useCloudResources(account.id);

  if (res.isLoading) {
    return <div className="flex items-center justify-center h-32 text-muted-foreground"><Loader2 className="h-5 w-5 animate-spin" /></div>;
  }
  if (res.isError || !res.data) {
    const msg = res.error instanceof Error ? res.error.message : "Failed to load resources";
    return (
      <div className="rounded-lg border border-amber-500/30 bg-amber-500/5 p-3 space-y-1.5">
        <div className="flex items-center gap-1.5 text-xs text-amber-400 font-semibold">
          <AlertTriangle className="h-3.5 w-3.5" /> Resources unavailable
        </div>
        <div className="text-[11px] text-muted-foreground leading-relaxed">{msg}</div>
        <Button variant="ghost" size="sm" className="h-6 px-2 text-[11px]" onClick={() => res.refetch()}>Retry</Button>
      </div>
    );
  }

  const items = res.data.items;
  const groups = items.reduce<Record<string, CloudResource[]>>((acc, r) => {
    (acc[r.type] ??= []).push(r);
    return acc;
  }, {});

  return (
    <div className="space-y-4">
      {account.provider === "aws" && <AwsMetricSpark accountId={account.id} />}

      {items.length === 0 ? (
        <div className="flex flex-col items-center justify-center h-32 text-muted-foreground">
          <Server className="h-8 w-8 mb-2 opacity-30" />
          <div className="text-xs">No resources discovered</div>
        </div>
      ) : (
        Object.entries(groups).map(([type, rs]) => {
          const meta = RES_META[type] ?? RES_META.other;
          const Icon = meta.icon;
          return (
            <div key={type}>
              <div className="flex items-center gap-1.5 mb-1.5">
                <Icon className={cn("h-3.5 w-3.5", meta.color)} />
                <span className="text-[11px] font-semibold capitalize">{type}</span>
                <span className="text-[10px] text-muted-foreground">({rs.length})</span>
              </div>
              <div className="space-y-1">
                {rs.map((r) => (
                  <ResourceItem key={r.id} accountId={account.id} provider={account.provider} resource={r} bg={meta.bg} />
                ))}
              </div>
            </div>
          );
        })
      )}
    </div>
  );
}

/** Resources right-panel: live provider inventory across all connected accounts. */
export function CloudResourcesPanel({ onConnect }: { onConnect?: () => void }) {
  const { data, isLoading } = useCloudAccounts();
  const accounts = data?.items ?? [];
  const [selId, setSelId] = useState<string>("");
  const selectedId = selId || accounts[0]?.id || "";
  const selected = accounts.find((a) => a.id === selectedId);

  if (isLoading) {
    return <div className="flex items-center justify-center h-40 text-muted-foreground"><Loader2 className="h-5 w-5 animate-spin" /></div>;
  }
  if (accounts.length === 0) {
    return <NoCloudAccounts hint="Connect an account to enumerate its live resources." onConnect={onConnect} />;
  }
  return (
    <div className="p-4 space-y-4">
      <div>
        <div className="text-sm font-semibold">Cloud Resources</div>
        <div className="text-xs text-muted-foreground">Live inventory per connected account</div>
      </div>
      <AccountPicker accounts={accounts} selectedId={selectedId} onSelect={setSelId} />
      {selected && <AccountResourcesView account={selected} />}
    </div>
  );
}
