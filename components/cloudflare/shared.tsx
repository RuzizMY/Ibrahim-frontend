"use client";

// Shared Cloudflare primitives (CLOUDFLARE.md C0) — used by the Settings tab,
// the /cloudflare page and, from C5, the app domains strip.

import type { ReactNode } from "react";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent } from "@/components/ui/card";
import { useCloudflareCapabilities } from "@/hooks/api/useCloudflare";
import { cn } from "@/lib/utils";
import { AlertCircle, Ban, Check, HelpCircle } from "lucide-react";
import type {
  CapabilityKey,
  CapabilityProbe,
  CfZone,
  ProbeState,
} from "@/lib/api/endpoints/cloudflare";

/** Cloudflare orange — the one accent for every Cloudflare surface. */
export const CF_ACCENT = "#F6821F";
export const CF_ACCENT_DIM = "rgba(246,130,31,0.12)";

export function CloudflareMark({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 32 32" fill="none" className={cn("h-6 w-6", className)} aria-hidden>
      <path
        d="M21.7 21.5c.3-1 .2-1.9-.3-2.6-.4-.6-1.2-1-2.1-1l-8.6-.1a.2.2 0 0 1-.1-.3l.2-.2 8.7-.1c1-.1 2.1-.9 2.5-1.9l.5-1.3a.3.3 0 0 1 0-.2 5.7 5.7 0 0 0-11-.6 2.6 2.6 0 0 0-4.1 2.6 3.7 3.7 0 0 0-3.6 3.7l0 .6a.2.2 0 0 0 .2.2h15.6a.2.2 0 0 1 .2.3l-.1.5z"
        fill={CF_ACCENT}
      />
      <path
        d="M24.4 13.5h-.3a.1.1 0 0 0-.1.1l-.3 1.2c-.3 1-.2 1.9.3 2.6.4.6 1.2 1 2.1 1l1.8.1a.2.2 0 0 1 .1.3l-.1.2c-.4 1-1.5 1.8-2.5 1.8h-2.7a.2.2 0 0 0-.2.2 6 6 0 0 1-.2.7.1.1 0 0 0 .1.2h4.6a3.3 3.3 0 0 0 3.2-2.4 3.3 3.3 0 0 0-2-4.1c-.5-.2-1.1-.3-1.7-.3z"
        fill={CF_ACCENT}
        opacity="0.55"
      />
    </svg>
  );
}

// ─── Capability rendering ────────────────────────────────────────────────────

/**
 * The four probe states, spelled out. `unknown` is not a failure — Cloudflare
 * cannot be asked what a scoped token may do, so anything we have not measured
 * (writes, and capabilities whose phase has not shipped) says so honestly rather
 * than guessing green.
 */
export const PROBE_STATE_META: Record<
  ProbeState,
  { label: string; cls: string; icon: typeof Check }
> = {
  ok: { label: "Allowed", cls: "border-emerald-500 text-emerald-500", icon: Check },
  denied: { label: "Not permitted", cls: "border-destructive text-destructive", icon: Ban },
  error: { label: "Failed", cls: "border-amber-500 text-amber-500", icon: AlertCircle },
  unknown: { label: "Not checked", cls: "border-border/60 text-muted-foreground", icon: HelpCircle },
};

export function ProbeBadge({ state }: { state: ProbeState }) {
  const meta = PROBE_STATE_META[state];
  const Icon = meta.icon;
  return (
    <Badge variant="outline" className={cn("gap-1 text-[10px]", meta.cls)}>
      <Icon className="h-3 w-3" />
      {meta.label}
    </Badge>
  );
}

/** Display order for the checklist — measured capabilities first. */
export const CAPABILITY_ORDER: CapabilityKey[] = [
  "account",
  "zones",
  "dns",
  "zoneSettings",
  "firewall",
  "cachePurge",
  "analytics",
  "logs",
  "healthChecks",
];

/** Which phase turns each capability on, so "Not checked" reads as a roadmap. */
export const CAPABILITY_PHASE: Record<CapabilityKey, string> = {
  account: "C0",
  zones: "C0",
  dns: "C1",
  zoneSettings: "C2",
  firewall: "C4",
  cachePurge: "C2",
  analytics: "C3",
  logs: "C7",
  healthChecks: "C6",
};

