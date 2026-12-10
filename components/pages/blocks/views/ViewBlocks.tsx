"use client";

import { useMemo, type ComponentType } from "react";
import { useRouter } from "next/navigation";
import { createReactBlockSpec } from "@blocknote/react";
import { CalendarDays, Database, GanttChart, KanbanSquare, Loader2, Plus, Table2, type LucideIcon } from "lucide-react";
import { readViewConfig, type ViewRow } from "@/lib/blocknote/viewModel";
import { useCreatePage, useUpdatePage } from "@/hooks/api/usePages";
import { useConvertToDatabase } from "@/hooks/api/usePageDatabases";
import { usePageBlockContext } from "../context";
import { CalendarView } from "./CalendarView";
import { KanbanView } from "./KanbanView";
import type { ViewBodyProps } from "./shared";
import { TableView } from "./TableView";
import { TimelineView } from "./TimelineView";
import { useViewRows } from "./useViewRows";
import { confirmAction } from "@/components/ops";

/**
 * The four M1 view blocks share one prop schema (see the contract's "M1 view
 * props"). Two things about it are load-bearing:
 *
 * - Every key the backend's template fixtures write is declared. BlockNote
 *   turns props into ProseMirror node attributes and silently drops any key
 *   the schema does not declare, and the autosave would then persist that loss.
 * - `filters` and `properties` are ARRAYS in storage, which PropSpec cannot
 *   type (primitive defaults only). Declared as optional with no default,
 *   ProseMirror stores whatever value it is given by reference, and
 *   nodeToBlock hands the same array back — so the arrays survive a
 *   load → edit → save round trip untouched (proved in
 *   lib/blocknote/viewBlocks.test.ts). The "string" type is only what
 *   TypeScript sees; `readViewConfig` is how the renderers read them.
 *
 * Optional keys have no default on purpose: a default would be written into
 * every fixture block the first time it is loaded, which reads as an edit.
 */
export const viewPropSchema = {
  title: { default: "" },
  source: { default: "children" },
  sourcePageId: { default: undefined, type: "string" },
  groupBy: { default: undefined, type: "string" },
  sortBy: { default: undefined, type: "string" },
  sortDirection: { default: undefined, type: "string", values: ["asc", "desc"] },
  dateProperty: { default: undefined, type: "string" },
  endDateProperty: { default: undefined, type: "string" },
  filters: { default: undefined, type: "string" },
  properties: { default: undefined, type: "string" },
} as const;

type ViewKind = "tableView" | "kanbanView" | "calendarView" | "timelineView";

const KINDS: Record<ViewKind, { icon: LucideIcon; label: string; body: ComponentType<ViewBodyProps> }> = {
  tableView: { icon: Table2, label: "Table", body: TableView },
  kanbanView: { icon: KanbanSquare, label: "Board", body: KanbanView },
  calendarView: { icon: CalendarDays, label: "Calendar", body: CalendarView },
  timelineView: { icon: GanttChart, label: "Timeline", body: TimelineView },
};

