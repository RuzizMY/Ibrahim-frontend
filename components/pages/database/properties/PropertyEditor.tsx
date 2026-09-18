"use client";

import { useState } from "react";
import { EyeOff, Trash2 } from "lucide-react";
import {
  DB_PROPERTY_TYPES,
  type Database,
  type DbNumberFormat,
  type DbProperty,
  type DbPropertyConfig,
  type DbPropertyType,
} from "@/lib/api";
import { useDeleteProperty, useUpdateProperty } from "@/hooks/api";
import { Button } from "@/components/ui/button";
import { PROPERTY_TYPE_META } from "./icons";
import { OptionsEditor } from "./OptionsEditor";
import { RelationTargetPicker } from "./RelationTargetPicker";
import { RollupConfig } from "./RollupConfig";
import { MiniSelect } from "../ui/MiniSelect";

// types with a settings section below the type chooser
const CONFIGURABLE = new Set<DbPropertyType>(["number", "date", "select", "multiSelect", "status", "relation", "rollup"]);

const NUMBER_FORMATS: Array<{ value: DbNumberFormat; label: string }> = [
  { value: "number", label: "Number" },
  { value: "integer", label: "Integer" },
  { value: "percent", label: "Percent" },
  { value: "currency", label: "Currency" },
];

/**
 * The property settings panel shown from a column header (and the row
 * panel): rename, change type, type-specific config, hide, delete. Changes
 * save as they are made — there is no "apply" step, like Notion.
 */
export function PropertyEditor({
  database,
  property,
  onHide,
  onDeleted,
}: {
  database: Database;
  property: DbProperty;
  /** hide from the current view; omitted where hiding makes no sense */
  onHide?: () => void;
  onDeleted?: () => void;
}) {
  const update = useUpdateProperty(database.id);
  const remove = useDeleteProperty(database.id);
  const [confirmDelete, setConfirmDelete] = useState(false);

  const save = (body: { name?: string; type?: DbPropertyType; config?: DbPropertyConfig }) =>
    update.mutate({ propertyId: property.id, body });
  const saveConfig = (change: Partial<DbPropertyConfig>) => save({ config: { ...property.config, ...change } });

  return (
    <div className="flex flex-col gap-2 p-1">
      <input
        key={property.id + property.name}
        defaultValue={property.name}
        aria-label="Property name"
        autoFocus
        className="h-8 rounded-md border border-input bg-transparent px-2 text-sm outline-none focus-visible:border-ring dark:bg-input/30"
        onBlur={(e) => {
          const name = e.target.value.trim();
          if (name && name !== property.name) save({ name });
          else e.target.value = property.name;
        }}
        onKeyDown={(e) => e.key === "Enter" && e.currentTarget.blur()}
      />

      <div className="flex items-center justify-between gap-2 px-1 text-xs">
        <span className="text-muted-foreground">Type</span>
        <MiniSelect
          ariaLabel="Property type"
          value={property.type}
          options={DB_PROPERTY_TYPES.map((t) => ({ value: t, label: PROPERTY_TYPE_META[t].label }))}
          onChange={(type) => {
            if (type === property.type) return;
            // a relation needs a target to be useful; default to this database
            save({ type, config: type === "relation" && !property.config.databaseId ? { ...property.config, databaseId: database.id } : property.config });
          }}
          className="w-36"
        />
      </div>
      {CONFIGURABLE.has(property.type) && <div className="h-px bg-border" />}

      {property.type === "number" && (
        <div className="flex flex-col gap-1.5 px-1 text-xs">
          <div className="flex items-center justify-between gap-2">
            <span className="text-muted-foreground">Format</span>
            <MiniSelect
              ariaLabel="Number format"
              value={property.config.format ?? "number"}
              options={NUMBER_FORMATS}
              onChange={(format) => saveConfig({ format })}
              className="w-36"
            />
          </div>
          {property.config.format === "currency" && (
            <label className="flex items-center justify-between gap-2">
              <span className="text-muted-foreground">Currency</span>
              <input
                defaultValue={property.config.currency ?? "USD"}
                maxLength={8}
                aria-label="Currency code"
                className="h-7 w-36 rounded-md border border-input bg-transparent px-1.5 text-xs uppercase outline-none focus-visible:border-ring dark:bg-input/30"
                onBlur={(e) => {
                  const currency = e.target.value.trim().toUpperCase();
                  if (currency && currency !== property.config.currency) saveConfig({ currency });
                }}
              />
            </label>
          )}
        </div>
      )}

      {property.type === "date" && (
        <label className="flex items-center gap-2 px-1 text-xs">
          <input
            type="checkbox"
            checked={Boolean(property.config.includeTime)}
            onChange={(e) => saveConfig({ includeTime: e.target.checked })}
          />
          Include time
        </label>
      )}

      {(property.type === "select" || property.type === "multiSelect" || property.type === "status") && (
        <OptionsEditor
          options={property.config.options ?? []}
          isStatus={property.type === "status"}
          onSave={(options) => saveConfig({ options })}
        />
      )}

      {property.type === "relation" && (
        <RelationTargetPicker
          value={property.config.databaseId}
          currentDatabaseId={database.id}
          onChange={(databaseId) => saveConfig({ databaseId })}
        />
      )}

      {property.type === "rollup" && (
        <RollupConfig
          properties={database.properties}
          config={property.config}
          onChange={(config) => save({ config })}
        />
      )}

      {update.isError && <p className="px-1 text-xs text-destructive">{update.error.message}</p>}

      <div className="h-px bg-border" />
      {onHide && (
        <Button variant="ghost" size="sm" className="justify-start" onClick={onHide}>
          <EyeOff /> Hide in view
        </Button>
      )}
      <Button
        variant={confirmDelete ? "destructive" : "ghost"}
        size="sm"
        className="justify-start"
        disabled={remove.isPending}
        onClick={() => {
          if (!confirmDelete) return setConfirmDelete(true);
          remove.mutate(property.id, { onSuccess: onDeleted });
        }}
      >
        <Trash2 /> {confirmDelete ? "Click again to delete — cells are lost" : "Delete property"}
      </Button>
    </div>
  );
}
