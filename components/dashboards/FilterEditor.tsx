"use client";

// PLAN_12 D3 §12 — defining a dashboard filter.
//
// A filter binds a control to one semantic FIELD of one dataset, and says which
// panels it reaches. That binding is what the server reads on every panel
// request, so this dialog is the only place it can be set — a reader's request
// carries a value and nothing else.

import { useState } from "react";
import { Filter, Plus, Trash2 } from "lucide-react";
import { EmptyState } from "@/components/ops";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { useDatasets } from "@/hooks/api/useDatasets";
import { useSemanticFields } from "@/hooks/api/useAnalytics";
import { cn } from "@/lib/utils";
import type {
  DashboardFilter,
  DashboardPage,
  FilterKind,
  FilterScope,
} from "@/lib/api/endpoints/dashboards";

const KIND_LABEL: Record<FilterKind, string> = {
  dropdown: "Dropdown (one value)",
  multi_select: "Multi-select",
  checkbox: "Checkboxes",
  radio: "Radio (one value)",
  search: "Search text",
  date_range: "Date range",
  number_range: "Number range",
  slider: "Slider",
};

/** A range or search control over a text dimension is a control that never matches. */
const KINDS_FOR_TYPE = (semanticType: string | undefined): FilterKind[] => {
  if (semanticType === "date" || semanticType === "datetime") return ["date_range"];
  if (semanticType === "number" || semanticType === "currency" || semanticType === "percentage") {
    return ["number_range", "slider", "dropdown"];
  }
  return ["dropdown", "multi_select", "checkbox", "radio", "search"];
};

