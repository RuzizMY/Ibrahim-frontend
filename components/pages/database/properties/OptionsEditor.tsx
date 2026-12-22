"use client";

import { useState } from "react";
import { ArrowDown, ArrowUp, Plus, Trash2 } from "lucide-react";
import {
  DB_OPTION_COLORS,
  type DbOptionColor,
  type DbSelectOption,
  type DbStatusGroup,
} from "@/lib/api";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { OPTION_DOT, newOptionId, nextOptionColor } from "../colors";
import { MiniSelect } from "../ui/MiniSelect";

const GROUPS: Array<{ value: DbStatusGroup; label: string }> = [
  { value: "todo", label: "To do" },
  { value: "inProgress", label: "In progress" },
  { value: "complete", label: "Complete" },
];

/**
 * Edit a select/status property's options: rename, recolor, reorder, delete,
 * and (status) assign a group. Every change saves the whole options list —
 * removing an option clears the cells that used it, server-side.
 */
export function OptionsEditor({
  options,
  isStatus,
  onSave,
}: {
  options: DbSelectOption[];
  isStatus: boolean;
  onSave: (options: DbSelectOption[]) => void;
}) {
  const [newName, setNewName] = useState("");

  const patch = (id: string, change: Partial<DbSelectOption>) =>
    onSave(options.map((o) => (o.id === id ? { ...o, ...change } : o)));
  const move = (index: number, dir: -1 | 1) => {
    const next = [...options];
    const [item] = next.splice(index, 1);
    next.splice(index + dir, 0, item);
    onSave(next);
  };
  const add = () => {
    const name = newName.trim();
    if (!name || options.some((o) => o.name.toLowerCase() === name.toLowerCase())) return;
    onSave([
      ...options,
      { id: newOptionId(), name, color: nextOptionColor(options.length), ...(isStatus ? { group: "todo" as const } : {}) },
    ]);
    setNewName("");
  };

  return (
    <div className="flex flex-col gap-1">
      <p className="px-1 text-xs font-medium text-muted-foreground">Options</p>
      <ul className="flex flex-col gap-0.5">
        {options.map((o, i) => (
          <li key={o.id} className="flex items-center gap-1">
            <ColorPicker color={o.color} onChange={(color) => patch(o.id, { color })} label={o.name} />
            <input
              defaultValue={o.name}
              aria-label="Option name"
              className="h-7 min-w-0 flex-1 rounded-md border border-transparent bg-transparent px-1.5 text-sm outline-none hover:border-input focus-visible:border-ring"
              onBlur={(e) => {
                const name = e.target.value.trim();
                if (name && name !== o.name) patch(o.id, { name });
                else e.target.value = o.name;
              }}
              onKeyDown={(e) => e.key === "Enter" && e.currentTarget.blur()}
            />
            {isStatus && (
              <MiniSelect
                ariaLabel={`Group for ${o.name}`}
                value={o.group ?? "todo"}
                options={GROUPS}
                onChange={(group) => patch(o.id, { group })}
                className="w-24"
              />
            )}
            <Button variant="ghost" size="icon-xs" aria-label={`Move ${o.name} up`} disabled={i === 0} onClick={() => move(i, -1)}>
              <ArrowUp />
            </Button>
            <Button
              variant="ghost"
              size="icon-xs"
              aria-label={`Move ${o.name} down`}
              disabled={i === options.length - 1}
              onClick={() => move(i, 1)}
            >
              <ArrowDown />
            </Button>
            <Button
              variant="ghost"
              size="icon-xs"
              aria-label={`Delete option ${o.name}`}
              onClick={() => onSave(options.filter((x) => x.id !== o.id))}
            >
              <Trash2 />
            </Button>
          </li>
        ))}
      </ul>
      <div className="flex items-center gap-1">
        <input
          value={newName}
          onChange={(e) => setNewName(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter") {
              e.preventDefault();
              add();
            }
          }}
          placeholder="Add an option…"
          aria-label="New option name"
          className="h-7 min-w-0 flex-1 rounded-md border border-input bg-transparent px-1.5 text-sm outline-none focus-visible:border-ring dark:bg-input/30"
        />
        <Button variant="ghost" size="icon-xs" aria-label="Add option" onClick={add} disabled={!newName.trim()}>
          <Plus />
        </Button>
      </div>
    </div>
  );
}

/** Swatch + native select: this sits inside a popover, where a nested menu would count as an outside press. */
function ColorPicker({ color, onChange, label }: { color: DbOptionColor; onChange: (c: DbOptionColor) => void; label: string }) {
  return (
    <span className="relative flex h-7 w-6 shrink-0 items-center justify-center rounded-md hover:bg-elev-3">
      <span aria-hidden className={cn("h-3 w-3 rounded-full", OPTION_DOT[color])} />
      <select
        aria-label={`Color for ${label}`}
        value={color}
        onChange={(e) => onChange(e.target.value as DbOptionColor)}
        className="absolute inset-0 cursor-pointer opacity-0"
      >
        {DB_OPTION_COLORS.map((c) => (
          <option key={c} value={c}>
            {c}
          </option>
        ))}
      </select>
    </span>
  );
}
