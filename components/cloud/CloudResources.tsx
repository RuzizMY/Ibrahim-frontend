"use client";

// Live provider inventory — resources per connected cloud account, with
// per-resource CloudWatch sparks where the provider exposes them.

import { useState } from "react";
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
  useInfraCloudAccounts,
  useCloudMetrics,
  useCloudResources,
} from "@/hooks/api/useCloudAccounts";
import type { CloudAccount, CloudResource } from "@/lib/api/endpoints/cloud-accounts";
import { AccountPicker, MiniChart, NoCloudAccounts } from "@/components/cloud/shared";
import { EmptyState, FilterChips, Notice, StatusDot, StatusPill, statusTone } from "@/components/ops";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";

// ── Resources + metrics ──

/** Resource kind → icon. A kind is not a state, so the icon stays neutral (STYLING.md §2.2). */
export const RES_META: Record<string, { icon: React.ElementType; color: string; bg: string }> = {
  compute: { icon: Server, color: "text-fg-subtle", bg: "bg-elev-2" },
  database: { icon: Database, color: "text-fg-subtle", bg: "bg-elev-2" },
  storage: { icon: HardDrive, color: "text-fg-subtle", bg: "bg-elev-2" },
  loadbalancer: { icon: GitFork, color: "text-fg-subtle", bg: "bg-elev-2" },
  network: { icon: Network, color: "text-fg-subtle", bg: "bg-elev-2" },
  cdn: { icon: Globe, color: "text-fg-subtle", bg: "bg-elev-2" },
  serverless: { icon: Zap, color: "text-fg-subtle", bg: "bg-elev-2" },
  other: { icon: Layers, color: "text-fg-subtle", bg: "bg-elev-2" },
};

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
      { namespace: "AWS/EC2", metric: "CPUUtilization", stat: "Average", dimensionName: "InstanceId", label: "CPU %", color: "var(--chart-1)" },
      { namespace: "AWS/EC2", metric: "NetworkIn", stat: "Sum", dimensionName: "InstanceId", label: "Net In", color: "var(--chart-2)", bytes: true },
      { namespace: "AWS/EC2", metric: "NetworkOut", stat: "Sum", dimensionName: "InstanceId", label: "Net Out", color: "var(--chart-3)", bytes: true },
    ];
  }
  if (svc === "nat_gateway") {
    return [
      { namespace: "AWS/NATGateway", metric: "BytesOutToDestination", stat: "Sum", dimensionName: "NatGatewayId", label: "Bytes Out", color: "var(--chart-1)", bytes: true },
      { namespace: "AWS/NATGateway", metric: "ActiveConnectionCount", stat: "Maximum", dimensionName: "NatGatewayId", label: "Active Conn", color: "var(--chart-2)" },
    ];
  }
  if (r.type === "database" && svc === "rds") {
    return [
      { namespace: "AWS/RDS", metric: "CPUUtilization", stat: "Average", dimensionName: "DBInstanceIdentifier", label: "CPU %", color: "var(--chart-1)" },
      { namespace: "AWS/RDS", metric: "DatabaseConnections", stat: "Average", dimensionName: "DBInstanceIdentifier", label: "Conns", color: "var(--chart-3)" },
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
    <div className="rounded-md border border-border bg-elev-2 p-2">
      <div className="mb-0.5 flex items-center justify-between text-[11px] text-fg-subtle">
        <span className="flex items-center gap-1"><Activity className="size-3" /> {spec.label}</span>
        {last !== undefined && <span className="font-medium tabular-nums text-foreground">{spec.bytes ? fmtBytes(last) : Math.round(last)}</span>}
      </div>
      {m.isLoading ? (
        <div className="flex h-[40px] items-center justify-center"><Loader2 className="size-3 animate-spin text-fg-subtle" /></div>
      ) : chartData.length === 0 ? (
        <div className="flex h-[40px] items-center justify-center text-[11px] text-fg-subtle">no data</div>
      ) : (
        <MiniChart data={chartData} color={spec.color} />
      )}
    </div>
  );
}

export const OK_STATUS = new Set(["running", "available", "active", "in-use"]);

