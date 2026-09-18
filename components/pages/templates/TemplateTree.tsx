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
        className="flex items-center gap-2 rounded-md py-1 pr-2 text-sm hover:bg-accent/30"
      >
        <TemplateGlyph icon={node.icon} className="text-sm" />
        <span className="min-w-0 truncate text-foreground">{substitute(node.title, vars) || "Untitled"}</span>
        {node.isDatabase && (
          <span className="flex shrink-0 items-center gap-1 rounded border border-primary/40 px-1.5 py-0.5 text-[10px] text-primary">
            <Database className="h-3 w-3" />
            Database
          </span>
        )}
        {notable.length > 0 && (
          <span className="shrink-0 truncate text-[10px] text-muted-foreground">{notable.join(" · ")}</span>
        )}
        <span className="ml-auto shrink-0 text-[10px] text-muted-foreground/70">
          {node.blockCount} {node.blockCount === 1 ? "block" : "blocks"}
        </span>
      </div>
      {node.children.map((c) => (
        <TemplateTree key={c.key} node={c} vars={vars} depth={depth + 1} />
      ))}
    </div>
  );
}
