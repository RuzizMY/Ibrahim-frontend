"use client";

import type { DbProperty } from "@/lib/api";
import { isDateCell, parseNumberInput } from "@/lib/page-database/format";
import { useWorkspaceMembers } from "../useWorkspaceMembers";
import { MiniSelect } from "../ui/MiniSelect";
import { PickerButton } from "../ui/PickerButton";
import { OptionPill } from "./chips";
import { OptionPicker } from "./OptionPicker";
import { PersonPicker } from "./PersonPicker";
import { RelationPicker } from "./RelationPicker";

const inputClass =
  "h-7 w-full min-w-0 rounded-md border border-input bg-transparent px-1.5 text-xs outline-none focus-visible:border-ring dark:bg-input/30 dark:[color-scheme:dark]";

const ids = (v: unknown): string[] =>
  Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : typeof v === "string" ? [v] : [];

/**
 * A compact editor for one literal *cell value* (contract §3 shapes), for
 * forms that describe values rather than edit a row: automation triggers
 * ("changes to…") and mutation values. `list` decides the shape for list
 * types — "many" emits string[] (set), "one" a single id (add / remove /
 * "contains" triggers). `undefined` means "no value yet".
 */
export function CellValueInput({
  databaseId,
  property,
  value,
  onChange,
  list = "many",
}: {
  databaseId: string;
  property: DbProperty;
  value: unknown;
  onChange: (value: unknown) => void;
  list?: "one" | "many";
}) {
  const many = list === "many";
  const emit = (next: string[]) => onChange(next.length === 0 ? undefined : many ? next : next[0]);

  switch (property.type) {
    case "text":
    case "url":
    case "email":
    case "phone":
      return (
        <input
          aria-label={property.name}
          className={inputClass}
          placeholder="Value"
          value={typeof value === "string" ? value : ""}
          onChange={(e) => onChange(e.target.value || undefined)}
        />
      );
    case "number":
      return (
        <input
          aria-label={property.name}
          inputMode="decimal"
          className={inputClass}
          placeholder="0"
          defaultValue={typeof value === "number" ? String(value) : ""}
          onChange={(e) => {
            const n = parseNumberInput(e.target.value);
            if (n === null) onChange(undefined);
            else if (!Number.isNaN(n)) onChange(n);
          }}
        />
      );
    case "date":
      return (
        <input
          type="date"
          aria-label={property.name}
          className={inputClass}
          value={isDateCell(value) ? value.start.slice(0, 10) : ""}
          onChange={(e) => onChange(e.target.value ? { start: e.target.value } : undefined)}
        />
      );
    case "checkbox":
      return (
        <MiniSelect
          ariaLabel={property.name}
          value={value === false ? "false" : value === true ? "true" : null}
          options={[
            { value: "true", label: "Checked" },
            { value: "false", label: "Unchecked" },
          ]}
          onChange={(v) => onChange(v === "true")}
          className="w-full"
        />
      );
    case "select":
    case "status":
    case "multiSelect": {
      const multi = property.type === "multiSelect" && many;
      const selected = ids(value);
      return (
        <PickerButton
          ariaLabel={property.name}
          label={
            selected.length ? (
              <span className="flex min-w-0 gap-1 overflow-hidden">
                {selected.map((id) => {
                  const o = property.config.options?.find((opt) => opt.id === id);
                  return o ? <OptionPill key={id} name={o.name} color={o.color} /> : null;
                })}
              </span>
            ) : null
          }
        >
          {(close) => (
            <OptionPicker
              databaseId={databaseId}
              property={property}
              multi={multi}
              allowCreate={false}
              value={selected}
              onChange={(next) => {
                if (multi) emit(next);
                else {
                  onChange(next[0]);
                  close();
                }
              }}
            />
          )}
        </PickerButton>
      );
    }
    case "person":
      return <PersonValue property={property} value={ids(value)} many={many} emit={emit} />;
    case "relation": {
      const selected = ids(value);
      return (
        <PickerButton
          ariaLabel={property.name}
          label={selected.length ? <span>{selected.length === 1 ? "1 row" : `${selected.length} rows`}</span> : null}
        >
          {(close) => (
            <RelationPicker
              multi={many}
              targetDatabaseId={property.config.databaseId}
              value={selected}
              onChange={(next) => {
                emit(next);
                if (!many) close();
              }}
            />
          )}
        </PickerButton>
      );
    }
    case "rollup":
      return <span className="text-xs text-muted-foreground">Rollups are read-only</span>;
  }
}

function PersonValue({
  property,
  value,
  many,
  emit,
}: {
  property: DbProperty;
  value: string[];
  many: boolean;
  emit: (ids: string[]) => void;
}) {
  const { nameOf } = useWorkspaceMembers();
  return (
    <PickerButton
      ariaLabel={property.name}
      label={value.length ? <span className="truncate">{value.map((id) => nameOf(id) ?? "Unknown user").join(", ")}</span> : null}
    >
      {(close) => (
        <PersonPicker
          multi={many}
          value={value}
          onChange={(next) => {
            emit(next);
            if (!many) close();
          }}
        />
      )}
    </PickerButton>
  );
}
