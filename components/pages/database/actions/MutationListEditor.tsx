"use client";

import { Plus, Trash2 } from "lucide-react";
import type { DbDynamicValue, DbMutation, DbMutationOp, DbProperty } from "@/lib/api";
import {
  OP_LABELS,
  describeDynamic,
  dynamicChoicesFor,
  isDynamicValue,
  isMutable,
  opNeedsValue,
  opsFor,
  type MutationTargetKind,
} from "@/lib/page-database/mutations";
import { CellValueInput } from "../cells/CellValueInput";
import { MiniSelect } from "../ui/MiniSelect";

const LITERAL = "literal";
const MAX_ACTIONS = 20; // automation limit; the actions endpoint allows 50

/** A sensible first value for an op, so a new line is usually valid as-is. */
function defaultValue(kind: MutationTargetKind, op: DbMutationOp): unknown {
  if (op === "increment") return 1;
  if (kind === "checkbox" && op === "set") return true;
  if (kind === "date" && op === "set") return { $: "today" };
  if (kind === "person" && op !== "clear") return { $: "me" };
  return undefined;
}

const line = (propertyId: string, kind: MutationTargetKind, op: DbMutationOp = "set"): DbMutation => {
  const value = defaultValue(kind, op);
  return value === undefined ? { propertyId, op } : { propertyId, op, value };
};

/** Whether a mutation has everything the server needs. */
export function isMutationComplete(m: DbMutation, properties: DbProperty[]): boolean {
  const kind: MutationTargetKind | undefined =
    m.propertyId === "title" ? "title" : properties.find((p) => p.id === m.propertyId)?.type;
  if (!kind || !opsFor(kind).includes(m.op ?? "set")) return false;
  const op = m.op ?? "set";
  if (!opNeedsValue(op) || op === "increment") return true;
  return m.value !== undefined && !(Array.isArray(m.value) && m.value.length === 0);
}

/**
 * Edit a list of property changes: property, op, and a value that is either
 * literal (CellValueInput) or dynamic — Me / Row creator for people, Today±N
 * days / Now for dates. Used by the automation form.
 */
export function MutationListEditor({
  databaseId,
  properties,
  value,
  onChange,
  allowTitle = true,
}: {
  databaseId: string;
  properties: DbProperty[];
  value: DbMutation[];
  onChange: (next: DbMutation[]) => void;
  allowTitle?: boolean;
}) {
  const mutable = properties.filter((p) => isMutable(p.type));
  const kindOf = (id: string): MutationTargetKind | null =>
    id === "title" ? "title" : (properties.find((p) => p.id === id)?.type ?? null);
  const propertyOptions = [
    ...(allowTitle ? [{ value: "title", label: "Name" }] : []),
    ...mutable.map((p) => ({ value: p.id, label: p.name })),
  ];
  const update = (i: number, next: DbMutation) => onChange(value.map((m, j) => (j === i ? next : m)));

  return (
    <div className="flex flex-col gap-2">
      {value.map((m, i) => {
        const kind = kindOf(m.propertyId);
        const op = m.op ?? "set";
        const property = properties.find((p) => p.id === m.propertyId);
        const dynamic = kind ? dynamicChoicesFor(kind) : [];
        const dyn = isDynamicValue(m.value) ? m.value : null;
        return (
          <div key={i} className="flex flex-col gap-1.5 rounded-md border border-border/60 p-2">
            <div className="flex items-center gap-1.5">
              <MiniSelect
                ariaLabel="Property"
                value={kind ? m.propertyId : null}
                placeholder="Deleted property"
                options={propertyOptions}
                onChange={(id) => update(i, line(id, kindOf(id) ?? "text"))}
                className="flex-1"
              />
              {kind && opsFor(kind).length > 1 && (
                <MiniSelect<DbMutationOp>
                  ariaLabel="Change"
                  value={op}
                  options={opsFor(kind).map((o) => ({ value: o, label: OP_LABELS[o] }))}
                  onChange={(next) => update(i, line(m.propertyId, kind, next))}
                  className="w-28 shrink-0"
                />
              )}
              <button
                type="button"
                aria-label="Remove change"
                onClick={() => onChange(value.filter((_, j) => j !== i))}
                className="shrink-0 rounded p-1 text-muted-foreground hover:bg-muted hover:text-foreground"
              >
                <Trash2 className="h-3.5 w-3.5" />
              </button>
            </div>

            {kind && opNeedsValue(op) && (
              <div className="flex items-center gap-1.5">
                {dynamic.length > 0 && op !== "increment" && (
                  <MiniSelect
                    ariaLabel="Value source"
                    value={dyn ? dyn.$ : LITERAL}
                    options={[
                      { value: LITERAL, label: kind === "date" ? "A date" : "Specific value" },
                      ...dynamic.map((d) => ({ value: d, label: capitalize(describeDynamic({ $: d })) })),
                    ]}
                    onChange={(src) =>
                      update(i, src === LITERAL ? { propertyId: m.propertyId, op } : { ...m, value: { $: src } as DbDynamicValue })
                    }
                    className={dyn ? "flex-1" : "w-32 shrink-0"}
                  />
                )}
                {dyn?.$ === "today" && (
                  <label className="flex shrink-0 items-center gap-1 text-xs text-muted-foreground">
                    ±
                    <input
                      type="number"
                      aria-label="Days from today"
                      value={dyn.offsetDays ?? 0}
                      onChange={(e) => {
                        const n = Math.trunc(Number(e.target.value)) || 0;
                        update(i, { ...m, value: n ? { $: "today", offsetDays: n } : { $: "today" } });
                      }}
                      className="h-7 w-16 rounded-md border border-input bg-transparent px-1.5 text-xs outline-none dark:bg-input/30"
                    />
                    days
                  </label>
                )}
                {!dyn && (
                  <div className="min-w-0 flex-1">
                    {kind === "title" ? (
                      <input
                        aria-label="Name"
                        className="h-7 w-full rounded-md border border-input bg-transparent px-1.5 text-xs outline-none dark:bg-input/30"
                        value={typeof m.value === "string" ? m.value : ""}
                        onChange={(e) => update(i, { ...m, value: e.target.value })}
                      />
                    ) : op === "increment" ? (
                      <input
                        type="number"
                        aria-label="Step"
                        className="h-7 w-full rounded-md border border-input bg-transparent px-1.5 text-xs outline-none dark:bg-input/30"
                        value={typeof m.value === "number" ? m.value : 1}
                        onChange={(e) => update(i, { ...m, value: Number(e.target.value) || 0 })}
                      />
                    ) : (
                      property && (
                        <CellValueInput
                          key={`${m.propertyId}:${op}`}
                          databaseId={databaseId}
                          property={property}
                          value={m.value}
                          list={op === "set" ? "many" : "one"}
                          onChange={(v) => update(i, v === undefined ? { propertyId: m.propertyId, op } : { ...m, value: v })}
                        />
                      )
                    )}
                  </div>
                )}
              </div>
            )}
          </div>
        );
      })}
      <button
        type="button"
        disabled={value.length >= MAX_ACTIONS || propertyOptions.length === 0}
        onClick={() => {
          const first = mutable[0];
          onChange([...value, first ? line(first.id, first.type) : line("title", "title")]);
        }}
        className="flex w-fit items-center gap-1 rounded-md px-1.5 py-1 text-xs text-muted-foreground hover:bg-muted hover:text-foreground disabled:opacity-50"
      >
        <Plus className="h-3.5 w-3.5" /> Add a change
      </button>
    </div>
  );
}

const capitalize = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
