"use client";

import { useEffect, useRef, useState } from "react";
import { createReactBlockSpec } from "@blocknote/react";
import { Check, Loader2, MousePointerClick, Settings2, TriangleAlert } from "lucide-react";
import type { DbOptionColor } from "@/lib/api";
import { Popover } from "@/components/pages/database/ui/Popover";
import { useDatabase, useRunDatabaseAction } from "@/hooks/api/usePageDatabases";
import { isMutationComplete } from "@/components/pages/database/actions/MutationListEditor";
import { actionProblem, mutationsOf, readButtonAction } from "@/lib/blocknote/buttonAction";
import { completeFilter, countConditions } from "@/lib/page-database/filter-tree";
import { actionResultMessage } from "@/lib/page-database/mutations";
import { cn } from "@/lib/utils";
import { usePageBlockContext } from "../context";
import { inlineDatabaseIds } from "./DatabasePicker";
import { ButtonSettings, type ButtonConfig } from "./ButtonSettings";

/**
 * Solid-ish button fills per option color; readable in dark mode first. These are
 * categorical, user-chosen colours (Notion-style), not status — green is not "ok"
 * and red is not "error", so they deliberately do not use the status tokens.
 */
const FILL: Record<DbOptionColor, string> = {
  default: "bg-foreground text-background hover:bg-foreground/90",
  gray: "bg-zinc-500/25 text-zinc-800 hover:bg-zinc-500/35 dark:text-zinc-200",
  brown: "bg-amber-800/25 text-amber-900 hover:bg-amber-800/35 dark:text-amber-200",
  orange: "bg-orange-500/25 text-orange-800 hover:bg-orange-500/35 dark:text-orange-200",
  yellow: "bg-yellow-500/25 text-yellow-800 hover:bg-yellow-500/35 dark:text-yellow-100",
  green: "bg-emerald-500/25 text-emerald-800 hover:bg-emerald-500/35 dark:text-emerald-200",
  blue: "bg-sky-500/25 text-sky-800 hover:bg-sky-500/35 dark:text-sky-200",
  purple: "bg-violet-500/25 text-violet-800 hover:bg-violet-500/35 dark:text-violet-200",
  pink: "bg-pink-500/25 text-pink-800 hover:bg-pink-500/35 dark:text-pink-200",
  red: "bg-red-500/25 text-red-800 hover:bg-red-500/35 dark:text-red-200",
};

const STATUS_MS = 4000;

/** Every `database` block in the live document, nested ones included. */
function documentDatabaseIds(doc: unknown[]): string[] {
  const rows: Array<{ type: string; props: Record<string, unknown> }> = [];
  const walk = (blocks: unknown[]) => {
    for (const b of blocks as Array<{ type: string; props: Record<string, unknown>; children?: unknown[] }>) {
      rows.push(b);
      if (b.children?.length) walk(b.children);
    }
  };
  walk(doc);
  return [...new Set(inlineDatabaseIds(rows))];
}

/**
 * A Notion-style button: one click runs a database action (add a row with
 * preset values, or update the rows a filter or view selects) through
 * POST /page-databases/:id/actions.
 *
 * `action` is an OBJECT in storage, which PropSpec cannot type. Like the view
 * blocks' arrays it is declared without a default: ProseMirror keeps the value
 * by reference and nodeToBlock hands it back, so it round-trips losslessly
 * (lib/blocknote/viewBlocks.test.ts). `readButtonAction` is how it is read.
 */
