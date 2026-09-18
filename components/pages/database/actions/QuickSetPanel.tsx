"use client";

import { useState } from "react";
import { Check, Minus, Plus, Square, UserMinus, UserPlus, X } from "lucide-react";
import type { DbMutation, DbProperty } from "@/lib/api";
import { Button } from "@/components/ui/button";
import { todayKey } from "@/lib/page-database/dates";
import { DATE_PRESETS, assignMe, clearProp, dueIn, setTo, unassignMe } from "@/lib/page-database/mutations";
import { parseNumberInput } from "@/lib/page-database/format";
import { OptionPicker } from "../cells/OptionPicker";
import { PersonPicker } from "../cells/PersonPicker";
import { RelationPicker } from "../cells/RelationPicker";
import { MiniSelect } from "../ui/MiniSelect";

type ListMode = "add" | "remove" | "set";

const inputClass =
  "h-8 w-full min-w-0 rounded-md border border-input bg-transparent px-2 text-sm outline-none focus-visible:border-ring dark:bg-input/30 dark:[color-scheme:dark]";

/**
 * "Set property" for many rows at once: a type-appropriate one-shot picker
 * that emits mutations (so it works for rowIds and filter targets alike —
 * the server applies them per row).
 */
export function QuickSetPanel({
  databaseId,
  property,
  onApply,
}: {
  databaseId: string;
  property: DbProperty;
  onApply: (set: DbMutation[]) => void;
}) {
  const [mode, setMode] = useState<ListMode>("add");
  const [text, setText] = useState("");
  const [numberMode, setNumberMode] = useState<"set" | "increment">("set");
  const id = property.id;
  const clearBtn = (
    <Button variant="ghost" size="sm" className="justify-start" onClick={() => onApply([clearProp(id)])}>
      <X /> Clear {property.name}
    </Button>
  );
  const modeSelect = (
    <MiniSelect<ListMode>
      ariaLabel="How to apply"
      value={mode}
      options={[
        { value: "add", label: "Add to existing" },
        { value: "remove", label: "Remove from existing" },
        { value: "set", label: "Replace with" },
      ]}
      onChange={setMode}
      className="w-full"
    />
  );
  const listMutation = (value: string): DbMutation =>
    mode === "set" ? setTo(id, [value]) : { propertyId: id, op: mode, value };

  switch (property.type) {
    case "person":
      return (
        <div className="flex flex-col gap-1 p-1">
          <Button variant="ghost" size="sm" className="justify-start" onClick={() => onApply([assignMe(id)])}>
            <UserPlus /> Assign to me
          </Button>
          <Button variant="ghost" size="sm" className="justify-start" onClick={() => onApply([unassignMe(id)])}>
            <UserMinus /> Unassign me
          </Button>
          <div className="my-1 h-px bg-border" />
          {modeSelect}
          <PersonPicker multi={false} value={[]} onChange={(ids) => ids[0] && onApply([listMutation(ids[0])])} />
          {clearBtn}
        </div>
      );
    case "multiSelect":
      return (
        <div className="flex flex-col gap-1 p-1">
          {modeSelect}
          <OptionPicker
            databaseId={databaseId}
            property={property}
            multi={false}
            allowCreate={false}
            value={[]}
            onChange={(ids) => ids[0] && onApply([listMutation(ids[0])])}
          />
          {clearBtn}
        </div>
      );
    case "relation":
      return (
        <div className="flex flex-col gap-1 p-1">
          {modeSelect}
          <RelationPicker
            multi={false}
            targetDatabaseId={property.config.databaseId}
            value={[]}
            onChange={(ids) => ids[0] && onApply([listMutation(ids[0])])}
          />
          {clearBtn}
        </div>
      );
    case "select":
    case "status":
      return (
        <div className="flex flex-col gap-1 p-1">
          <OptionPicker
            databaseId={databaseId}
            property={property}
            multi={false}
            allowCreate={false}
            value={[]}
            onChange={(ids) => ids[0] && onApply([setTo(id, ids[0])])}
          />
          {clearBtn}
        </div>
      );
    case "date":
      return (
        <div className="flex flex-col gap-1 p-1">
          {DATE_PRESETS.map((d) => (
            <Button key={d.label} variant="ghost" size="sm" className="justify-start" onClick={() => onApply([dueIn(id, d.offsetDays)])}>
              {d.label}
            </Button>
          ))}
          <Button variant="ghost" size="sm" className="justify-start" onClick={() => onApply([clearProp(id)])}>
            No date
          </Button>
          <div className="my-1 h-px bg-border" />
          <form
            className="flex gap-1"
            onSubmit={(e) => {
              e.preventDefault();
              onApply([setTo(id, { start: text || todayKey() })]);
            }}
          >
            <input type="date" aria-label="Pick a date" className={inputClass} value={text} onChange={(e) => setText(e.target.value)} />
            <Button type="submit" size="sm" variant="secondary" disabled={!text}>
              Set
            </Button>
          </form>
        </div>
      );
    case "checkbox":
      return (
        <div className="flex flex-col gap-1 p-1">
          <Button variant="ghost" size="sm" className="justify-start" onClick={() => onApply([setTo(id, true)])}>
            <Check /> Check
          </Button>
          <Button variant="ghost" size="sm" className="justify-start" onClick={() => onApply([setTo(id, false)])}>
            <Square /> Uncheck
          </Button>
          <Button variant="ghost" size="sm" className="justify-start" onClick={() => onApply([{ propertyId: id, op: "toggle" }])}>
            Toggle
          </Button>
        </div>
      );
    case "number": {
      const n = parseNumberInput(text);
      const valid = n !== null && !Number.isNaN(n);
      return (
        <form
          className="flex flex-col gap-1.5 p-1"
          onSubmit={(e) => {
            e.preventDefault();
            if (!valid) return;
            onApply([numberMode === "set" ? setTo(id, n) : { propertyId: id, op: "increment", value: n }]);
          }}
        >
          <MiniSelect
            ariaLabel="Number operation"
            value={numberMode}
            options={[
              { value: "set", label: "Set to" },
              { value: "increment", label: "Increase by (negative decreases)" },
            ]}
            onChange={setNumberMode}
            className="w-full"
          />
          <div className="flex gap-1">
            <input
              autoFocus
              inputMode="decimal"
              aria-label="Number"
              className={inputClass}
              value={text}
              onChange={(e) => setText(e.target.value)}
            />
            <Button type="submit" size="sm" variant="secondary" disabled={!valid}>
              {numberMode === "set" ? "Set" : n !== null && n < 0 ? <Minus /> : <Plus />}
            </Button>
          </div>
          {clearBtn}
        </form>
      );
    }
    case "rollup":
      return <p className="p-2 text-xs text-muted-foreground">Rollups are computed and cannot be set.</p>;
    default:
      return (
        <form
          className="flex flex-col gap-1.5 p-1"
          onSubmit={(e) => {
            e.preventDefault();
            onApply([text ? setTo(id, text) : clearProp(id)]);
          }}
        >
          <div className="flex gap-1">
            <input autoFocus aria-label={property.name} className={inputClass} value={text} onChange={(e) => setText(e.target.value)} />
            <Button type="submit" size="sm" variant="secondary">
              Set
            </Button>
          </div>
          {clearBtn}
        </form>
      );
  }
}
