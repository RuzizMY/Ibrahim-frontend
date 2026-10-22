"use client";

import { useState } from "react";
import { Activity, AlertTriangle, Loader2, Wrench } from "lucide-react";
import { Area, AreaChart, Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { EmptyState, FilterChips, KpiTile, Panel, StatusPill, type Status } from "@/components/ops";
import { areaStops, barFill, chartAxis, chartGrid, chartLine, chartTooltip } from "@/lib/chart-theme";
import { useAssistantStats } from "@/hooks/api/useAssistant";
import type { AssistantStatsRange } from "@/lib/api/endpoints/assistant";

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

export function AssistantHealthPanel() {
  const [range, setRange] = useState<AssistantStatsRange>("24h");
  const stats = useAssistantStats(range);
  const data = stats.data;

  const series = (data?.series ?? []).map((point) => ({
    ...point,
    label: new Date(point.ts).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }),
  }));

  return (
    <div className="p-4 text-[13px]">
      <FilterChips
        options={RANGES.map((option) => ({ value: option, label: option }))}
        value={range}
        onChange={setRange}
        right={stats.isFetching ? <Loader2 className="size-3.5 animate-spin text-fg-subtle" /> : undefined}
      />

      <div className="space-y-3 p-4">
      {/* zeros from an unreachable event store are absence, not a healthy assistant */}
      {data && !data.available && (
        <p className="flex items-start gap-2 rounded-md bg-warn/12 px-2.5 py-2 text-[11px] text-warn">
          <AlertTriangle className="mt-0.5 size-3.5 shrink-0" />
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

      <Panel title={`Turns per ${data?.interval ?? "hour"}`} icon={<Activity />}>
        {series.length === 0 ? (
          <EmptyRow text="No turns in this window." />
        ) : (
          <ResponsiveContainer width="100%" height={110}>
            <AreaChart data={series} margin={{ top: 4, right: 4, left: -24, bottom: 0 }}>
              <defs>
                <linearGradient id="assistant-turns" x1="0" y1="0" x2="0" y2="1">
                  {areaStops("var(--primary)").map((stop) => (
                    <stop key={stop.offset} offset={stop.offset} stopColor={stop.color} stopOpacity={stop.opacity} />
                  ))}
                </linearGradient>
              </defs>
              <CartesianGrid {...chartGrid} />
              <XAxis dataKey="label" {...chartAxis} minTickGap={24} />
              <YAxis {...chartAxis} allowDecimals={false} width={32} />
              <Tooltip {...chartTooltip} />
              <Area type="monotone" dataKey="turns" stroke="var(--primary)" {...chartLine} fill="url(#assistant-turns)" />
              <Area type="monotone" dataKey="errors" stroke="var(--error)" {...chartLine} fill="none" />
            </AreaChart>
          </ResponsiveContainer>
        )}
      </Panel>

      <Panel title="Most used tools" icon={<Wrench />}>
        {(data?.topTools.length ?? 0) === 0 ? (
          <EmptyRow text="No tool calls in this window." />
        ) : (
          <>
            <ResponsiveContainer width="100%" height={Math.min(160, 28 * (data?.topTools.length ?? 1))}>
              <BarChart data={data?.topTools ?? []} layout="vertical" margin={{ top: 0, right: 8, left: 0, bottom: 0 }}>
                <XAxis type="number" hide />
                <YAxis type="category" dataKey="name" width={104} {...chartAxis} />
                <Tooltip {...chartTooltip} />
                <Bar dataKey="calls" fill={barFill(true)} radius={[0, 2, 2, 0]} />
              </BarChart>
            </ResponsiveContainer>
            {/* a tool that fails often is the actionable fact; the bar chart only ranks usage */}
            <div className="mt-2 space-y-1">
              {(data?.topTools ?? [])
                .filter((tool) => tool.failures > 0)
                .map((tool) => (
                  <p key={tool.name} className="flex items-center gap-1.5 tabular-nums text-[11px] text-error">
                    <Wrench className="size-3" />
                    {tool.name}: {tool.failures} of {tool.calls} failed · p95 {tool.p95Ms} ms
                  </p>
                ))}
            </div>
          </>
        )}
      </Panel>

      {(data?.retrieval.length ?? 0) > 0 && (
        <Panel title="Retrieval">
          <div className="flex flex-wrap gap-1">
            {(data?.retrieval ?? []).map((entry) => {
              const tone: Status = entry.mode === "vector" ? "ok" : entry.mode === "lexical" ? "warn" : "neutral";
              return (
                <StatusPill key={entry.mode} status={tone} className="tabular-nums">
                  {entry.mode === "vector" ? "semantic" : entry.mode === "lexical" ? "keyword" : "off"} · {entry.turns}
                </StatusPill>
              );
            })}
          </div>
        </Panel>
      )}
      </div>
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
    <KpiTile
      label={label}
      value={value}
      hint={hint}
      status={tone === "bad" ? "error" : tone === "good" ? "ok" : undefined}
      className="p-3 [&>p:nth-child(2)]:text-lg"
    />
  );
}

const EmptyRow = ({ text }: { text: string }) => (
  <EmptyState title={text} className="py-6" />
);
