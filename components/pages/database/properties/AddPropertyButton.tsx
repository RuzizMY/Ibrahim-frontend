"use client";

import { useState, type ReactElement } from "react";
import { DB_PROPERTY_TYPES, type Database, type DbPropertyType } from "@/lib/api";
import { useCreateProperty } from "@/hooks/api";
import { Popover } from "../ui/Popover";
import { PROPERTY_TYPE_META } from "./icons";

/** "+" → name + type chooser → POST property. `onCreated` lets a view reveal it. */
export function AddPropertyButton({
  database,
  trigger,
  onCreated,
}: {
  database: Database;
  trigger: ReactElement;
  onCreated?: (propertyId: string) => void;
}) {
  const [open, setOpen] = useState(false);
  const [name, setName] = useState("");
  const create = useCreateProperty(database.id);

  const add = (type: DbPropertyType) => {
    const base = name.trim() || PROPERTY_TYPE_META[type].label;
    // property names need not be unique server-side, but duplicates are confusing
    let finalName = base;
    for (let n = 2; database.properties.some((p) => p.name === finalName); n++) finalName = `${base} ${n}`;
    create.mutate(
      { name: finalName, type, config: type === "relation" ? { databaseId: database.id } : {} },
      {
        onSuccess: (prop) => {
          setOpen(false);
          setName("");
          onCreated?.(prop.id);
        },
      },
    );
  };

  return (
    <Popover open={open} onOpenChange={setOpen} trigger={trigger} align="end" className="w-60">
      <div className="flex flex-col gap-1 p-1">
        <input
          autoFocus
          value={name}
          onChange={(e) => setName(e.target.value)}
          placeholder="Property name"
          aria-label="New property name"
          className="h-8 rounded-md border border-input bg-transparent px-2 text-sm outline-none focus-visible:border-ring dark:bg-input/30"
        />
        <p className="px-1 pt-1 text-xs font-medium text-muted-foreground">Type</p>
        <ul className="max-h-72 overflow-y-auto">
          {DB_PROPERTY_TYPES.map((t) => {
            const { label, icon: Icon } = PROPERTY_TYPE_META[t];
            return (
              <li key={t}>
                <button
                  type="button"
                  disabled={create.isPending}
                  onClick={() => add(t)}
                  className="flex w-full items-center gap-2 rounded-md px-2 py-1 text-left text-sm hover:bg-muted focus-visible:bg-muted focus-visible:outline-none disabled:opacity-60"
                >
                  <Icon className="h-3.5 w-3.5 text-muted-foreground" />
                  {label}
                </button>
              </li>
            );
          })}
        </ul>
        {create.isError && <p className="px-1 text-xs text-destructive">{create.error.message}</p>}
      </div>
    </Popover>
  );
}