function FilterForm({
  value,
  pages,
  onChange,
}: {
  value: DashboardFilter;
  pages: DashboardPage[];
  onChange: (next: DashboardFilter) => void;
}) {
  const datasetsQuery = useDatasets();
  const fieldsQuery = useSemanticFields(value.datasetId ?? "");
  const datasets = datasetsQuery.data?.items ?? [];
  const fields = (fieldsQuery.data?.items ?? []).filter((f) => !f.hidden && !f.sensitive);
  const boundField = fields.find((f) => f.key === value.field);
  const allowedKinds = KINDS_FOR_TYPE(boundField?.semanticType);

  const set = (patch: Partial<DashboardFilter>) => onChange({ ...value, ...patch });

  return (
    <div className="space-y-3 rounded-lg border border-border bg-elev-2 p-3.5">
      <div className="grid gap-2 sm:grid-cols-2">
        <div className="space-y-1.5">
          <Label className="text-[11px] font-normal text-fg-subtle">Label</Label>
          <Input
            value={value.label}
            onChange={(e) => set({ label: e.target.value })}
            placeholder="Branch"
            className="h-8 text-xs"
          />
        </div>
        <div className="space-y-1.5">
          <Label className="text-[11px] font-normal text-fg-subtle">Dataset</Label>
          <Select
            value={value.datasetId || null}
            onValueChange={(v) => set({ datasetId: v ?? "", field: "" })}
          >
            <SelectTrigger className="h-8 w-full text-xs">
              <SelectValue placeholder="Pick a dataset" />
            </SelectTrigger>
            <SelectContent>
              {datasets.map((dataset) => (
                <SelectItem key={dataset.id} value={dataset.id}>
                  {dataset.label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
      </div>

      <div className="grid gap-2 sm:grid-cols-2">
        <div className="space-y-1.5">
          <Label className="text-[11px] font-normal text-fg-subtle">Field</Label>
          <Select
            value={value.field || null}
            onValueChange={(v) => {
              const next = fields.find((f) => f.key === v);
              const kinds = KINDS_FOR_TYPE(next?.semanticType);
              set({
                field: v ?? "",
                // Keep the control if it still makes sense for the new field's
                // type; a date range over a text column matches nothing.
                kind: kinds.includes(value.kind) ? value.kind : kinds[0]!,
              });
            }}
          >
            <SelectTrigger className="h-8 w-full text-xs">
              <SelectValue placeholder={value.datasetId ? "Pick a field" : "Pick a dataset first"} />
            </SelectTrigger>
            <SelectContent>
              {fields.map((field) => (
                <SelectItem key={field.key} value={field.key}>
                  {field.label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
        <div className="space-y-1.5">
          <Label className="text-[11px] font-normal text-fg-subtle">Control</Label>
          <Select value={value.kind} onValueChange={(v) => set({ kind: (v as FilterKind) ?? "dropdown" })}>
            <SelectTrigger className="h-8 w-full text-xs">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {allowedKinds.map((kind) => (
                <SelectItem key={kind} value={kind}>
                  {KIND_LABEL[kind]}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
      </div>

      <div className="space-y-1.5">
        <Label className="text-[11px] font-normal text-fg-subtle">Applies to</Label>
        <Select
          value={value.scope.type}
          onValueChange={(v) => {
            const type = (v ?? "dashboard") as FilterScope["type"];
            const scope: FilterScope =
              type === "page"
                ? { type: "page", pageId: pages[0]?.id ?? "overview" }
                : type === "panels"
                  ? { type: "panels", panelIds: [] }
                  : { type: "dashboard" };
            set({ scope });
          }}
        >
          <SelectTrigger className="h-8 w-full text-xs">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="dashboard">Every page</SelectItem>
            <SelectItem value="page">One page</SelectItem>
            <SelectItem value="panels">Chosen panels</SelectItem>
          </SelectContent>
        </Select>

        {value.scope.type === "page" && (
          <Select
            value={value.scope.pageId}
            onValueChange={(v) => v && set({ scope: { type: "page", pageId: v } })}
          >
            <SelectTrigger className="h-8 w-full text-xs">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {pages.map((page) => (
                <SelectItem key={page.id} value={page.id}>
                  {page.name}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        )}

        {value.scope.type === "panels" && (
          <div className="flex flex-wrap gap-1.5">
            {pages.flatMap((page) =>
              page.panels.map((panel) => {
                const scope = value.scope as { type: "panels"; panelIds: string[] };
                const on = scope.panelIds.includes(panel.id);
                return (
                  <button
                    key={panel.id}
                    type="button"
                    onClick={() =>
                      set({
                        scope: {
                          type: "panels",
                          panelIds: on
                            ? scope.panelIds.filter((p) => p !== panel.id)
                            : [...scope.panelIds, panel.id],
                        },
                      })
                    }
                    className={cn(
                      "cursor-pointer rounded-md border px-2 py-1 text-[11px] transition-colors duration-200",
                      on ? "border-border-strong bg-elev-3 text-foreground" : "border-border text-fg-subtle hover:text-foreground",
                    )}
                  >
                    {panel.title || panel.id.slice(0, 6)}
                  </button>
                );
              }),
            )}
          </div>
        )}
      </div>

      <p className="text-[11px] text-fg-subtle">
        Values come from the field itself — the control lists what the data actually contains, so it
        stays right as the data changes.
      </p>
    </div>
  );
}

export function FilterEditor({
  open,
  onOpenChange,
  filters,
  pages,
  onSave,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  filters: DashboardFilter[];
  pages: DashboardPage[];
  onSave: (filters: DashboardFilter[]) => void;
}) {
  const [draft, setDraft] = useState<DashboardFilter[]>(filters);

  // Re-seed each time the dialog opens; editing is a transaction that Cancel
  // throws away rather than a live binding to the document.
  const openChange = (next: boolean) => {
    if (next) setDraft(filters);
    onOpenChange(next);
  };

  const add = () =>
    setDraft((current) => [
      ...current,
      {
        id: crypto.randomUUID().slice(0, 8),
        label: `Filter ${current.length + 1}`,
        kind: "dropdown",
        datasetId: "",
        field: "",
        scope: { type: "dashboard" },
      },
    ]);

  const incomplete = draft.filter((f) => !f.datasetId || !f.field || !f.label.trim());

  return (
    <Dialog open={open} onOpenChange={openChange}>
      <DialogContent className="sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>Filters</DialogTitle>
          <DialogDescription>
            A filter narrows every panel it reaches that reads the same dataset. Panels on another
            dataset say so rather than quietly ignoring it.
          </DialogDescription>
        </DialogHeader>

        <div className="max-h-[55vh] space-y-3 overflow-y-auto pr-1">
          {draft.length === 0 && (
            <EmptyState
              className="py-8"
              icon={<Filter />}
              title="No filters yet"
              description="Add one to let readers narrow this dashboard without editing it."
            />
          )}
          {draft.map((filter, index) => (
            <div key={filter.id} className="space-y-1.5">
              <div className="flex items-center justify-between">
                <p className="truncate text-xs font-medium text-foreground">
                  {filter.label || "Untitled filter"}
                </p>
                <Button
                  variant="ghost"
                  size="sm"
                  className="text-error"
                  onClick={() => setDraft((current) => current.filter((_, i) => i !== index))}
                >
                  <Trash2 className="size-3.5" />
                </Button>
              </div>
              <FilterForm
                value={filter}
                pages={pages}
                onChange={(next) =>
                  setDraft((current) => current.map((f, i) => (i === index ? next : f)))
                }
              />
            </div>
          ))}
          <Button variant="outline" size="sm" onClick={add}>
            <Plus className="mr-2 size-4" />
            Add filter
          </Button>
        </div>

        <DialogFooter>
          {incomplete.length > 0 && (
            <span className="mr-auto tabular-nums text-[11px] text-warn">
              {incomplete.length} filter{incomplete.length > 1 ? "s" : ""} still needs a dataset and a field
            </span>
          )}
          <Button variant="outline" size="sm" onClick={() => openChange(false)}>
            Cancel
          </Button>
          <Button
            size="sm"
            disabled={incomplete.length > 0}
            onClick={() => {
              onSave(draft);
              onOpenChange(false);
            }}
          >
            Save filters
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
