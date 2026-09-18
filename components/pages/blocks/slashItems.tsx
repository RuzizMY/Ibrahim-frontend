"use client";

import { insertOrUpdateBlockForSlashMenu, type BlockNoteEditor } from "@blocknote/core";
import type { DefaultReactSuggestionItem } from "@blocknote/react";
import {
  CalendarDays,
  Database,
  GanttChart,
  Gauge,
  KanbanSquare,
  Lightbulb,
  Link2,
  MousePointerClick,
  Scale,
  Table2,
} from "lucide-react";
import type { schema } from "@/lib/blocknote/schema";

type PageEditorInstance = BlockNoteEditor<
  typeof schema.blockSchema,
  typeof schema.inlineContentSchema,
  typeof schema.styleSchema
>;

const caption = (t: string) => [{ type: "text", text: t, styles: {} }];

/**
 * Insert (or turn the empty "/" block into) a custom block. Props go through
 * untyped on purpose: view blocks carry ARRAY props (`filters`) that the
 * PropSpec typing can only describe as strings — see ViewBlocks.tsx.
 */
export function insertPageBlock(
  editor: PageEditorInstance,
  block: { type: string; props?: Record<string, unknown>; content?: unknown },
) {
  insertOrUpdateBlockForSlashMenu(editor, block as never);
}

/** A new M1 view over the current page's children. */
function view(type: string, title: string, extra: Record<string, unknown> = {}) {
  return { type, props: { title, source: "children", filters: [], ...extra }, content: caption(title) };
}

export function getPageSlashMenuItems(
  editor: PageEditorInstance,
  handlers: { onLinkPage: () => void; onInlineDatabase: () => void },
): DefaultReactSuggestionItem[] {
  const group = "Page blocks";
  const views = "Views of subpages";
  // groups must stay contiguous or the menu repeats their headings
  return [
    {
      title: "Callout",
      subtext: "Highlight a note with an emoji",
      aliases: ["callout", "note", "tip", "info", "warning"],
      group,
      icon: <Lightbulb size={18} />,
      onItemClick: () => insertPageBlock(editor, { type: "callout", props: { icon: "💡" } }),
    },
    {
      title: "Linked page",
      subtext: "A card linking to another page",
      aliases: ["link", "page", "mention", "reference"],
      group,
      icon: <Link2 size={18} />,
      onItemClick: handlers.onLinkPage,
    },
    {
      title: "Metric",
      subtext: "A KPI tile with a value and unit",
      aliases: ["metric", "kpi", "number", "stat"],
      group,
      icon: <Gauge size={18} />,
      onItemClick: () =>
        insertPageBlock(editor, { type: "metric", props: { label: "Metric", value: null }, content: caption("Metric") }),
    },
    {
      title: "Decision",
      subtext: "Record a decision and its status",
      aliases: ["decision", "adr", "choice"],
      group,
      icon: <Scale size={18} />,
      onItemClick: () => insertPageBlock(editor, { type: "decision", props: { status: "proposed" } }),
    },
    {
      title: "Database – inline",
      subtext: "A database with properties, views and filters",
      aliases: ["database", "db", "inline", "table", "collection"],
      group,
      icon: <Database size={18} />,
      onItemClick: handlers.onInlineDatabase,
    },
    {
      title: "Button",
      subtext: "Run a database action in one click",
      aliases: ["button", "action", "automation", "trigger"],
      group,
      icon: <MousePointerClick size={18} />,
      onItemClick: () => insertPageBlock(editor, { type: "button", props: { label: "New button" } }),
    },
    {
      title: "Table view",
      subtext: "Subpages and their properties as a table",
      aliases: ["table", "view", "list", "subpages"],
      group: views,
      icon: <Table2 size={18} />,
      onItemClick: () => insertPageBlock(editor, view("tableView", "Table")),
    },
    {
      title: "Board view",
      subtext: "Subpages as cards in lanes by status",
      aliases: ["board", "kanban", "lanes", "view"],
      group: views,
      icon: <KanbanSquare size={18} />,
      onItemClick: () => insertPageBlock(editor, view("kanbanView", "Board", { groupBy: "status" })),
    },
    {
      title: "Calendar view",
      subtext: "Subpages on a month calendar by date",
      aliases: ["calendar", "month", "date", "view"],
      group: views,
      icon: <CalendarDays size={18} />,
      onItemClick: () => insertPageBlock(editor, view("calendarView", "Calendar")),
    },
    {
      title: "Timeline view",
      subtext: "Subpages as bars from start to end date",
      aliases: ["timeline", "gantt", "roadmap", "view"],
      group: views,
      icon: <GanttChart size={18} />,
      onItemClick: () => insertPageBlock(editor, view("timelineView", "Timeline")),
    },
  ];
}
