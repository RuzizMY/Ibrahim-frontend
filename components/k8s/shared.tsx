"use client";

// Small pieces every Kubernetes view shares: the status vocabulary, and the two
// formatters (bytes, relative time) that would otherwise be re-hand-rolled in
// each table.

import type { ComponentProps, ReactNode } from "react";
import { AlertTriangle } from "lucide-react";

import { Notice as OpsNotice, StatusPill, type Status } from "@/components/ops";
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

/** Kubernetes status word → one of the kit's state tones. */
export function k8sTone(status: string): Status {
  if (GOOD.has(status)) return "ok";
  if (BAD.has(status)) return "error";
  if (WARN.has(status)) return "warn";
  return "neutral";
}

/**
 * Status chip. Kubernetes reasons are identifiers (`CrashLoopBackOff`), so they
 * render as written. Pass `fixed` in a list so the column lines up — a min width
 * rather than a fixed one, because a reason like `ImagePullBackOff` must not clip.
 */
export function StatusBadge({ status, className, fixed }: { status: string; className?: string; fixed?: boolean }) {
  return (
    <StatusPill
      status={k8sTone(status)}
      title={status}
      className={cn(fixed && "min-w-[74px] justify-center", className)}
    >
      {status}
    </StatusPill>
  );
}

export function ClusterStatusBadge({ status, fixed }: { status: K8sClusterStatus; fixed?: boolean }) {
  return <StatusBadge status={status} fixed={fixed} />;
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
  const tone = want === 0 ? "text-fg-subtle" : ready >= want ? "text-ok" : "text-warn";
  return (
    <span className={cn("tabular-nums", tone)}>
      {ready}/{want}
    </span>
  );
}

/** Active workspace slug — the first crumb of every Kubernetes frame. */
export { useWorkspaceSlug } from "@/lib/auth-store";

/** The ops `Notice`, defaulting to a warning icon — every k8s notice is a caution. */
export function Notice({ icon, ...props }: ComponentProps<typeof OpsNotice>) {
  return <OpsNotice icon={icon ?? <AlertTriangle />} {...props} />;
}

/** Bleeds a table to the Frame's edges, below a hairline. */
export function FrameTable({ className, children }: { className?: string; children: ReactNode }) {
  return <div className={cn("-mx-3 overflow-x-auto border-t border-border sm:-mx-4", className)}>{children}</div>;
}
