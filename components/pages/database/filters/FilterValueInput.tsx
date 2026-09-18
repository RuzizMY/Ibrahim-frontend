"use client";

import { useState, type ReactNode } from "react";
import { ChevronDown } from "lucide-react";
import type { DbFilterCondition, DbRelatedPage } from "@/lib/api";
import { cn } from "@/lib/utils";
import type { ValueEditorKind } from "@/lib/page-database/operators";
import { OptionPill } from "../cells/chips";
import { OptionPicker } from "../cells/OptionPicker";
import { ME, PersonPicker } from "../cells/PersonPicker";
import { RelationPicker } from "../cells/RelationPicker";
import { Popover } from "../ui/Popover";
import { MiniSelect } from "../ui/MiniSelect";
import { useWorkspaceMembers } from "../useWorkspaceMembers";
import type { Field } from "./fields";

const inputClass =
  "h-7 w-full min-w-0 rounded-md border border-input bg-transparent px-1.5 text-xs outline-none focus-visible:border-ring dark:bg-input/30 dark:[color-scheme:dark]";

/** The value half of a filter condition, per the operator's editor kind. */
export function FilterValueInput({
  databaseId,
  field,
  editor,
  condition,
  onChange,
  relatedPages,
}: {
  databaseId: string;
  field: Field;
  editor: ValueEditorKind;
  condition: DbFilterCondition;
  onChange: (value: unknown) => void;
  relatedPages?: Record<string, DbRelatedPage>;
}) {
  const v = condition.value;
  switch (editor) {
    case "none":
      return null;
    case "text":
      return (
        <input
          aria-label="Filter value"
          className={inputClass}
          placeholder="Value"
          value={typeof v === "string" ? v : ""}
          onChange={(e) => onChange(e.target.value)}
        />
      );
    case "number":
    case "days":
      return (
        <span className="flex min-w-0 items-center gap-1">
          <input
            aria-label={editor === "days" ? "Number of days" : "Filter value"}
            type="number"
            min={editor === "days" ? 0 : undefined}
            className={inputClass}
            value={typeof v === "number" ? v : ""}
            onChange={(e) => onChange(e.target.value === "" ? undefined : Number(e.target.value))}
          />
          {editor === "days" && <span className="text-xs text-muted-foreground">days</span>}
        </span>
      );
    case "date":
      return (
        <input
          aria-label="Filter date"
          type="date"
          className={inputClass}
          value={typeof v === "string" ? v.slice(0, 10) : ""}
          onChange={(e) => onChange(e.target.value || undefined)}
        />
      );
    case "checkbox":
      return (
        <MiniSelect
          ariaLabel="Checkbox value"
          value={v === false ? "false" : "true"}
          options={[
            { value: "true", label: "Checked" },
            { value: "false", label: "Unchecked" },
          ]}
          onChange={(x) => onChange(x === "true")}
          className="w-full"
        />
      );
    case "option":
    case "options": {
      const multi = editor === "options";
      const ids = multi ? (Array.isArray(v) ? (v as string[]) : []) : typeof v === "string" ? [v] : [];
      return (
        <PopoverValue
          label={
            ids.length ? (
              <span className="flex min-w-0 gap-1 overflow-hidden">
                {ids.map((id) => {
                  const o = field.property?.config.options?.find((opt) => opt.id === id);
                  return o ? <OptionPill key={id} name={o.name} color={o.color} /> : null;
                })}
              </span>
            ) : null
          }
        >
          {field.property && (
            <OptionPicker
              databaseId={databaseId}
              property={field.property}
              multi={multi}
              allowCreate={false}
              value={ids}
              onChange={(next) => onChange(multi ? next : next[0])}
            />
          )}
        </PopoverValue>
      );
    }
    case "person":
      return <PersonValue value={typeof v === "string" ? v : undefined} onChange={onChange} />;
    case "relation":
      return (
        <PopoverValue label={typeof v === "string" ? <span className="truncate">{relatedPages?.[v]?.title || "1 row"}</span> : null}>
          <RelationPicker
            multi={false}
            targetDatabaseId={field.property?.config.databaseId}
            value={typeof v === "string" ? [v] : []}
            relatedPages={relatedPages}
            onChange={(next) => onChange(next[0])}
          />
        </PopoverValue>
      );
  }
}

function PersonValue({ value, onChange }: { value: string | undefined; onChange: (v: unknown) => void }) {
  const { nameOf } = useWorkspaceMembers();
  const label = value ? (value === ME ? "Me" : (nameOf(value) ?? "Unknown user")) : null;
  return (
    <PopoverValue label={label && <span className="truncate">{label}</span>}>
      <PersonPicker allowMe multi={false} value={value ? [value] : []} onChange={(next) => onChange(next[0])} />
    </PopoverValue>
  );
}

function PopoverValue({ label, children }: { label: ReactNode; children: ReactNode }) {
  const [open, setOpen] = useState(false);
  return (
    <Popover
      open={open}
      onOpenChange={setOpen}
      trigger={
        <button
          type="button"
          aria-label="Filter value"
          className={cn(inputClass, "flex items-center justify-between gap-1 text-left")}
        >
          {label ?? <span className="text-muted-foreground">Select…</span>}
          <ChevronDown className="h-3 w-3 shrink-0 text-muted-foreground" />
        </button>
      }
    >
      {children}
    </Popover>
  );
}