/** Problems first, then by name — the rows a reader came for sit at the top. */
function byAttention(a: CloudResource, b: CloudResource): number {
  const pa = OK_STATUS.has(a.status) ? 1 : 0;
  const pb = OK_STATUS.has(b.status) ? 1 : 0;
  return pa - pb || (a.name || a.id).localeCompare(b.name || b.id);
}

const serviceOf = (r: CloudResource) => {
  const svc = (r.metadata as Record<string, unknown> | undefined)?.service;
  return typeof svc === "string" && svc ? svc.replace(/_/g, " ") : r.type;
};

/**
 * Live resources for one connected account as one table: type chips and a
 * "not normal" toggle above, a row per resource (problems first), and the
 * curated metadata + CloudWatch sparks under a row when it is opened.
 */
export function AccountResourcesView({ account }: { account: CloudAccount }) {
  const res = useCloudResources(account.id);
  const [type, setType] = useState<string>("all");
  const [problemsOnly, setProblemsOnly] = useState(false);
  const [openId, setOpenId] = useState<string | null>(null);

  if (res.isLoading) {
    return <div className="flex h-32 items-center justify-center text-fg-subtle"><Loader2 className="size-5 animate-spin" /></div>;
  }
  if (res.isError || !res.data) {
    const msg = res.error instanceof Error ? res.error.message : "Failed to load resources";
    return (
      <Notice tone="warn" icon={<AlertTriangle />}>
        <span className="font-medium">Resources unavailable.</span> <span className="text-muted-foreground">{msg}</span>
        <Button variant="ghost" size="sm" className="ml-1 h-6 px-2 text-xs" onClick={() => res.refetch()}>
          Retry
        </Button>
      </Notice>
    );
  }

  const items = res.data.items;
  if (items.length === 0) {
    return <EmptyState icon={<Server />} title="No resources discovered" className="py-10" />;
  }

  const counts = items.reduce<Record<string, number>>((acc, r) => {
    acc[r.type] = (acc[r.type] ?? 0) + 1;
    return acc;
  }, {});
  const problems = items.filter((r) => !OK_STATUS.has(r.status)).length;
  const typeOptions = [
    { value: "all", label: "All", count: items.length },
    ...Object.entries(counts)
      .sort((x, y) => y[1] - x[1])
      .map(([t, n]) => ({ value: t, label: <span className="capitalize">{t}</span>, count: n })),
  ];
  const rows = items
    .filter((r) => (type === "all" || r.type === type) && (!problemsOnly || !OK_STATUS.has(r.status)))
    .sort(byAttention);

  return (
    <div className="overflow-hidden rounded-lg border border-border bg-card">
      <FilterChips
        options={typeOptions}
        value={type}
        onChange={setType}
        right={
          problems > 0 && (
            <button
              type="button"
              aria-pressed={problemsOnly}
              onClick={() => setProblemsOnly((v) => !v)}
              className={cn(
                "inline-flex h-7 items-center gap-1.5 rounded-md border px-2 text-sm transition-colors",
                problemsOnly
                  ? "border-warn/15 bg-warn/10 text-warn"
                  : "border-transparent text-muted-foreground hover:bg-muted/60 hover:text-foreground",
              )}
            >
              <StatusDot status="warn" />
              Not normal <span className="tabular-nums">{problems}</span>
            </button>
          )
        }
      />
      {rows.length === 0 ? (
        <div className="px-4 py-6 text-sm text-muted-foreground">Nothing matches these filters.</div>
      ) : (
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead className="w-6" />
              <TableHead>Name</TableHead>
              <TableHead>Type</TableHead>
              <TableHead className="hidden md:table-cell">Detail</TableHead>
              <TableHead className="hidden sm:table-cell">Region</TableHead>
              <TableHead className="w-[90px]">Status</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {rows.map((r) => (
              <ResourceRow
                key={r.id}
                accountId={account.id}
                provider={account.provider}
                resource={r}
                open={openId === r.id}
                onToggle={() => setOpenId((cur) => (cur === r.id ? null : r.id))}
              />
            ))}
          </TableBody>
        </Table>
      )}
    </div>
  );
}

