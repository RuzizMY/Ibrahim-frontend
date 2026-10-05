"use client";

// CLICKUP.md §4.1 — ClickUp's part of the Create dialog: which list the task goes
// into, and whether that list has the URL custom field that holds the case link.
// ClickUp's API cannot create a custom field, so a list without one gets the two
// clicks that fix it in ClickUp and a Re-check — never a silent fallback to a tag
// per case, which would flood the space's tag picker.
import type { UseQueryResult } from "@tanstack/react-query";
import { RefreshCw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Notice } from "@/components/ops";
import { toast } from "@/components/api/toast";
import { isApiError } from "@/lib/api";
import type { ClickUpTargetDescription } from "@/lib/api/endpoints/trackers";
import { useSaveClickUpCaseLinkField, useSetTrackerDefaultTarget, useTrackerTargets } from "@/hooks/api/useTrackers";

const DETECT = "__detect";

export function ClickUpTargetPicker({
  connectorId,
  listId,
  onList,
  isDefault,
  described,
}: {
  connectorId: string;
  listId: string;
  onList: (id: string) => void;
  /** is the picked list already the connector's default */
  isDefault: boolean;
  described: UseQueryResult<ClickUpTargetDescription>;
}) {
  const targets = useTrackerTargets(connectorId);
  const saveField = useSaveClickUpCaseLinkField();
  const setDefault = useSetTrackerDefaultTarget();
  const d = described.data;
  const items = targets.data?.items ?? [];

  const pickField = async (fieldId: string) => {
    try {
      await saveField.mutateAsync({ connectorId, listId, caseLinkFieldId: fieldId });
    } catch (err) {
      toast.error(isApiError(err) ? err.message : "Could not save the field");
    }
  };
  const makeDefault = async () => {
    try {
      await setDefault.mutateAsync({ connectorId, config: { defaultListId: listId } });
      toast.success("This list is now preselected");
    } catch (err) {
      toast.error(isApiError(err) ? err.message : "Could not save the default");
    }
  };

  return (
    <>
      <div className="space-y-1.5">
        <div className="flex items-center justify-between">
          <Label>List</Label>
          {listId && !isDefault && d && (
            <button type="button" onClick={makeDefault} disabled={setDefault.isPending} className="text-[11px] text-fg-subtle hover:text-foreground">
              Preselect this next time
            </button>
          )}
        </div>
        <Select value={listId} onValueChange={(v) => onList(v ?? "")}>
          <SelectTrigger className="w-full text-sm">
            <SelectValue>
              {(v: string) => {
                const t = items.find((x) => x.id === v);
                return t ? `${t.hint} / ${t.name}` : (d?.path ?? (targets.isLoading ? "Loading…" : v ? `list ${v}` : "Pick a list"));
              }}
            </SelectValue>
          </SelectTrigger>
          <SelectContent>
            {items.map((t) => (
              <SelectItem key={t.id} value={t.id}>
                <span className="text-fg-subtle">{t.hint} /</span> {t.name}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>

      {targets.error && <Notice tone="error">{isApiError(targets.error) ? targets.error.message : "Could not list ClickUp lists"}</Notice>}
      {described.error && <Notice tone="error">{isApiError(described.error) ? described.error.message : "Could not read the list"}</Notice>}

      {d && !d.ready && (
        <Notice tone="warn">
          <p>
            {d.name} has no URL custom field for the case link. A task needs one: it is the way back to this case, and how a
            retried create finds the task it already made.
          </p>
          <p className="mt-1">
            In ClickUp: + Add field → Website → name it “{d.caseLinkName}”. Create it on the space so every list gets it.
            {d.urlFields.length > 0 ? " Or use a URL field the list already has:" : ""}
          </p>
          <div className="mt-2 flex flex-wrap items-center gap-2">
            {d.urlFields.map((f) => (
              <Button key={f.id} size="sm" variant="outline" onClick={() => pickField(f.id)} disabled={saveField.isPending}>
                Use “{f.name}”
              </Button>
            ))}
            <Button size="sm" variant="outline" onClick={() => described.refetch()} disabled={described.isFetching} className="gap-1.5">
              <RefreshCw className={described.isFetching ? "size-3.5 animate-spin" : "size-3.5"} />
              Re-check
            </Button>
          </div>
        </Notice>
      )}
      {d?.problems.map((p) => (
        <Notice key={p} tone="warn">
          {p}
        </Notice>
      ))}

      {d?.ready && (
        <div className="flex items-center justify-between gap-2 text-[11px] text-fg-subtle">
          <span className="min-w-0 truncate">
            Case link → {d.caseLinkField?.name}
            {d.prioritiesEnabled ? "" : " · priorities are off in this space, so the task gets none"}
          </span>
          {/* only a choice when the list has more than one URL field */}
          {d.urlFields.length > 1 && (
            <Select
              value={d.stored ? (d.caseLinkField?.id ?? DETECT) : DETECT}
              onValueChange={(v) => void pickField(!v || v === DETECT ? "" : v)}
            >
              <SelectTrigger className="h-7 w-40 shrink-0 text-xs" disabled={saveField.isPending}>
                <SelectValue>{(v: string) => (v === DETECT ? "By name" : (d.urlFields.find((f) => f.id === v)?.name ?? "By name"))}</SelectValue>
              </SelectTrigger>
              <SelectContent>
                <SelectItem value={DETECT}>By name (“{d.caseLinkName}”)</SelectItem>
                {d.urlFields.map((f) => (
                  <SelectItem key={f.id} value={f.id}>
                    {f.name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          )}
        </div>
      )}
    </>
  );
}
