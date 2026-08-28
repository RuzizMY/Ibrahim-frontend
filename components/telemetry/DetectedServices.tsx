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
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import {
  useDetectedServices,
  useForgetDetectedService,
  usePromoteDetectedService,
} from "@/hooks/api/useTelemetry";
import { isApiError } from "@/lib/api";
import type { DetectedService, DetectedSignals } from "@/lib/api/endpoints/telemetry";
import { relativeTime } from "@/lib/infra-format";
import { cn } from "@/lib/utils";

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
  return (
    <span
      title={seen ? `Last ${label.toLowerCase()} ${relativeTime(at)}` : `No ${label.toLowerCase()} received`}
      className={cn(
        "inline-flex items-center gap-1 rounded border px-1.5 py-0.5 text-[11px]",
        fresh
          ? "border-emerald-500/50 text-emerald-500"
          : seen
            ? "border-amber-500/40 text-amber-500"
            : "border-border/60 text-muted-foreground/50",
      )}
    >
      <Icon className="h-3 w-3" />
      {label}
    </span>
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
    <div className="flex items-center gap-3 rounded-md border border-border/60 bg-muted/30 px-3 py-2">
      <div className="min-w-0 flex-1">
        <div className="flex items-center gap-2">
          <span className="truncate text-sm font-medium">{service.name}</span>
          <Badge variant="outline" className="border-border/60 text-[11px] capitalize text-muted-foreground">
            {service.environment}
          </Badge>
        </div>
        <div className="mt-1 flex flex-wrap items-center gap-1.5">
          {SIGNALS.map((signal) => (
            <SignalChip key={signal.key} label={signal.label} icon={signal.icon} at={service.signals[signal.key]} />
          ))}
          <span className="text-[11px] text-muted-foreground/70">
            {service.nodeCount > 0
              ? `${service.nodeCount} host${service.nodeCount === 1 ? "" : "s"} · `
              : ""}
            seen {relativeTime(service.lastSeenAt)}
          </span>
        </div>
      </div>
      <Button size="sm" onClick={onPromote} disabled={busy !== null}>
        {busy === "promote" ? <Loader2 className="mr-2 h-3.5 w-3.5 animate-spin" /> : null}
        Monitor
      </Button>
      <Button
        variant="ghost"
        size="icon"
        title="Dismiss — it comes back if the service keeps sending"
        onClick={onForget}
        disabled={busy !== null}
      >
        <X className="h-4 w-4" />
      </Button>
    </div>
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
    <Card className="border-primary/30">
      <CardHeader className="pb-3">
        <div className="flex items-center justify-between gap-3">
          <div>
            <CardTitle className="flex items-center gap-2 text-base">
              <Radar className="h-4 w-4 text-primary" />
              Detected services
              <Badge variant="outline" className="border-primary/50 text-primary">
                {items.length}
              </Badge>
            </CardTitle>
            <CardDescription>
              Found in your own telemetry and not monitored yet. One click adds SLO tracking,
              panels and alerting — nothing to configure.
            </CardDescription>
          </div>
          {items.length > shown.length || expanded ? (
            <Button variant="outline" size="sm" onClick={() => setExpanded((v) => !v)}>
              {expanded ? "Show less" : `Show all ${items.length}`}
            </Button>
          ) : null}
        </div>
      </CardHeader>
      <CardContent className="space-y-2">
        {shown.map((service) => (
          <DetectedRow key={service.id} service={service} />
        ))}
      </CardContent>
    </Card>
  );
}
