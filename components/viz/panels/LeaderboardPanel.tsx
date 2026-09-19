"use client";

// PLAN_12 D2 — the leaderboard: a ranked list with the bar drawn in the row.
//
// A bar chart answers "how do these compare"; a leaderboard answers "who is on
// top", which is a different question the moment there are thirty of them and a
// panel six columns wide. It sorts what it was given rather than asking for
// more: the query's own `orderBy` and `limit` decide what "top" means.

import { useMemo } from "react";
import { cn } from "@/lib/utils";
import { formatValue, toNumber } from "@/lib/viz-format";
import type { PanelRenderProps } from "@/components/viz/panel-types";
import { PanelMessage, colorAt, resolveDimension, resolveMetric } from "./shared";

export function LeaderboardPanel({ dataset, config, height, onMarkClick }: PanelRenderProps) {
  const board = config.leaderboard ?? {};
  const label = resolveDimension(dataset, board.labelField);
  const metric = resolveMetric(dataset, board.metric);

  const entries = useMemo(() => {
    if (!dataset || !label || !metric) return [];
    return dataset.rows
      .map((row) => ({ name: String(row[label.key] ?? "—"), value: toNumber(row[metric.key]) }))
      .sort((a, b) => b.value - a.value);
  }, [dataset, label, metric]);

  if (!dataset) return <PanelMessage text="No data yet." height={height} />;
  if (!label || !metric) {
    return <PanelMessage text="A leaderboard needs one dimension and one metric." height={height} />;
  }
  if (entries.length === 0) return <PanelMessage text="The query returned no rows." height={height} />;

  const max = Math.max(...entries.map((e) => Math.abs(e.value)), 1);
  const showBars = board.showBars !== false;
  const showRank = board.showRank !== false;

  return (
    <div className="h-full overflow-auto" style={{ minHeight: 80 }}>
      <ol className="space-y-1.5">
        {entries.map((entry, index) => (
          <li
            key={`${entry.name}-${index}`}
            className={cn(
              "space-y-1",
              onMarkClick && "-mx-1.5 cursor-pointer rounded-md px-1.5 py-0.5 transition-colors duration-200 hover:bg-elev-3",
            )}
            onClick={() => onMarkClick?.({ field: label.key, value: entry.name })}
          >
            <div className="flex items-baseline justify-between gap-3 text-xs">
              <span className="flex min-w-0 items-baseline gap-2">
                {showRank && (
                  <span
                    className={cn(
                      "w-4 shrink-0 text-right tabular-nums",
                      index < 3 ? "font-medium text-foreground" : "text-fg-subtle",
                    )}
                  >
                    {index + 1}
                  </span>
                )}
                <span className="truncate text-foreground">{entry.name}</span>
              </span>
              <span className="shrink-0 tabular-nums text-muted-foreground">
                {formatValue(entry.value, { field: metric, override: config.format })}
              </span>
            </div>
            {showBars && (
              <div className="h-1.5 w-full overflow-hidden rounded-full bg-elev-3">
                <div
                  className="h-full rounded-full transition-[width] duration-700 ease-out-expo"
                  style={{
                    width: `${(Math.abs(entry.value) / max) * 100}%`,
                    // A rank is not a state: the bar is the brand fill unless the
                    // panel was given its own colours.
                    backgroundColor: config.colors?.length ? colorAt(0, config.colors) : "var(--primary)",
                    opacity: 1 - Math.min(index * 0.06, 0.55),
                  }}
                />
              </div>
            )}
          </li>
        ))}
      </ol>
    </div>
  );
}
