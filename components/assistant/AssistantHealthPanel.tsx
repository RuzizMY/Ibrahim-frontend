"use client";

import { useState } from "react";
import { Activity, AlertTriangle, Loader2, Wrench } from "lucide-react";
import { Area, AreaChart, Bar, BarChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { useAssistantStats } from "@/hooks/api/useAssistant";
import type { AssistantStatsRange } from "@/lib/api/endpoints/assistant";
import { cn } from "@/lib/utils";

/**
 * PLAN_9 N5 — assistant health (§15).
 *
 * Every number here is aggregated out of the `ibrahim-metrics` datastream the turn
 * path already writes to, so nothing on this screen required its own
 * instrumentation. It stays readable while the assistant is disabled: the first
 * question after turning something off is why it was turned off.
 */

const RANGES: AssistantStatsRange[] = ["1h", "6h", "24h", "7d", "30d"];

const pct = (value: number): string => `${(value * 100).toFixed(1)}%`;

const compact = (value: number): string =>
  value >= 1_000_000
    ? `${(value / 1_000_000).toFixed(1)}M`
    : value >= 1_000
      ? `${(value / 1_000).toFixed(1)}k`
      : String(value);

const CHART_TOOLTIP = {
  contentStyle: {
    backgroundColor: "var(--card)",
    borderColor: "var(--border)",
    fontSize: 11,
    borderRadius: 6,
  },
  itemStyle: { color: "var(--foreground)" },
  labelStyle: { color: "var(--muted-foreground)" },
};

export function AssistantHealthPanel() {
  const [range, setRange] = useState<AssistantStatsRange>("24h");
  const stats = useAssistantStats(range);
  const data = stats.data;

  const series = (data?.series ?? []).map((point) => ({
    ...point,
    label: new Date(point.ts).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }),
  }));

  return (
    <div className="space-y-5 p-4 text-sm">
      <header className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <Activity className="h-4 w-4 text-primary" />
          <span className="text-xs font-medium uppercase tracking-wide text-muted-foreground">Assistant health</span>
        </div>
        {stats.isFetching && <Loader2 className="h-3.5 w-3.5 animate-spin text-muted-foreground" />}
      </header>

      <div className="flex gap-1">
        {RANGES.map((option) => (
          <Button
            key={option}
            size="sm"
            variant={option === range ? "default" : "outline"}
            className="h-7 px-2 text-[11px]"
            onClick={() => setRange(option)}
          >
            {option}
          </Button>
        ))}
      </div>

      {/* zeros from an unreachable event store are absence, not a healthy assistant */}
      {data && !data.available && (
        <p className="flex items-start gap-2 rounded-md border border-amber-500/60 bg-amber-500/10 p-2 text-[11px] text-amber-500">
          <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
          The event store could not be read, so these numbers are missing rather than zero.
        </p>
      )}

      <div className="grid grid-cols-2 gap-2">
        <Tile label="Turns" value={compact(data?.turns ?? 0)} hint={`per ${range}`} />
        <Tile
          label="Failed turns"
          value={pct(data?.errorRate ?? 0)}
          tone={(data?.errorRate ?? 0) > 0.05 ? "bad" : "good"}
        />
        <Tile label="Model latency p95" value={`${compact(data?.p95LatencyMs ?? 0)} ms`} hint={`p50 ${compact(data?.p50LatencyMs ?? 0)} ms`} />
        <Tile
          label="Tool failures"
          value={pct(data?.toolFailureRate ?? 0)}
          hint={`${compact(data?.toolCalls ?? 0)} calls`}
          tone={(data?.toolFailureRate ?? 0) > 0.1 ? "bad" : "good"}
        />
        <Tile label="Tokens in" value={compact(data?.tokensIn ?? 0)} />
        <Tile label="Tokens out" value={compact(data?.tokensOut ?? 0)} />
      </div>

      <section className="space-y-2">
        <h4 className="text-xs font-medium uppercase tracking-wide text-muted-foreground">
          Turns per {data?.interval ?? "hour"}
        </h4>
        {series.length === 0 ? (
          <EmptyRow text="No turns in this window." />
        ) : (
          <ResponsiveContainer width="100%" height={110}>
            <AreaChart data={series} margin={{ top: 4, right: 4, left: -24, bottom: 0 }}>
              <defs>
                <linearGradient id="assistant-turns" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="5%" stopColor="var(--primary)" stopOpacity={0.35} />
                  <stop offset="95%" stopColor="var(--primary)" stopOpacity={0} />
                </linearGradient>
              </defs>
              <XAxis dataKey="label" tick={{ fontSize: 10, fill: "var(--muted-foreground)" }} tickLine={false} axisLine={false} minTickGap={24} />
              <YAxis tick={{ fontSize: 10, fill: "var(--muted-foreground)" }} tickLine={false} axisLine={false} allowDecimals={false} width={32} />
              <Tooltip {...CHART_TOOLTIP} />
              <Area type="monotone" dataKey="turns" stroke="var(--primary)" strokeWidth={1.5} fill="url(#assistant-turns)" dot={false} />
              <Area type="monotone" dataKey="errors" stroke="var(--destructive)" strokeWidth={1.5} fill="none" dot={false} />
            </AreaChart>
          </ResponsiveContainer>
        )}
      </section>

      <section className="space-y-2">
        <h4 className="text-xs font-medium uppercase tracking-wide text-muted-foreground">Most used tools</h4>
        {(data?.topTools.length ?? 0) === 0 ? (
          <EmptyRow text="No tool calls in this window." />
        ) : (
          <>
            <ResponsiveContainer width="100%" height={Math.min(160, 28 * (data?.topTools.length ?? 1))}>
              <BarChart data={data?.topTools ?? []} layout="vertical" margin={{ top: 0, right: 8, left: 0, bottom: 0 }}>
                <XAxis type="number" hide />
                <YAxis type="category" dataKey="name" width={104} tick={{ fontSize: 10, fill: "var(--muted-foreground)" }} tickLine={false} axisLine={false} />
                <Tooltip {...CHART_TOOLTIP} />
                <Bar dataKey="calls" fill="var(--primary)" radius={[0, 3, 3, 0]} />
              </BarChart>
            </ResponsiveContainer>
            {/* a tool that fails often is the actionable fact; the bar chart only ranks usage */}
            <div className="space-y-1">
              {(data?.topTools ?? [])
                .filter((tool) => tool.failures > 0)
                .map((tool) => (
                  <p key={tool.name} className="flex items-center gap-1.5 text-[11px] text-destructive">
                    <Wrench className="h-3 w-3" />
                    {tool.name}: {tool.failures} of {tool.calls} failed · p95 {tool.p95Ms} ms
                  </p>
                ))}
            </div>
          </>
        )}
      </section>

      {(data?.retrieval.length ?? 0) > 0 && (
        <section className="space-y-2">
          <h4 className="text-xs font-medium uppercase tracking-wide text-muted-foreground">Retrieval</h4>
          <div className="flex flex-wrap gap-1">
            {(data?.retrieval ?? []).map((entry) => (
              <Badge
                key={entry.mode}
                variant="outline"
                className={cn(
                  entry.mode === "vector" && "border-emerald-500 text-emerald-500",
                  entry.mode === "lexical" && "border-amber-500 text-amber-500",
                  entry.mode === "off" && "border-border/60 text-muted-foreground",
                )}
              >
                {entry.mode === "vector" ? "semantic" : entry.mode === "lexical" ? "keyword" : "off"} · {entry.turns}
              </Badge>
            ))}
          </div>
        </section>
      )}
    </div>
  );
}

function Tile({
  label,
  value,
  hint,
  tone = "neutral",
}: {
  label: string;
  value: string;
  hint?: string;
  tone?: "neutral" | "good" | "bad";
}) {
  return (
    <div className="rounded-md border border-border/60 p-2">
      <p className="text-[11px] text-muted-foreground">{label}</p>
      <p
        className={cn(
          "text-sm font-medium",
          tone === "bad" && "text-destructive",
          tone === "good" && "text-emerald-500",
        )}
      >
        {value}
      </p>
      {hint && <p className="text-[11px] text-muted-foreground">{hint}</p>}
    </div>
  );
}

const EmptyRow = ({ text }: { text: string }) => (
  <p className="rounded-md border border-dashed border-border/60 p-3 text-center text-[11px] text-muted-foreground">
    {text}
  </p>
);
