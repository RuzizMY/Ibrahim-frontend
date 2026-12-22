// A monitored service's state in one word and one tone — shared by the service
// page and its topbar switcher, so the two never disagree.
import type { Status } from "@/components/ops";

export type ServiceStatus = "healthy" | "degraded" | "critical";

export function normalizeServiceStatus(s: string | undefined): ServiceStatus {
  const v = (s ?? "").toLowerCase();
  if (["crit", "down", "error", "unhealthy", "fail"].some((k) => v.includes(k))) return "critical";
  if (["degrad", "warn"].some((k) => v.includes(k))) return "degraded";
  return "healthy";
}

export const SERVICE_STATUS: Record<ServiceStatus, { label: string; tone: Status }> = {
  healthy: { label: "healthy", tone: "ok" },
  degraded: { label: "degraded", tone: "warn" },
  critical: { label: "critical", tone: "error" },
};