export const ButtonBlock = createReactBlockSpec(
  {
    type: "button",
    content: "none",
    propSchema: {
      label: { default: "" },
      databaseId: { default: "" },
      action: { default: undefined, type: "string" },
      color: { default: undefined, type: "string" },
    },
  },
  {
    render: function DatabaseButton({ block, editor }) {
      const { editable } = usePageBlockContext();
      const props = block.props as Record<string, unknown>;
      const label = typeof props.label === "string" && props.label ? props.label : "Button";
      const databaseId = typeof props.databaseId === "string" ? props.databaseId : "";
      const color = (typeof props.color === "string" && props.color in FILL ? props.color : "default") as DbOptionColor;
      const action = readButtonAction(props.action);

      const run = useRunDatabaseAction();
      const { data: database } = useDatabase(editable && databaseId ? databaseId : undefined);
      const [status, setStatus] = useState<{ ok: boolean; text: string } | null>(null);
      const [settingsOpen, setSettingsOpen] = useState(false);
      const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
      useEffect(() => () => {
        if (timer.current) clearTimeout(timer.current);
      }, []);

      const flash = (next: { ok: boolean; text: string }) => {
        setStatus(next);
        if (timer.current) clearTimeout(timer.current);
        timer.current = setTimeout(() => setStatus(null), STATUS_MS);
      };

      // an unfinished filter row must never be silently dropped: running the
      // remainder would update MORE rows than the author meant
      const filter = action?.type === "updateRows" ? action.target.filter : null;
      const unfinished =
        !!filter && !!database && countConditions(completeFilter(filter, database.properties)) !== countConditions(filter);
      const incompleteChange =
        !!database && mutationsOf(action).some((m) => !isMutationComplete(m, database.properties));
      const problem =
        actionProblem(databaseId, action) ??
        (unfinished ? "Finish or remove the incomplete filter." : null) ??
        (incompleteChange ? "Finish or remove the incomplete property change." : null);

      const onClick = async () => {
        if (!action || problem) return;
        try {
          const result = await run.mutateAsync({ databaseId, action });
          flash({ ok: true, text: actionResultMessage(result) });
        } catch (err) {
          flash({ ok: false, text: err instanceof Error ? err.message : "The action failed." });
        }
      };

      const update = (patch: Partial<ButtonConfig>) => {
        const next: Record<string, unknown> = {};
        if (patch.label !== undefined) next.label = patch.label;
        if (patch.color !== undefined) next.color = patch.color;
        if (patch.databaseId !== undefined) next.databaseId = patch.databaseId;
        // null clears the action (a new database has a different schema)
        if (patch.action !== undefined) next.action = patch.action ?? undefined;
        editor.updateBlock(block, { props: next as never });
      };

      const disabledReason = !editable
        ? "Only editors can run this button."
        : run.isPending
          ? "Running…"
          : problem;

      return (
        <div contentEditable={false} className="group flex w-full flex-wrap items-center gap-2 py-0.5">
          <button
            type="button"
            onClick={() => void onClick()}
            disabled={!!disabledReason}
            title={disabledReason ?? undefined}
            className={cn(
              "inline-flex h-8 items-center gap-1.5 rounded-md px-3 text-sm font-medium transition-colors disabled:cursor-not-allowed disabled:opacity-60",
              FILL[color],
            )}
          >
            {run.isPending ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <MousePointerClick className="h-3.5 w-3.5" />}
            {label}
          </button>

          {editable && (
            <Popover
              open={settingsOpen}
              onOpenChange={setSettingsOpen}
              className="w-96"
              trigger={
                <button
                  type="button"
                  aria-label="Button settings"
                  className={cn(
                    "rounded-md p-1 text-muted-foreground hover:bg-elev-3 hover:text-foreground",
                    !problem && !settingsOpen && "opacity-0 group-hover:opacity-100 max-md:opacity-100",
                  )}
                >
                  <Settings2 className="h-4 w-4" />
                </button>
              }
            >
              <ButtonSettings
                config={{ label: typeof props.label === "string" ? props.label : "", color, databaseId, action }}
                onChange={update}
                onThisPage={documentDatabaseIds(editor.document as unknown[])}
              />
            </Popover>
          )}

          {status ? (
            <span
              role="status"
              className={cn(
                "flex items-center gap-1 text-xs",
                status.ok ? "text-ok" : "text-error",
              )}
            >
              {status.ok ? <Check className="h-3.5 w-3.5" /> : <TriangleAlert className="h-3.5 w-3.5" />}
              {status.text}
            </span>
          ) : (
            editable &&
            problem && <span className="text-xs text-muted-foreground">{problem}</span>
          )}
        </div>
      );
    },
  },
);
