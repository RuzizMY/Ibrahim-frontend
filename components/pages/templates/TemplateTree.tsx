"use client";

import { Database } from "lucide-react";
import type { PageTemplatePreviewNode } from "@/lib/api";
import { TemplateGlyph, substitute } from "./shared";

/** Block types worth calling out in the preview, with a short label. */
const NOTABLE: Record<string, string> = {
  tableView: "table",
  kanbanView: "board",
  calendarView: "calendar",
  timelineView: "timeline",
  database: "database",
  metric: "metrics",
  decision: "decisions",
};

/** The page tree a template creates; database pages are marked so the user knows rows come with them. */
export function TemplateTree({
  node,
  vars,
  depth = 0,
}: {
  node: PageTemplatePreviewNode;
  vars: Record<string, string>;
  depth?: number;
}) {
  const notable = node.blockTypes.filter((t) => t in NOTABLE).map((t) => NOTABLE[t]!);
  return (
    <div>
      <div
        style={{ paddingLeft: depth * 16 + 8 }}
        className="flex items-center gap-2 rounded-md py-1 pr-2 text-[13px] transition-colors hover:bg-elev-3"
      >
        <TemplateGlyph icon={node.icon} className="text-sm" />
        <span className="min-w-0 truncate text-foreground">{substitute(node.title, vars) || "Untitled"}</span>
        {node.isDatabase && (
          <span className="flex shrink-0 items-center gap-1 rounded-full border border-border bg-elev-2 px-1.5 py-0.5 text-[11px] text-muted-foreground">
            <Database className="h-3 w-3" />
            Database
          </span>
        )}
        {notable.length > 0 && (
          <span className="shrink-0 truncate text-[11px] text-fg-subtle">{notable.join(" · ")}</span>
        )}
        <span className="ml-auto shrink-0 text-[11px] tabular-nums text-fg-subtle">
          {node.blockCount} {node.blockCount === 1 ? "block" : "blocks"}
        </span>
      </div>
      {node.children.map((c) => (
        <TemplateTree key={c.key} node={c} vars={vars} depth={depth + 1} />
      ))}
    </div>
  );
}