function ViewFrame({
  kind,
  props,
  captionEmpty,
  contentRef,
}: {
  kind: ViewKind;
  props: Record<string, unknown>;
  captionEmpty: boolean;
  contentRef: (node: HTMLElement | null) => void;
}) {
  const router = useRouter();
  const { pageId, editable } = usePageBlockContext();
  const config = useMemo(() => readViewConfig(props), [props]);
  const { sourceId, rows, schema, isLoading, error, truncated } = useViewRows(config, pageId);
  const createPage = useCreatePage();
  const updatePage = useUpdatePage();
  const convert = useConvertToDatabase();
  const { icon: Icon, label, body: Body } = KINDS[kind];

  const onOpen = (id: string) => router.push(`/pages/${id}`);

  const onCreate = async (properties?: Record<string, unknown>) => {
    if (!sourceId) return;
    const page = await createPage.mutateAsync({ parentId: sourceId });
    // POST /pages takes no properties; a lane "+" sets its lane with a follow-up PATCH
    if (properties) await updatePage.mutateAsync({ id: page.id, body: { properties } });
    router.push(`/pages/${page.id}`);
  };

  const onUpdateProperties = (row: ViewRow, properties: Record<string, unknown>) =>
    updatePage.mutateAsync({ id: row.id, body: { properties } });

  return (
    <div className="w-full min-w-0 space-y-2 py-1">
      <div className="flex items-center gap-2">
        <span contentEditable={false} className="shrink-0">
          <Icon className="h-4 w-4 text-muted-foreground" />
        </span>
        {/* the caption is the block's inline content; `props.title` stands in while it is empty */}
        {captionEmpty && (
          <span contentEditable={false} className="shrink-0 text-sm font-semibold text-muted-foreground">
            {config.title || `${label} view`}
          </span>
        )}
        <div ref={contentRef} className="min-w-0 flex-1 text-sm font-semibold text-foreground" />
        <span contentEditable={false} className="shrink-0 text-xs text-muted-foreground">
          {isLoading ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : `${rows.length}${truncated ? "+" : ""}`}
        </span>
        {/* these views are read-only snapshots of child pages' raw properties;
            typed cells, quick actions and automations need a real database */}
        {editable && sourceId && (
          <button
            type="button"
            contentEditable={false}
            disabled={convert.isPending}
            title="Turn these pages into a database with typed properties (assignee, due date, …), quick actions and automations"
            onClick={() => {
              void (async () => {
                if (
                  await confirmAction({
                    title: "Convert these pages into a database?",
                    description: "Every view reading them becomes a database view.",
                    confirmLabel: "Convert",
                  })
                ) {
                  convert.mutate(sourceId);
                }
              })();
            }}
            className="flex shrink-0 items-center gap-1 rounded-md border border-border px-2 py-0.5 text-xs text-muted-foreground hover:bg-elev-3 hover:text-foreground disabled:opacity-50"
          >
            {convert.isPending ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Database className="h-3.5 w-3.5" />}
            Convert to database
          </button>
        )}
        {editable && sourceId && (
          <button
            type="button"
            contentEditable={false}
            disabled={createPage.isPending}
            onClick={() => void onCreate()}
            className="flex shrink-0 items-center gap-1 rounded-md px-2 py-0.5 text-xs text-muted-foreground hover:bg-elev-3 hover:text-foreground disabled:opacity-50"
          >
            <Plus className="h-3.5 w-3.5" />
            New
          </button>
        )}
      </div>

      {convert.error && (
        <p contentEditable={false} className="text-xs text-error">
          Could not convert: {convert.error.message}
        </p>
      )}

      {/* the body is UI, not document: keep ProseMirror's selection out of it */}
      <div contentEditable={false} className="rounded-lg border border-border bg-card p-1">
        {error ? (
          <p className="px-3 py-6 text-center text-xs text-error">Could not load the pages for this view.</p>
        ) : isLoading ? (
          <div className="h-24 animate-pulse rounded-md bg-elev-2" />
        ) : (
          <Body
            config={config}
            rows={rows}
            schema={schema}
            editable={editable}
            onOpen={onOpen}
            onCreate={(p) => void onCreate(p)}
            onUpdateProperties={onUpdateProperties}
          />
        )}
      </div>
    </div>
  );
}

function makeViewBlock<const K extends ViewKind>(kind: K) {
  return createReactBlockSpec(
    { type: kind, content: "inline", propSchema: viewPropSchema },
    {
      render: ({ block, contentRef }) => (
        <ViewFrame
          kind={kind}
          props={block.props as Record<string, unknown>}
          captionEmpty={!Array.isArray(block.content) || block.content.length === 0}
          contentRef={contentRef}
        />
      ),
    },
  );
}

export const TableViewBlock = makeViewBlock("tableView");
export const KanbanViewBlock = makeViewBlock("kanbanView");
export const CalendarViewBlock = makeViewBlock("calendarView");
export const TimelineViewBlock = makeViewBlock("timelineView");