function ResourceRow({
  accountId,
  provider,
  resource: r,
  open,
  onToggle,
}: {
  accountId: string;
  provider: string;
  resource: CloudResource;
  open: boolean;
  onToggle: () => void;
}) {
  const metrics = provider === "aws" ? resourceMetrics(r) : [];
  const meta = pickMeta(r);
  const expandable = meta.length > 0 || metrics.length > 0;
  const ok = OK_STATUS.has(r.status);
  const Icon = (RES_META[r.type] ?? RES_META.other!).icon;
  return (
    <>
      <TableRow
        className={cn(expandable && "cursor-pointer", open && "bg-muted/30")}
        onClick={expandable ? onToggle : undefined}
        aria-expanded={expandable ? open : undefined}
      >
        <TableCell className="pr-0 text-fg-subtle">
          {expandable && (open ? <ChevronDown className="size-3.5" /> : <ChevronRight className="size-3.5" />)}
        </TableCell>
        <TableCell className="max-w-[18rem]">
          <div className="truncate font-medium text-foreground">{r.name || r.id}</div>
          {r.name && r.name !== r.id && <div className="truncate text-[11px] text-fg-subtle">{r.id}</div>}
        </TableCell>
        <TableCell>
          <span className="inline-flex items-center gap-1.5 text-muted-foreground">
            <Icon className="size-3.5 text-fg-subtle" />
            {serviceOf(r)}
          </span>
        </TableCell>
        <TableCell className="hidden max-w-[14rem] truncate tabular-nums text-muted-foreground md:table-cell">
          {meta[0]?.value ?? "—"}
        </TableCell>
        <TableCell className="hidden text-muted-foreground sm:table-cell">{r.region ?? "—"}</TableCell>
        <TableCell>
          <StatusPill status={ok ? "ok" : statusTone(r.status)} className="w-[74px] justify-center">
            <span className="truncate">{r.status}</span>
          </StatusPill>
        </TableCell>
      </TableRow>
      {open && expandable && (
        <TableRow className="hover:bg-transparent">
          <TableCell />
          <TableCell colSpan={5} className="space-y-2 pb-3 whitespace-normal">
            {meta.length > 0 && (
              <div className="grid grid-cols-2 gap-x-4 gap-y-1.5 sm:grid-cols-3 lg:grid-cols-4">
                {meta.map((m) => (
                  <div key={m.label} className="min-w-0">
                    <div className="text-[11px] text-fg-subtle">{m.label}</div>
                    <div className="truncate tabular-nums text-xs text-foreground" title={m.value}>{m.value}</div>
                  </div>
                ))}
              </div>
            )}
            {metrics.length > 0 && (
              <div className="grid max-w-3xl grid-cols-2 gap-1.5 lg:grid-cols-3">
                {metrics.map((spec) => (
                  <ResourceMetricSpark key={spec.metric} accountId={accountId} resourceId={r.id} spec={spec} />
                ))}
              </div>
            )}
          </TableCell>
        </TableRow>
      )}
    </>
  );
}

/** Resources right-panel: live provider inventory across all connected accounts. */
export function CloudResourcesPanel({ onConnect }: { onConnect?: () => void }) {
  const { data, isLoading } = useInfraCloudAccounts();
  const accounts = data?.items ?? [];
  const [selId, setSelId] = useState<string>("");
  const selectedId = selId || accounts[0]?.id || "";
  const selected = accounts.find((a) => a.id === selectedId);

  if (isLoading) {
    return <div className="flex h-40 items-center justify-center text-fg-subtle"><Loader2 className="size-5 animate-spin" /></div>;
  }
  if (accounts.length === 0) {
    return <NoCloudAccounts hint="Connect an account to enumerate its live resources." onConnect={onConnect} />;
  }
  return (
    <div className="space-y-4 p-4">
      <div>
        <div className="text-sm font-semibold text-foreground">Cloud resources</div>
        <div className="text-[13px] text-muted-foreground">Live inventory per connected account</div>
      </div>
      <AccountPicker accounts={accounts} selectedId={selectedId} onSelect={setSelId} />
      {selected && <AccountResourcesView account={selected} />}
    </div>
  );
}
