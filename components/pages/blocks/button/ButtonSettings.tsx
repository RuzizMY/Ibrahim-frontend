"use client";

import { useState } from "react";
import type { DatabaseAction, DbOptionColor } from "@/lib/api";
import { OPTION_DOT } from "@/components/pages/database/colors";
import { MutationListEditor } from "@/components/pages/database/actions/MutationListEditor";
import { FilterBuilder } from "@/components/pages/database/filters/FilterBuilder";
import { MiniSelect } from "@/components/pages/database/ui/MiniSelect";
import { fromRootGroup, toRootGroup } from "@/lib/page-database/filter-tree";
import {
  BUTTON_ACTION_LABELS,
  actionForKind,
  actionKind,
  mutationsOf,
  withMutations,
  type ButtonActionKind,
} from "@/lib/blocknote/buttonAction";
import { useDatabase } from "@/hooks/api/usePageDatabases";
import { cn } from "@/lib/utils";
import { DatabasePicker } from "./DatabasePicker";

export const BUTTON_COLORS: DbOptionColor[] = ["default", "blue", "green", "orange", "purple", "pink", "red", "yellow", "gray"];

export interface ButtonConfig {
  label: string;
  color: string;
  databaseId: string;
  action: DatabaseAction | null;
}

const inputClass =
  "h-7 w-full rounded-md border border-input bg-transparent px-2 text-xs outline-none focus-visible:border-ring dark:bg-input/30";

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div className="space-y-1.5">
      <p className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">{title}</p>
      {children}
    </div>
  );
}

/** The button's settings: label, color, target database, and what the click does. */
export function ButtonSettings({
  config,
  onChange,
  onThisPage,
}: {
  config: ButtonConfig;
  onChange: (patch: Partial<ButtonConfig>) => void;
  onThisPage: string[];
}) {
  const [label, setLabel] = useState(config.label);
  const [pickingDb, setPickingDb] = useState(!config.databaseId);
  const { data: database } = useDatabase(config.databaseId || undefined);
  const kind = actionKind(config.action);
  const properties = database?.properties ?? [];
  const action = config.action;

  const setKind = (k: ButtonActionKind) =>
    onChange({ action: actionForKind(k, action, { viewId: database?.views[0]?.id }) });

  return (
    <div className="space-y-4 p-2">
      <Section title="Button">
        <input
          aria-label="Button label"
          value={label}
          onChange={(e) => setLabel(e.target.value)}
          onBlur={() => label !== config.label && onChange({ label })}
          onKeyDown={(e) => {
            if (e.key === "Enter") e.currentTarget.blur();
          }}
          placeholder="Button label"
          className={inputClass}
        />
        <div className="flex flex-wrap gap-1.5">
          {BUTTON_COLORS.map((c) => (
            <button
              key={c}
              type="button"
              aria-label={`${c} button`}
              onClick={() => onChange({ color: c })}
              className={cn(
                "h-5 w-5 rounded-full ring-offset-2 ring-offset-popover",
                OPTION_DOT[c],
                (config.color || "default") === c && "ring-2 ring-primary",
              )}
            />
          ))}
        </div>
      </Section>

      <Section title="Database">
        {pickingDb || !config.databaseId ? (
          <DatabasePicker
            value={config.databaseId}
            onThisPage={onThisPage}
            onChange={(databaseId) => {
              setPickingDb(false);
              // mutations and views belong to the old database's schema
              if (databaseId !== config.databaseId) onChange({ databaseId, action: null });
            }}
          />
        ) : (
          <div className="flex items-center justify-between gap-2 rounded-md border border-border/60 px-2 py-1 text-xs">
            <span className="truncate">{database?.title || "Untitled database"}</span>
            <button type="button" onClick={() => setPickingDb(true)} className="shrink-0 text-muted-foreground hover:text-foreground">
              Change
            </button>
          </div>
        )}
      </Section>

      {config.databaseId && database && (
        <Section title="When clicked">
          {action && !kind ? (
            <p className="text-xs text-muted-foreground">
              This button {action.type === "archiveRows" ? "archives" : "duplicates"} rows. Pick an action below to replace it.
            </p>
          ) : null}
          <MiniSelect
            ariaLabel="Action"
            value={kind}
            placeholder="Choose an action…"
            options={(Object.keys(BUTTON_ACTION_LABELS) as ButtonActionKind[]).map((k) => ({
              value: k,
              label: BUTTON_ACTION_LABELS[k],
            }))}
            onChange={setKind}
            className="w-full"
          />

          {action?.type === "createRow" && (
            <input
              aria-label="New row title"
              defaultValue={action.title ?? ""}
              onBlur={(e) => onChange({ action: { ...action, title: e.target.value || undefined } })}
              placeholder="New row title (optional)"
              className={inputClass}
            />
          )}

          {action?.type === "updateRows" && kind === "updateView" && (
            <MiniSelect
              ariaLabel="View"
              value={action.target.viewId}
              placeholder="Pick a view…"
              options={database.views.map((v) => ({ value: v.id, label: v.name }))}
              onChange={(viewId) => onChange({ action: { ...action, target: { viewId } } })}
              className="w-full"
            />
          )}

          {action?.type === "updateRows" && kind === "updateFiltered" && (
            <div className="rounded-md border border-border/60">
              <FilterBuilder
                databaseId={database.id}
                properties={properties}
                value={toRootGroup(action.target.filter)}
                onChange={(root) => onChange({ action: { ...action, target: { filter: fromRootGroup(root) } } })}
              />
            </div>
          )}

          {kind && action && (
            <MutationListEditor
              databaseId={database.id}
              properties={properties}
              value={mutationsOf(action)}
              onChange={(set) => onChange({ action: withMutations(action, set) })}
            />
          )}
        </Section>
      )}
    </div>
  );
}
