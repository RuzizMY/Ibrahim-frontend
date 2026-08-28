"use client";

// Small pieces every Kubernetes view shares: the status vocabulary, and the two
// formatters (bytes, relative time) that would otherwise be re-hand-rolled in
// each table.

import { Badge } from "@/components/ui/badge";
import { cn } from "@/lib/utils";
import type { K8sClusterStatus } from "@/lib/api/endpoints/k8s";

/**
 * Kubernetes object status is free text — the API server invents reasons
 * (`CrashLoopBackOff`, `ImagePullBackOff`, `ContainerCreating`) faster than any
 * enum keeps up. So the mapping is by meaning, with an explicit healthy/unhealthy
 * word list and a neutral fallback rather than a guess.
 */
const GOOD = new Set([
  "Running",
  "Ready",
  "Active",
  "Available",
  "Succeeded",
  "Complete",
  "Bound",
  "Established",
  "connected",
  "Default",
  "Allowed",
  "Present",
  "Normal",
]);

const BAD = new Set([
  "Failed",
  "Error",
  "CrashLoopBackOff",
  "ImagePullBackOff",
  "ErrImagePull",
  "Unavailable",
  "NotReady",
  "Evicted",
  "OOMKilled",
  "Lost",
  "error",
  "Warning",
  "Blocked",
  "NoEndpoints",
]);

const WARN = new Set([
  "Pending",
  "Progressing",
  "ContainerCreating",
  "PodInitializing",
  "Terminating",
  "Suspended",
  "SchedulingDisabled",
  "degraded",
  "Scaled to zero",
  "Inactive",
  "unknown",
  "Unknown",
]);

export function statusTone(status: string): "good" | "warn" | "bad" | "muted" {
  if (GOOD.has(status)) return "good";
  if (BAD.has(status)) return "bad";
  if (WARN.has(status)) return "warn";
  return "muted";
}

const TONE_CLASS: Record<ReturnType<typeof statusTone>, string> = {
  good: "border-emerald-500 text-emerald-500",
  warn: "border-amber-500 text-amber-500",
  bad: "border-destructive text-destructive",
  muted: "border-border/60 text-muted-foreground",
};

export function StatusBadge({ status, className }: { status: string; className?: string }) {
  return (
    <Badge variant="outline" className={cn(TONE_CLASS[statusTone(status)], "font-normal", className)}>
      {status}
    </Badge>
  );
}

export function ClusterStatusBadge({ status }: { status: K8sClusterStatus }) {
  return <StatusBadge status={status} />;
}

export function formatBytes(bytes: number | undefined | null): string {
  if (!bytes || bytes <= 0) return "—";
  const units = ["B", "KiB", "MiB", "GiB", "TiB", "PiB"];
  let value = bytes;
  let unit = 0;
  while (value >= 1024 && unit < units.length - 1) {
    value /= 1024;
    unit += 1;
  }
  return `${value >= 100 ? Math.round(value) : value.toFixed(1)} ${units[unit]}`;
}

export function relTime(iso: string | null | undefined): string {
  if (!iso) return "—";
  const diff = Date.now() - new Date(iso).getTime();
  if (Number.isNaN(diff)) return "—";
  const secs = Math.round(diff / 1000);
  if (secs < 60) return `${Math.max(0, secs)}s`;
  const mins = Math.round(secs / 60);
  if (mins < 60) return `${mins}m`;
  const hrs = Math.round(mins / 60);
  if (hrs < 48) return `${hrs}h`;
  return `${Math.round(hrs / 24)}d`;
}

/** `2/3` style ratio text with a tone — the shape every workload table needs. */
export function ReadyRatio({ ready, want }: { ready: number; want: number }) {
  const tone = want === 0 ? "text-muted-foreground" : ready >= want ? "text-emerald-500" : "text-amber-500";
  return (
    <span className={cn("tabular-nums", tone)}>
      {ready}/{want}
    </span>
  );
}
