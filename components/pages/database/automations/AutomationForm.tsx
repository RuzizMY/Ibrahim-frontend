"use client";

import { useState } from "react";
import type { Database, DbAutomation, DbAutomationTrigger, DbFilterGroup, DbMutation } from "@/lib/api";
import { useCreateAutomation, useUpdateAutomation } from "@/hooks/api";
import { Button } from "@/components/ui/button";
import { completeFilter, toRootGroup } from "@/lib/page-database/filter-tree";
import { isMutable, summarizeAutomation } from "@/lib/page-database/mutations";
import { CellValueInput } from "../cells/CellValueInput";
import { errorMessage } from "../errors";
import { FilterBuilder } from "../filters/FilterBuilder";
import { MutationListEditor, isMutationComplete } from "../actions/MutationListEditor";
import { MiniSelect } from "../ui/MiniSelect";
import { useWorkspaceMembers } from "../useWorkspaceMembers";

const LIST_TYPES = new Set(["multiSelect", "person", "relation"]);

/**
 * Create or edit one automation: trigger (row created / property changes,
 * optionally "to" a value), an optional condition built with the view filter
 * builder, and the property changes to make. The summary line previews it in
 * words as it is edited.
 */
export function AutomationForm({
  database,
  initial,
  onDone,
}: {
  database: Database;
  initial?: DbAutomation;
  onDone: () => void;
}) {
  const create = useCreateAutomation(database.id);
  const update = useUpdateAutomation(database.id);
  const { nameOf } = useWorkspaceMembers();
  const properties = database.properties;
  const watchable = properties.filter((p) => isMutable(p.type));

  const [name, setName] = useState(initial?.name ?? "");
  const [trigger, setTrigger] = useState<DbAutomationTrigger>(initial?.trigger ?? { type: "rowCreated" });
  const [useCondition, setUseCondition] = useState(Boolean(initial?.condition));
  const [condition, setCondition] = useState<DbFilterGroup>(toRootGroup(initial?.condition));
  const [actions, setActions] = useState<DbMutation[]>(initial?.actions ?? []);
  const [error, setError] = useState<string | null>(null);

  const conditionNode = useCondition ? completeFilter(condition, properties) : null;
  const draft = { trigger, condition: conditionNode, actions };
  const summary = summarizeAutomation(draft, properties, { memberName: nameOf });
  const watched = trigger.type === "propertyChanged" ? properties.find((p) => p.id === trigger.propertyId) : undefined;

  const problem = (() => {
    if (trigger.type === "propertyChanged") {
      if (!watched) return "Choose the property to watch.";
      if (trigger.to === null) return "Pick the value it changes to, or untick “to”.";
    }
    if (actions.length === 0) return "Add at least one change.";
    if (!actions.every((m) => isMutationComplete(m, properties))) return "Finish every change — some are missing a value.";
    return null;
  })();

  const save = () => {
    if (problem) return setError(problem);
    const body = {
      name: (name.trim() || summary).slice(0, 200),
      trigger,
      condition: conditionNode,
      actions,
    };
    const opts = { onSuccess: onDone, onError: (err: unknown) => setError(errorMessage(err)) };
    if (initial) update.mutate({ automationId: initial.id, body }, opts);
    else create.mutate(body, opts);
  };

  return (
    <div className="flex flex-col gap-4">
      <label className="flex flex-col gap-1 text-xs text-muted-foreground">
        Name
        <input
          value={name}
          onChange={(e) => setName(e.target.value)}
          placeholder={summary}
          maxLength={200}
          className="h-8 rounded-md border border-input bg-transparent px-2 text-sm text-foreground outline-none focus-visible:border-ring dark:bg-input/30"
        />
      </label>

      <fieldset className="flex flex-col gap-1.5">
        <legend className="mb-1 text-xs font-medium text-muted-foreground">When</legend>
        <MiniSelect
          ariaLabel="Trigger"
          value={trigger.type}
          options={[
            { value: "rowCreated", label: "A row is created" },
            { value: "propertyChanged", label: "A property changes" },
          ]}
          onChange={(type) =>
            setTrigger(
              type === "rowCreated" ? { type } : { type, propertyId: watchable[0]?.id ?? "" },
            )
          }
          className="w-full"
        />
        {trigger.type === "propertyChanged" && (
          <div className="grid grid-cols-[1fr_1fr] gap-1.5">
            <MiniSelect
              ariaLabel="Property to watch"
              value={trigger.propertyId || null}
              options={watchable.map((p) => ({ value: p.id, label: p.name }))}
              onChange={(propertyId) => setTrigger({ type: "propertyChanged", propertyId })}
              className="w-full"
            />
            {watched && (
              <div className="flex min-w-0 items-center gap-1.5">
                <label className="flex shrink-0 items-center gap-1 text-xs text-muted-foreground">
                  <input
                    type="checkbox"
                    checked={trigger.to !== undefined}
                    onChange={(e) =>
                      setTrigger(
                        e.target.checked
                          ? { ...trigger, to: watched.type === "checkbox" ? true : null }
                          : { type: "propertyChanged", propertyId: trigger.propertyId },
                      )
                    }
                  />
                  to
                </label>
                {trigger.to !== undefined && (
                  <div className="min-w-0 flex-1">
                    <CellValueInput
                      key={watched.id}
                      databaseId={database.id}
                      property={watched}
                      value={trigger.to ?? undefined}
                      // "to" on a list property means "now contains this one"
                      list={LIST_TYPES.has(watched.type) ? "one" : "many"}
                      onChange={(to) => setTrigger({ ...trigger, to: to ?? null })}
                    />
                  </div>
                )}
              </div>
            )}
          </div>
        )}
      </fieldset>

      <fieldset className="flex flex-col gap-1.5">
        <legend className="mb-1 text-xs font-medium text-muted-foreground">Only if (optional)</legend>
        <label className="flex items-center gap-2 text-xs">
          <input type="checkbox" checked={useCondition} onChange={(e) => setUseCondition(e.target.checked)} />
          The row matches a filter after the change
        </label>
        {useCondition && (
          <div className="rounded-md border border-border/60">
            <FilterBuilder databaseId={database.id} properties={properties} value={condition} onChange={setCondition} />
          </div>
        )}
      </fieldset>

      <fieldset className="flex flex-col gap-1.5">
        <legend className="mb-1 text-xs font-medium text-muted-foreground">Then</legend>
        <MutationListEditor databaseId={database.id} properties={properties} value={actions} onChange={setActions} />
      </fieldset>

      <p className="rounded-md bg-muted/40 px-2 py-1.5 text-xs text-muted-foreground">{summary}</p>
      {error && (
        <p role="alert" className="text-xs text-destructive">
          {error}
        </p>
      )}
      <div className="flex justify-end gap-2">
        <Button variant="ghost" onClick={onDone}>
          Cancel
        </Button>
        <Button onClick={save} disabled={create.isPending || update.isPending}>
          {initial ? "Save automation" : "Create automation"}
        </Button>
      </div>
    </div>
  );
}
