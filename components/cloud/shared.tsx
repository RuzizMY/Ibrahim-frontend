"use client";

// Shared cloud-account primitives used by /cloud, /cost and /topology.
// Extracted from the old monolithic /architecture page.

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { Cloud, Plus } from "lucide-react";
import {
  AreaChart,
  Area,
  XAxis,
  YAxis,
  Tooltip,
  ResponsiveContainer,
} from "recharts";
import type {
  CloudAccount,
  CloudAccountProvider,
} from "@/lib/api/endpoints/cloud-accounts";

// ─── Provider registry ────────────────────────────────────────────────────────

export type CloudField = { key: string; label: string; placeholder?: string; optional?: boolean; textarea?: boolean };
export type CloudProviderSpec = {
  key: CloudAccountProvider;
  label: string;
  badge: string;
  config: CloudField[];
  secrets: CloudField[];
};

export const CLOUD_PROVIDERS: CloudProviderSpec[] = [
  {
    key: "aws",
    label: "AWS",
    badge: "border-amber-500/50 text-amber-400 bg-amber-500/10",
    config: [{ key: "region", label: "Default Region", placeholder: "us-east-1" }],
    secrets: [
      { key: "accessKeyId", label: "Access Key ID", placeholder: "AKIA…" },
      { key: "secretAccessKey", label: "Secret Access Key" },
      { key: "sessionToken", label: "Session Token", optional: true },
    ],
  },
  {
    key: "gcp",
    label: "Google Cloud",
    badge: "border-sky-500/50 text-sky-400 bg-sky-500/10",
    config: [{ key: "projectId", label: "Project ID", placeholder: "my-project-123" }],
    secrets: [{ key: "serviceAccountJson", label: "Service Account JSON", placeholder: '{ "type": "service_account", … }', textarea: true }],
  },
  {
    key: "azure",
    label: "Azure",
    badge: "border-blue-500/50 text-blue-400 bg-blue-500/10",
    config: [{ key: "subscriptionId", label: "Subscription ID", placeholder: "0000-0000-…" }],
    secrets: [
      { key: "tenantId", label: "Tenant ID" },
      { key: "clientId", label: "Client ID" },
      { key: "clientSecret", label: "Client Secret" },
    ],
  },
  {
    key: "digitalocean",
    label: "DigitalOcean",
    badge: "border-cyan-500/50 text-cyan-400 bg-cyan-500/10",
    config: [],
    secrets: [{ key: "token", label: "API Token", placeholder: "dop_v1_…" }],
  },
  {
    key: "linode",
    label: "Linode",
    badge: "border-green-500/50 text-green-400 bg-green-500/10",
    config: [],
    secrets: [{ key: "token", label: "API Token" }],
  },
  {
    key: "cloudflare",
    label: "Cloudflare",
    badge: "border-orange-500/50 text-orange-400 bg-orange-500/10",
    config: [{ key: "accountId", label: "Account ID" }],
    secrets: [{ key: "apiToken", label: "API Token" }],
  },
];

export const CLOUD_STATUS_DOT: Record<string, string> = {
  connected: "bg-emerald-500",
  error: "bg-destructive",
  unknown: "bg-amber-500",
};


// ─── Primitives ───────────────────────────────────────────────────────────────

export function MiniChart({ data, color }: { data: { t: string; v: number }[]; color: string }) {
  return (
    <ResponsiveContainer width="100%" height={60}>
      <AreaChart data={data} margin={{ top: 2, right: 2, left: -20, bottom: 0 }}>
        <defs>
          <linearGradient id={`grad-${color.replace(/[^a-z0-9]/gi, "")}`} x1="0" y1="0" x2="0" y2="1">
            <stop offset="5%" stopColor={color} stopOpacity={0.3} />
            <stop offset="95%" stopColor={color} stopOpacity={0} />
          </linearGradient>
        </defs>
        <XAxis dataKey="t" hide />
        <YAxis hide domain={[0, 100]} />
        <Tooltip
          contentStyle={{ backgroundColor: "var(--card)", borderColor: "var(--border)", fontSize: 10, borderRadius: 6 }}
          itemStyle={{ color: "var(--foreground)" }}
          labelStyle={{ color: "var(--muted-foreground)" }}
        />
        <Area type="monotone" dataKey="v" stroke={color} strokeWidth={1.5} fill={`url(#grad-${color.replace(/[^a-z0-9]/gi, "")})`} dot={false} />
      </AreaChart>
    </ResponsiveContainer>
  );
}


export function fmtMoney(n: number, currency = "USD") {
  try {
    return new Intl.NumberFormat("en-US", { style: "currency", currency }).format(n);
  } catch {
    return `${currency} ${n.toFixed(2)}`;
  }
}


/** Provider chip row — pick which connected account to inspect. */
export function AccountPicker({
  accounts,
  selectedId,
  onSelect,
}: {
  accounts: CloudAccount[];
  selectedId: string;
  onSelect: (id: string) => void;
}) {
  return (
    <div className="flex flex-wrap gap-1.5">
      {accounts.map((a) => {
        const spec = CLOUD_PROVIDERS.find((p) => p.key === a.provider);
        const active = a.id === selectedId;
        return (
          <button
            key={a.id}
            onClick={() => onSelect(a.id)}
            className={cn(
              "flex items-center gap-1.5 px-2 py-1 rounded-md text-[11px] font-medium border transition-colors",
              active
                ? "bg-primary/10 text-primary border-primary/30"
                : "border-border/60 text-muted-foreground hover:text-foreground hover:bg-muted/50",
            )}
          >
            <span className={cn("h-1.5 w-1.5 rounded-full", CLOUD_STATUS_DOT[a.status] ?? "bg-amber-500")} />
            <span className="truncate max-w-[120px]">{a.name}</span>
            <Badge className={cn("text-[9px] border px-1 py-0", spec?.badge)}>{spec?.label ?? a.provider}</Badge>
          </button>
        );
      })}
    </div>
  );
}

export function NoCloudAccounts({ hint, onConnect }: { hint: string; onConnect?: () => void }) {
  return (
    <div className="p-4">
      <div className="flex flex-col items-center justify-center h-48 text-center text-muted-foreground">
        <Cloud className="h-9 w-9 mb-3 opacity-30" />
        <div className="text-sm font-medium text-foreground">No cloud account connected</div>
        <div className="text-[11px] mt-1 max-w-[220px] leading-relaxed">{hint}</div>
        {onConnect && (
          <Button size="sm" className="mt-3 h-7 gap-1.5 text-xs" onClick={onConnect}>
            <Plus className="h-3.5 w-3.5" /> Connect cloud account
          </Button>
        )}
      </div>
    </div>
  );
}
