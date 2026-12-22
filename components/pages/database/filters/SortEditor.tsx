"use client";

import { ArrowDown, ArrowUp, GripVertical, Plus, Trash2 } from "lucide-react";
import { useState } from "react";
import type { DbProperty, DbSort } from "@/lib/api";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { MiniSelect } from "../ui/MiniSelect";
import { sortableFields } from "./fields";

const MAX_SORTS = 10; // backend limit

/** Multi-sort editor: earlier sorts win; reorder by drag or the up/down buttons. */
export function SortEditor({
  properties,
  sorts,
  onChange,
}: {
  properties: DbProperty[];
  sorts: DbSort[];
  onChange: (next: DbSort[]) => void;
}) {
  const fields = sortableFields(properties);
  const [dragIndex, setDragIndex] = useState<number | null>(null);
  const [overIndex, setOverIndex] = useState<number | null>(null);
  const unused = fields.filter((f) => !sorts.some((s) => s.property === f.id));

  const move = (from: number, to: number) => {
    if (from === to || to < 0 || to >= sorts.length) return;
    const next = [...sorts];
    const [item] = next.splice(from, 1);
    next.splice(to, 0, item);
    onChange(next);
  };

  return (
    <div className="flex flex-col gap-1.5 p-1">
      {sorts.length === 0 && <p className="px-1 text-xs text-muted-foreground">No sorts — rows keep their manual order.</p>}
      <ul className="flex flex-col gap-1">
        {sorts.map((s, i) => (
          <li
            key={s.property}
            draggable
            onDragStart={(e) => {
              setDragIndex(i);
              e.dataTransfer.effectAllowed = "move";
            }}
            onDragOver={(e) => {
              e.preventDefault();
              setOverIndex(i);
            }}
            onDragEnd={() => {
              setDragIndex(null);
              setOverIndex(null);
            }}
            onDrop={(e) => {
              e.preventDefault();
              if (dragIndex !== null) move(dragIndex, i);
              setDragIndex(null);
              setOverIndex(null);
            }}
            className={cn(
              "grid grid-cols-[auto_1fr_6.5rem_auto_auto_auto] items-center gap-1 rounded-md",
              overIndex === i && dragIndex !== i && "ring-1 ring-primary/50",
            )}
          >
            <GripVertical className="h-3.5 w-3.5 cursor-grab text-muted-foreground" aria-hidden />
            <MiniSelect
              ariaLabel="Sort property"
              value={s.property}
              options={fields
                .filter((f) => f.id === s.property || !sorts.some((x) => x.property === f.id))
                .map((f) => ({ value: f.id, label: f.label }))}
              onChange={(property) => onChange(sorts.map((x, j) => (j === i ? { ...x, property } : x)))}
              className="w-full"
            />
            <MiniSelect
              ariaLabel="Sort direction"
              value={s.direction}
              options={[
                { value: "asc", label: "Ascending" },
                { value: "desc", label: "Descending" },
              ]}
              onChange={(direction) => onChange(sorts.map((x, j) => (j === i ? { ...x, direction } : x)))}
              className="w-full"
            />
            <Button variant="ghost" size="icon-xs" aria-label="Move sort up" disabled={i === 0} onClick={() => move(i, i - 1)}>
              <ArrowUp />
            </Button>
            <Button
              variant="ghost"
              size="icon-xs"
              aria-label="Move sort down"
              disabled={i === sorts.length - 1}
              onClick={() => move(i, i + 1)}
            >
              <ArrowDown />
            </Button>
            <Button variant="ghost" size="icon-xs" aria-label="Remove sort" onClick={() => onChange(sorts.filter((_, j) => j !== i))}>
              <Trash2 />
            </Button>
          </li>
        ))}
      </ul>
      <div className="flex gap-1">
        <Button
          variant="ghost"
          size="xs"
          disabled={unused.length === 0 || sorts.length >= MAX_SORTS}
          onClick={() => onChange([...sorts, { property: unused[0].id, direction: "asc" }])}
        >
          <Plus /> Add sort
        </Button>
        {sorts.length > 0 && (
          <Button variant="ghost" size="xs" onClick={() => onChange([])}>
            <Trash2 /> Delete sorts
          </Button>
        )}
      </div>
    </div>
  );
}
