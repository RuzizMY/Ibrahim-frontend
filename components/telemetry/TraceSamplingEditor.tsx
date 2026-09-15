"use client";

// DATADOG_IMPLT_2 O3c — tail sampling on this host's OTLP receiver.
//
// Only the host's collector sees a whole trace before it leaves, so this is the one place
// "keep the trace because one span failed or ran slow" can be decided. Written into the same
// desired-state document as the log sources (`otlp.sampling`), so saving renders a new
// config and the host's otelcol restarts once on its next check-in.
//
// Apps sending straight to Ibrahim with a token are sampled on the plane instead —
// Settings → Telemetry → Trace sampling.

import { useState } from "react";
import { Filter, Loader2 } from "lucide-react";

import { toast } from "@/components/api/toast";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { usePutNodeCollectors } from "@/hooks/api/useTelemetry";
import { isApiError } from "@/lib/api";
import type { NodeCollectors, TraceSamplingConfig } from "@/lib/api/endpoints/telemetry";

const DEFAULT: TraceSamplingConfig = { enabled: false, percent: 10, slowMs: null };

export function TraceSamplingEditor({ nodeId, data }: { nodeId: string; data: NodeCollectors }) {
  const put = usePutNodeCollectors(nodeId);
  const current = data.otlp.sampling ?? DEFAULT;
  const [enabled, setEnabled] = useState(current.enabled);
  const [percent, setPercent] = useState(String(current.percent));
  const [slowMs, setSlowMs] = useState(current.slowMs === null ? "" : String(current.slowMs));

  // the receiver is off: there is nothing on this host to sample, and the API refuses it
  if (!data.otlp.enabled) return null;

  const pct = Number(percent);
  const slow = slowMs.trim() === "" ? null : Number(slowMs);
  const pctValid = percent.trim() !== "" && Number.isFinite(pct) && pct >= 0 && pct <= 100;
  const slowValid = slow === null || (Number.isInteger(slow) && slow >= 1 && slow <= 3_600_000);
  const next: TraceSamplingConfig = { enabled, percent: pctValid ? pct : current.percent, slowMs: slow };
  const dirty =
    next.enabled !== current.enabled || next.percent !== current.percent || next.slowMs !== current.slowMs;

  async function save() {
    try {
      await put.mutateAsync({
        sources: data.sources,
        otlp: { ...data.otlp, sampling: next },
        resource: data.resource,
      });
      toast.success(
        next.enabled && next.percent < 100
          ? "Sampling saved — the host's collector restarts once on its next check-in"
          : "Sampling off — every trace this host receives is shipped",
      );
    } catch (err) {
      toast.error(isApiError(err) ? err.message : "Could not save the sampling policy");
    }
  }

  const active = current.enabled && current.percent < 100;

  return (
    <div className="space-y-3">
      <div className="flex items-center justify-between gap-2">
        <h3 className="flex items-center gap-2 text-sm font-semibold">
          <Filter className="h-4 w-4" />
          Trace sampling
        </h3>
        {active ? (
          <Badge variant="outline" className="border-amber-500 text-amber-500">
            keeping {current.percent}% + errors{current.slowMs ? " + slow" : ""}
          </Badge>
        ) : (
          <Badge variant="outline" className="border-border/60 text-muted-foreground">
            every trace kept
          </Badge>
        )}
      </div>
      <p className="text-xs text-muted-foreground">
        Decided on this host, per whole trace: every trace with an error is kept, every trace at least as slow as
        the threshold is kept, and the percentage applies to the rest. Logs and metrics are never sampled.
      </p>

      <div className="flex flex-wrap items-end gap-3">
        <div className="flex gap-1">
          <Button size="sm" variant={enabled ? "default" : "outline"} onClick={() => setEnabled(true)}>
            On
          </Button>
          <Button size="sm" variant={enabled ? "outline" : "default"} onClick={() => setEnabled(false)}>
            Off
          </Button>
        </div>
        <div className="space-y-1">
          <Label htmlFor={`sample-pct-${nodeId}`} className="text-xs">
            Keep % of other traces
          </Label>
          <Input
            id={`sample-pct-${nodeId}`}
            type="number"
            min={0}
            max={100}
            value={percent}
            disabled={!enabled}
            onChange={(e) => setPercent(e.target.value)}
            className="h-8 w-28 text-xs"
          />
        </div>
        <div className="space-y-1">
          <Label htmlFor={`sample-slow-${nodeId}`} className="text-xs">
            Always keep slower than (ms)
          </Label>
          <Input
            id={`sample-slow-${nodeId}`}
            type="number"
            min={1}
            placeholder="no latency rule"
            value={slowMs}
            disabled={!enabled}
            onChange={(e) => setSlowMs(e.target.value)}
            className="h-8 w-40 text-xs"
          />
        </div>
        <Button size="sm" onClick={save} disabled={!dirty || !pctValid || !slowValid || put.isPending}>
          {put.isPending && <Loader2 className="h-4 w-4 animate-spin" />}
          Save
        </Button>
      </div>
      {(!pctValid || !slowValid) && (
        <p className="text-xs text-destructive">
          {!pctValid ? "The percentage is 0–100." : "The threshold is a whole number of milliseconds."}
        </p>
      )}
    </div>
  );
}
