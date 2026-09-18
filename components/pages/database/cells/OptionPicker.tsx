"use client";

import { useMemo } from "react";
import type { DbProperty } from "@/lib/api";
import { useUpdateProperty } from "@/hooks/api";
import { newOptionId, nextOptionColor } from "../colors";
import { OptionPill } from "./chips";
import { PickerList } from "./PickerList";

/**
 * Select / status / multi-select picker. With `allowCreate`, typing a new
 * name adds the option to the property config first (the row PATCH is
 * rejected for unknown option ids), then selects it.
 */
export function OptionPicker({
  databaseId,
  property,
  value,
  multi,
  onChange,
  allowCreate,
}: {
  databaseId: string;
  property: DbProperty;
  value: string[];
  multi: boolean;
  onChange: (ids: string[]) => void;
  allowCreate: boolean;
}) {
  const updateProperty = useUpdateProperty(databaseId);
  const options = useMemo(() => property.config.options ?? [], [property.config.options]);
  const selected = useMemo(() => new Set(value), [value]);

  const toggle = (id: string) => {
    if (multi) onChange(selected.has(id) ? value.filter((v) => v !== id) : [...value, id]);
    else onChange(selected.has(id) ? [] : [id]);
  };

  const create = async (name: string) => {
    const option = {
      id: newOptionId(),
      name,
      color: nextOptionColor(options.length),
      // new status options land in "To do" — the group a fresh item starts in
      ...(property.type === "status" ? { group: "todo" as const } : {}),
    };
    try {
      await updateProperty.mutateAsync({
        propertyId: property.id,
        body: { config: { ...property.config, options: [...options, option] } },
      });
      onChange(multi ? [...value, option.id] : [option.id]);
    } catch {
      // the optimistic schema rolls back; nothing to select
    }
  };

  return (
    <PickerList
      multi={multi}
      items={options.map((o) => ({ id: o.id, label: o.name, render: <OptionPill name={o.name} color={o.color} /> }))}
      selected={selected}
      onToggle={toggle}
      placeholder={allowCreate ? "Search or create an option…" : "Search options…"}
      onCreate={allowCreate ? (name) => void create(name) : undefined}
      emptyText={options.length ? "No matching options" : "No options yet"}
      header={
        multi && value.length > 0 ? (
          <div className="flex flex-wrap gap-1 px-1 pt-1">
            {value.map((id) => {
              const o = options.find((opt) => opt.id === id);
              return o ? <OptionPill key={id} name={o.name} color={o.color} onRemove={() => toggle(id)} /> : null;
            })}
          </div>
        ) : undefined
      }
    />
  );
}
