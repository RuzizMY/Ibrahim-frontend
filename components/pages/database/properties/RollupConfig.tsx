"use client";

import { DB_ROLLUP_FUNCTIONS, type DbProperty, type DbPropertyConfig } from "@/lib/api";
import { useDatabase } from "@/hooks/api";
import { ROLLUP_LABELS } from "@/lib/page-database/format";
import { MiniSelect } from "../ui/MiniSelect";

/** Rollup = (a relation on this database) × (a property of its target) × (an aggregate). */
export function RollupConfig({
  properties,
  config,
  onChange,
}: {
  properties: DbProperty[];
  config: DbPropertyConfig;
  onChange: (config: DbPropertyConfig) => void;
}) {
  const relations = properties.filter((p) => p.type === "relation");
  const relation = relations.find((p) => p.id === config.relationPropertyId);
  const { data: target } = useDatabase(relation?.config.databaseId);
  const targetProps = (target?.properties ?? []).filter((p) => p.type !== "rollup");

  if (relations.length === 0) {
    return <p className="px-1 text-xs text-muted-foreground">Add a relation property first — a rollup aggregates over one.</p>;
  }

  return (
    <div className="grid grid-cols-[5.5rem_1fr] items-center gap-x-2 gap-y-1.5 px-1 text-xs">
      <span className="text-muted-foreground">Relation</span>
      <MiniSelect
        ariaLabel="Rollup relation"
        value={config.relationPropertyId}
        options={relations.map((p) => ({ value: p.id, label: p.name }))}
        onChange={(relationPropertyId) => onChange({ ...config, relationPropertyId, targetPropertyId: undefined })}
        className="w-full"
      />
      <span className="text-muted-foreground">Property</span>
      <MiniSelect
        ariaLabel="Rollup target property"
        value={config.targetPropertyId}
        disabled={!relation}
        placeholder={relation ? "Select…" : "Pick a relation"}
        options={targetProps.map((p) => ({ value: p.id, label: p.name }))}
        onChange={(targetPropertyId) => onChange({ ...config, targetPropertyId })}
        className="w-full"
      />
      <span className="text-muted-foreground">Calculate</span>
      <MiniSelect
        ariaLabel="Rollup function"
        value={config.function ?? "showOriginal"}
        options={DB_ROLLUP_FUNCTIONS.map((f) => ({ value: f, label: ROLLUP_LABELS[f] }))}
        onChange={(fn) => onChange({ ...config, function: fn })}
        className="w-full"
      />
    </div>
  );
}