export function CapabilityRow({ probe }: { probe: CapabilityProbe }) {
  return (
    <div className="flex items-start justify-between gap-4 py-2.5 border-b border-border/40 last:border-0">
      <div className="min-w-0">
        <p className="text-sm">{probe.label}</p>
        {probe.state === "denied" && (
          <p className="text-[11px] text-muted-foreground mt-0.5">
            Add <span className="font-mono text-foreground">{probe.permission}</span> to the API token.
          </p>
        )}
        {probe.state === "error" && probe.message && (
          <p className="text-[11px] text-amber-500/90 mt-0.5 line-clamp-2">{probe.message}</p>
        )}
      </div>
      <ProbeBadge state={probe.state} />
    </div>
  );
}

// ─── Zone rendering ──────────────────────────────────────────────────────────

export function ZoneStatusBadge({ zone }: { zone: CfZone }) {
  if (zone.paused) {
    return (
      <Badge variant="outline" className="border-amber-500 text-amber-500">
        paused
      </Badge>
    );
  }
  const cls =
    zone.status === "active"
      ? "border-emerald-500 text-emerald-500"
      : zone.status === "pending" || zone.status === "initializing"
        ? "border-amber-500 text-amber-500"
        : "border-destructive text-destructive";
  return (
    <Badge variant="outline" className={cls}>
      {zone.status}
    </Badge>
  );
}

export function PlanBadge({ plan }: { plan: string }) {
  return (
    <Badge variant="outline" className="border-border/60 text-muted-foreground capitalize">
      {plan.replace(/\s*website\s*$/i, "")}
    </Badge>
  );
}

// ─── Capability gating ───────────────────────────────────────────────────────

/**
 * Wrap a surface whose token permission is measurable (C3 analytics, C4 firewall).
 *
 * Only `denied` blocks: a probe that itself failed, or has not run, must not hide
 * a feature that may work — the read underneath will report its own error, which
 * is the more accurate message. The probe is the same query the zone page already
 * runs, so this costs nothing extra.
 */
export function CapabilityGate({
  accountId,
  zoneId,
  capability,
  children,
}: {
  accountId: string;
  zoneId?: string;
  capability: CapabilityKey;
  children: ReactNode;
}) {
  const caps = useCloudflareCapabilities(accountId, zoneId ? { zoneId } : undefined, !!accountId);
  const probe = caps.data?.probes?.[capability];

  if (probe?.state !== "denied") return <>{children}</>;

  return (
    <Card>
      <CardContent className="flex flex-col items-center gap-2 py-14 text-center">
        <Ban className="h-7 w-7 text-muted-foreground" />
        <p className="text-sm font-medium">{probe.label} is not permitted</p>
        <p className="max-w-sm text-xs text-muted-foreground">
          The stored API token cannot read this. Add{" "}
          <span className="font-mono text-foreground">{probe.permission}</span> to the token in
          Cloudflare, then re-check it in Settings.
        </p>
      </CardContent>
    </Card>
  );
}

// ─── Number formatting ───────────────────────────────────────────────────────
//
// Traffic numbers run from three digits to nine, so every Cloudflare surface
// abbreviates them the same way rather than each panel inventing its own.

export function formatCount(n: number): string {
  if (n < 1000) return String(n);
  if (n < 1_000_000) return `${(n / 1000).toFixed(n < 10_000 ? 1 : 0)}k`;
  if (n < 1_000_000_000) return `${(n / 1_000_000).toFixed(1)}M`;
  return `${(n / 1_000_000_000).toFixed(1)}B`;
}

export function formatBytes(bytes: number): string {
  const units = ["B", "KB", "MB", "GB", "TB"];
  let value = bytes;
  let unit = 0;
  while (value >= 1024 && unit < units.length - 1) {
    value /= 1024;
    unit += 1;
  }
  return `${value.toFixed(value < 10 && unit > 0 ? 1 : 0)} ${units[unit]}`;
}

/** `ratio` is 0–1; null means "no traffic in the window", which is not 0%. */
export function formatRatio(ratio: number | null): string {
  return ratio === null ? "—" : `${(ratio * 100).toFixed(1)}%`;
}

/**
 * Enterprise-only features, named where they are missed. Kept here so every
 * surface that gates on a plan words it the same way.
 */
export const ENTERPRISE_FEATURES = ["Logpush", "Instant Logs", "1-minute analytics", "Bot Management"];

export function isEnterprise(plan: string): boolean {
  return /enterprise/i.test(plan);
}
