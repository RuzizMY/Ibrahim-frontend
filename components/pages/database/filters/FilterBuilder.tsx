"use client";

import { Plus, Trash2 } from "lucide-react";
import type { DbFilterCondition, DbFilterGroup, DbFilterNode, DbProperty, DbRelatedPage } from "@/lib/api";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import {
  appendAt,
  childrenOf,
  conjunctionOf,
  isGroup,
  makeGroup,
  removeAt,
  setConjunctionAt,
  updateAt,
  type Conjunction,
} from "@/lib/page-database/filter-tree";
import {
  newCondition,
  operatorLabel,
  operatorsFor,
  valueEditorFor,
  withOperator,
} from "@/lib/page-database/operators";
import { MiniSelect } from "../ui/MiniSelect";
import { FilterValueInput } from "./FilterValueInput";
import { filterableFields, type Field } from "./fields";

// Backend limit is depth 4 counting the root; leave room for the root group.
const MAX_NESTING = 2;

/**
 * Nested AND/OR filter builder over a root group. Pure UI over the
 * filter-tree helpers: every edit produces a new tree via `onChange`.
 */
export function FilterBuilder({
  databaseId,
  properties,
  value,
  onChange,
  relatedPages,
}: {
  databaseId: string;
  properties: DbProperty[];
  value: DbFilterGroup;
  onChange: (next: DbFilterGroup) => void;
  relatedPages?: Record<string, DbRelatedPage>;
}) {
  const fields = filterableFields(properties);
  return (
    <div className="flex flex-col gap-2 p-1">
      {childrenOf(value).length === 0 && (
        <p className="px-1 text-xs text-muted-foreground">No filters applied to this view.</p>
      )}
      <GroupBody
        databaseId={databaseId}
        root={value}
        group={value}
        path={[]}
        depth={0}
        fields={fields}
        onChange={onChange}
        relatedPages={relatedPages}
      />
    </div>
  );
}

function GroupBody({
  databaseId,
  root,
  group,
  path,
  depth,
  fields,
  onChange,
  relatedPages,
}: {
  databaseId: string;
  root: DbFilterGroup;
  group: DbFilterGroup;
  path: number[];
  depth: number;
  fields: Field[];
  onChange: (next: DbFilterGroup) => void;
  relatedPages?: Record<string, DbRelatedPage>;
}) {
  const conj = conjunctionOf(group);
  const kids = childrenOf(group);
  const first = fields[0];

  const lead = (i: number) => {
    if (i === 0) return <span className="px-1 text-xs text-muted-foreground">Where</span>;
    if (i === 1) {
      return (
        <MiniSelect<Conjunction>
          ariaLabel="Combine conditions with"
          value={conj}
          options={[
            { value: "and", label: "And" },
            { value: "or", label: "Or" },
          ]}
          onChange={(c) => onChange(setConjunctionAt(root, path, c))}
          className="w-full"
        />
      );
    }
    return <span className="px-1 text-xs text-muted-foreground">{conj === "and" ? "And" : "Or"}</span>;
  };

  return (
    <div className="flex flex-col gap-1.5">
      {kids.map((node, i) => (
        <div key={i} className="grid grid-cols-[3.75rem_1fr] items-start gap-1.5">
          <div className="pt-0.5">{lead(i)}</div>
          {isGroup(node) ? (
            <div className="rounded-md border border-border/70 bg-muted/20 p-1.5">
              <GroupBody
                databaseId={databaseId}
                root={root}
                group={node}
                path={[...path, i]}
                depth={depth + 1}
                fields={fields}
                onChange={onChange}
                relatedPages={relatedPages}
              />
              <div className="mt-1 flex justify-end">
                <Button variant="ghost" size="xs" onClick={() => onChange(removeAt(root, [...path, i]))}>
                  <Trash2 /> Remove group
                </Button>
              </div>
            </div>
          ) : (
            <ConditionRow
              databaseId={databaseId}
              condition={node as DbFilterCondition}
              fields={fields}
              relatedPages={relatedPages}
              onChange={(next) => onChange(updateAt(root, [...path, i], () => next))}
              onRemove={() => onChange(removeAt(root, [...path, i]))}
            />
          )}
        </div>
      ))}
      <div className="flex flex-wrap gap-1">
        <Button
          variant="ghost"
          size="xs"
          disabled={!first}
          onClick={() => onChange(appendAt(root, path, newCondition(first.id, first.kind)))}
        >
          <Plus /> Add filter
        </Button>
        {depth < MAX_NESTING && first && (
          <Button
            variant="ghost"
            size="xs"
            onClick={() =>
              onChange(appendAt(root, path, makeGroup(conj === "and" ? "or" : "and", [newCondition(first.id, first.kind)])))
            }
          >
            <Plus /> Add filter group
          </Button>
        )}
      </div>
    </div>
  );
}

function ConditionRow({
  databaseId,
  condition,
  fields,
  onChange,
  onRemove,
  relatedPages,
}: {
  databaseId: string;
  condition: DbFilterCondition;
  fields: Field[];
  onChange: (next: DbFilterNode) => void;
  onRemove: () => void;
  relatedPages?: Record<string, DbRelatedPage>;
}) {
  const field = fields.find((f) => f.id === condition.property);
  if (!field) {
    return (
      <div className="flex items-center justify-between gap-1 text-xs text-muted-foreground">
        This property was deleted.
        <Button variant="ghost" size="icon-xs" aria-label="Remove filter" onClick={onRemove}>
          <Trash2 />
        </Button>
      </div>
    );
  }
  const editor = valueEditorFor(field.kind, condition.operator);
  return (
    <div className={cn("grid items-center gap-1", editor === "none" ? "grid-cols-[1fr_1fr_auto]" : "grid-cols-[1fr_1fr_1.2fr_auto]")}>
      <MiniSelect
        ariaLabel="Filter property"
        value={condition.property}
        options={fields.map((f) => ({ value: f.id, label: f.label }))}
        onChange={(id) => {
          const f = fields.find((x) => x.id === id);
          if (f && id !== condition.property) onChange(newCondition(f.id, f.kind));
        }}
        className="w-full"
      />
      <MiniSelect
        ariaLabel="Filter operator"
        value={condition.operator}
        options={operatorsFor(field.kind).map((op) => ({ value: op, label: operatorLabel(field.kind, op) }))}
        onChange={(op) => onChange(withOperator(condition, field.kind, op))}
        className="w-full"
      />
      {editor !== "none" && (
        <FilterValueInput
          databaseId={databaseId}
          field={field}
          editor={editor}
          condition={condition}
          relatedPages={relatedPages}
          onChange={(value) => onChange(value === undefined ? { property: condition.property, operator: condition.operator } : { ...condition, value })}
        />
      )}
      <Button variant="ghost" size="icon-xs" aria-label="Remove filter" onClick={onRemove}>
        <Trash2 />
      </Button>
    </div>
  );
}
