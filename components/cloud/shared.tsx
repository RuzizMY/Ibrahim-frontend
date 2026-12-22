"use client";

// Shared cloud-account primitives used by /cloud, /cost and /topology.
// Extracted from the old monolithic /architecture page.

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
import { areaStops, chartLine, chartTooltip } from "@/lib/chart-theme";
import { EmptyState } from "@/components/ops";
import {
  isInfraProvider,
  type CloudAccount,
  type CloudAccountProvider,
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

/**
 * A provider is not a state, so its tag is neutral (STYLING.md §2.2) — the
 * `badge` field stays so callers keep one place to read it from.
 */
const PROVIDER_TAG = "border-border bg-elev-2 text-muted-foreground";

export const CLOUD_PROVIDERS: CloudProviderSpec[] = [
  {
    key: "aws",
    label: "AWS",
    badge: PROVIDER_TAG,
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
    badge: PROVIDER_TAG,
    config: [{ key: "projectId", label: "Project ID", placeholder: "my-project-123" }],
    secrets: [{ key: "serviceAccountJson", label: "Service Account JSON", placeholder: '{ "type": "service_account", … }', textarea: true }],
  },
  {
    key: "azure",
    label: "Azure",
    badge: PROVIDER_TAG,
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
    badge: PROVIDER_TAG,
    config: [],
    secrets: [{ key: "token", label: "API Token", placeholder: "dop_v1_…" }],
  },
  {
    key: "linode",
    label: "Linode",
    badge: PROVIDER_TAG,
    config: [],
    secrets: [{ key: "token", label: "API Token" }],
  },
  // docs/BARE_HOST.md C2 — inventory only here (ping + servers + firewalls; no cost API)
  {
    key: "hetzner",
    label: "Hetzner",
    badge: PROVIDER_TAG,
    config: [],
    secrets: [{ key: "token", label: "API Token (one project)" }],
  },
  {
    key: "vultr",
    label: "Vultr",
    badge: PROVIDER_TAG,
    config: [],
    secrets: [{ key: "token", label: "API Key" }],
  },
  {
    key: "cloudflare",
    label: "Cloudflare",
    badge: PROVIDER_TAG,
    config: [{ key: "accountId", label: "Account ID" }],
    secrets: [{ key: "apiToken", label: "API Token" }],
  },
];

/** The providers `/cloud` is about — everything but the edge (Cloudflare has its own section). */
export const INFRA_CLOUD_PROVIDERS = CLOUD_PROVIDERS.filter((p) => isInfraProvider(p.key));

export const CLOUD_STATUS_DOT: Record<string, string> = {
  connected: "bg-ok",
  error: "bg-error",
  unknown: "bg-warn",
};


// ─── Primitives ───────────────────────────────────────────────────────────────

export function MiniChart({ data, color }: { data: { t: string; v: number }[]; color: string }) {
  const gradId = `grad-${color.replace(/[^a-z0-9]/gi, "")}`;
  return (
    <ResponsiveContainer width="100%" height={60}>
      <AreaChart data={data} margin={{ top: 2, right: 2, left: -20, bottom: 0 }}>
        <defs>
          <linearGradient id={gradId} x1="0" y1="0" x2="0" y2="1">
            {areaStops(color).map((s) => (
              <stop key={s.offset} offset={s.offset} stopColor={s.color} stopOpacity={s.opacity} />
            ))}
          </linearGradient>
        </defs>
        <XAxis dataKey="t" hide />
        <YAxis hide domain={[0, 100]} />
        <Tooltip {...chartTooltip} />
        <Area type="monotone" dataKey="v" stroke={color} {...chartLine} fill={`url(#${gradId})`} />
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
            type="button"
            aria-pressed={active}
            onClick={() => onSelect(a.id)}
            className={cn(
              "inline-flex items-center gap-1.5 rounded-md px-2 py-1 text-xs transition-colors duration-200",
              active ? "bg-elev-3 text-foreground" : "text-fg-subtle hover:text-foreground",
            )}
          >
            <span className={cn("size-1.5 shrink-0 rounded-full", CLOUD_STATUS_DOT[a.status] ?? "bg-warn")} />
            <span className="max-w-[120px] truncate">{a.name}</span>
            <span className="text-[11px] text-fg-subtle">{spec?.label ?? a.provider}</span>
          </button>
        );
      })}
    </div>
  );
}

export function NoCloudAccounts({ hint, onConnect }: { hint: string; onConnect?: () => void }) {
  return (
    <EmptyState
      icon={<Cloud />}
      title="No cloud account connected"
      description={hint}
      action={
        onConnect && (
          <Button size="sm" onClick={onConnect}>
            <Plus className="size-3.5" /> Connect cloud account
          </Button>
        )
      }
    />
  );
}
