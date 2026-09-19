"use client";

// PLAN_7 T4 — services we already see, listed above the ones someone registered.
//
// The point of this section is that it is not a form. Every row here exists because
// telemetry arrived carrying a `service.name`; promoting one writes a
// `monitored_services` row on the `telemetry` scrape type, and from that moment the
// SHIPPED observe screens (SLO, panels, dashboards, alerts) render it with no new UI.

import { useMemo, useState } from "react";
import { Radar, Loader2, ScrollText, Activity, Gauge, X } from "lucide-react";

import { toast } from "@/components/api/toast";
import { Frame, Meta, Pill, StatusPill, type Status } from "@/components/ops";
import { Button } from "@/components/ui/button";
import {
  useDetectedServices,
  useForgetDetectedService,
  usePromoteDetectedService,
} from "@/hooks/api/useTelemetry";
import { isApiError } from "@/lib/api";
import type { DetectedService, DetectedSignals } from "@/lib/api/endpoints/telemetry";
import { relativeTime } from "@/lib/infra-format";

/** A signal is "live" while it is fresher than this; older reads as "went quiet". */
const FRESH_MS = 10 * 60_000;

const SIGNALS: Array<{ key: keyof DetectedSignals; label: string; icon: typeof ScrollText }> = [
  { key: "logs", label: "Logs", icon: ScrollText },
  { key: "traces", label: "Traces", icon: Activity },
  { key: "metrics", label: "Metrics", icon: Gauge },
];

function SignalChip({ label, icon: Icon, at }: { label: string; icon: typeof ScrollText; at?: string }) {
  // never-seen and stopped-an-hour-ago are different facts, so they read differently
  const seen = !!at;
  const fresh = seen && Date.now() - Date.parse(at) < FRESH_MS;
  const tone: Status = fresh ? "ok" : seen ? "warn" : "neutral";
  return (
    <StatusPill
      status={tone}
      title={seen ? `Last ${label.toLowerCase()} ${relativeTime(at)}` : `No ${label.toLowerCase()} received`}
      className={tone === "neutral" ? "gap-1 text-fg-subtle" : "gap-1"}
    >
      <Icon className="size-3" />
      {label.toLowerCase()}
    </StatusPill>
  );
}

function DetectedRow({ service }: { service: DetectedService }) {
  const promote = usePromoteDetectedService();
  const forget = useForgetDetectedService();
  const [busy, setBusy] = useState<"promote" | "forget" | null>(null);

  const onPromote = async () => {
    setBusy("promote");
    try {
      await promote.mutateAsync({ id: service.id });
      toast.success(`${service.name} is now monitored`);
    } catch (err) {
      toast.error(isApiError(err) ? err.message : "Could not monitor this service");
    } finally {
      setBusy(null);
    }
  };

  const onForget = async () => {
    setBusy("forget");
    try {
      await forget.mutateAsync(service.id);
    } catch (err) {
      toast.error(isApiError(err) ? err.message : "Could not dismiss this service");
    } finally {
      setBusy(null);
    }
  };

  return (
    <li className="flex min-h-[52px] items-center gap-3 border-b border-border px-1 py-2 last:border-b-0">
      <div className="min-w-0 flex-1">
        <div className="flex items-center gap-2">
          <span className="truncate text-xs text-foreground">{service.name}</span>
          <Pill className="px-2 py-0 text-[11px] capitalize">{service.environment}</Pill>
        </div>
        <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
          {SIGNALS.map((signal) => (
            <SignalChip key={signal.key} label={signal.label} icon={signal.icon} at={service.signals[signal.key]} />
          ))}
          <Meta
            className="ml-1"
            parts={[
              service.nodeCount > 0 ? `${service.nodeCount} host${service.nodeCount === 1 ? "" : "s"}` : null,
              `seen ${relativeTime(service.lastSeenAt)}`,
            ]}
          />
        </div>
      </div>
      <Button size="sm" onClick={onPromote} disabled={busy !== null}>
        {busy === "promote" ? <Loader2 className="size-3.5 animate-spin" /> : null}
        Monitor
      </Button>
      <Button
        variant="ghost"
        size="icon-sm"
        title="Dismiss — it comes back if the service keeps sending"
        onClick={onForget}
        disabled={busy !== null}
      >
        <X className="size-3.5" />
      </Button>
    </li>
  );
}

/**
 * Renders nothing when there is nothing to promote. An empty "Detected" card on
 * every workspace that has not installed an agent yet is noise, not onboarding.
 */
export function DetectedServices() {
  const q = useDetectedServices({ status: "unmonitored" });
  const [expanded, setExpanded] = useState(false);

  const items = useMemo(() => q.data?.items ?? [], [q.data]);
  if (items.length === 0) return null;
  const shown = expanded ? items : items.slice(0, 5);

  return (
    <Frame
      crumbs={["observability", "detected services"]}
      right={
        <>
          <Meta parts={[`${items.length} unmonitored`]} />
          {items.length > shown.length || expanded ? (
            <Button variant="ghost" size="xs" onClick={() => setExpanded((v) => !v)}>
              {expanded ? "Show less" : `Show all ${items.length}`}
            </Button>
          ) : null}
        </>
      }
    >
      <div className="flex items-start gap-2">
        <Radar className="mt-0.5 size-4 shrink-0 text-fg-subtle" />
        <p className="text-[13px] text-muted-foreground">
          Found in your own telemetry and not monitored yet. One click adds SLO tracking,
          panels and alerting — nothing to configure.
        </p>
      </div>
      <ul className="-mx-1">
        {shown.map((service) => (
          <DetectedRow key={service.id} service={service} />
        ))}
      </ul>
    </Frame>
  );
}
