"use client";

// The Explore → dashboard bridge.
//
// A question answered in Explore used to stop there: charting it meant opening
// a dashboard and rebuilding the same dimensions, metrics and filters in the
// panel editor. This saves the query that was just run as an inline panel — the
// same model, so the panel asks exactly what the reader saw answered — and
// suggests the form that fits its shape.

import { useMemo, useState } from "react";
import Link from "next/link";
import { CheckCircle2, Loader2 } from "lucide-react";
import { Badge } from "@/components/ui/badge";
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
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { toast } from "@/components/api/toast";
import { DEFAULT_LAYOUT, LAYOUT_FOR } from "@/components/dashboards/AddPanelDialog";
import { nextFreeRow, pagesOf } from "@/components/dashboards/useDashboardEditor";
import { suggestVizTypes } from "@/components/viz/suggest";
import { useCreateDashboard, useDashboards, useUpdateDashboard } from "@/hooks/api/useDashboards";
import { api, isApiError } from "@/lib/api";
import type { AnalyticsQuery, AnalyticsResult, SemanticField } from "@/lib/api/endpoints/analytics";
import type { Panel } from "@/lib/api/endpoints/dashboards";
import type { VizQueryModel } from "@/lib/api/endpoints/visualizations";
import { cn } from "@/lib/utils";
import type { VizType } from "@/lib/viz-types";

const NEW = "__new";
const DATE_TYPES = new Set(["date", "datetime"]);

export function SaveAsPanelDialog({
  open,
  onOpenChange,
  query,
  result,
  fields,
  datasetLabel,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** the query that produced `result` — not whatever the form says now */
  query: AnalyticsQuery;
  result: AnalyticsResult;
  fields: Map<string, SemanticField>;
  datasetLabel?: string;
}) {
  const dashboardsQuery = useDashboards({ limit: 100 });
  const create = useCreateDashboard();
  const update = useUpdateDashboard();

  const dimensions = useMemo(() => query.dimensions ?? [], [query.dimensions]);
  const metrics = useMemo(() => query.metrics ?? [], [query.metrics]);

  const suggestions = useMemo(() => {
    const first = dimensions[0];
    const firstKey = first ? (first.alias ?? first.field) : null;
    return suggestVizTypes({
      dimensions: dimensions.length,
      metrics: metrics.length,
      timeSeries: !!first && (!!first.granularity || DATE_TYPES.has(fields.get(first.field)?.semanticType ?? "")),
      // A truncated result has not seen every category, so it cannot vouch for "few".
      categories:
        firstKey && !result.truncated ? new Set(result.rows.map((row) => String(row[firstKey]))).size : null,
    });
  }, [dimensions, metrics, fields, result]);

  const [picked, setPicked] = useState<VizType | null>(null);
  const [title, setTitle] = useState("");
  const [target, setTarget] = useState("");
  const [newName, setNewName] = useState("");
  const [saving, setSaving] = useState(false);
  const [savedTo, setSavedTo] = useState<{ id: string; name: string } | null>(null);

  const chosen = suggestions.find((s) => s.def.type === picked) ?? suggestions[0];
  const dashboards = (dashboardsQuery.data?.items ?? []).filter(
    (d) => d.access === undefined || d.access === "edit" || d.access === "admin",
  );

  const defaultTitle =
    [...metrics, ...dimensions]
      .slice(0, 2)
      .map((item) => fields.get(item.field)?.label ?? item.field)
      .join(" by ") ||
    datasetLabel ||
    "Panel";

  const close = () => {
    onOpenChange(false);
    setPicked(null);
    setTitle("");
    setTarget("");
    setNewName("");
    setSavedTo(null);
  };

  const canSave = !!chosen && !saving && (target === NEW ? newName.trim() !== "" : target !== "");

  const save = async () => {
    if (!chosen) return;
    const { def } = chosen;
    const name = title.trim() || defaultTitle;
    // `datasetId` sits beside the model on the viz; `variables` arrive per
    // request from the dashboard — neither is part of what a panel stores.
    const { datasetId, variables: _variables, ...model } = query;
    const panel: Panel = {
      id: crypto.randomUUID(),
      title: name,
      // matches the backend's createVizSchema — the panel carries a full viz config
      inline: {
        name,
        description: "",
        type: def.type,
        queryMode: "dataset",
        datasetId,
        xKey: dimensions[0] ? (dimensions[0].alias ?? dimensions[0].field) : "",
        seriesKeys: metrics.map((m) => m.alias ?? m.field),
        compare: "overlay",
        graph: null,
        config: def.defaults,
        query: model satisfies VizQueryModel,
      },
      layout: { x: 0, y: 0, ...(LAYOUT_FOR[def.type] ?? DEFAULT_LAYOUT) },
    };

    setSaving(true);
    try {
      if (target === NEW) {
        const created = await create.mutateAsync({
          name: newName.trim(),
          pages: [{ id: "overview", name: "Overview", order: 0, panels: [panel] }],
        });
        setSavedTo({ id: created.id, name: created.name });
      } else {
        // Read the dashboard as it is NOW: the list row may be minutes old, and
        // a PATCH of `pages` replaces every panel on it.
        const current = await api.dashboards.get(target);
        const pages = pagesOf(current);
        const first = pages[0];
        if (!first) throw new Error("dashboard has no page");
        const placed = { ...panel, layout: { ...panel.layout, y: nextFreeRow(first.panels) } };
        await update.mutateAsync({
          id: target,
          body: { pages: pages.map((page) => (page === first ? { ...page, panels: [...page.panels, placed] } : page)) },
        });
        setSavedTo({ id: current.id, name: current.name });
      }
    } catch (err) {
      toast.error(isApiError(err) ? err.message : "The panel could not be saved");
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={(next) => (next ? onOpenChange(true) : close())}>
      <DialogContent className="sm:max-w-xl">
        <DialogHeader>
          <DialogTitle>Save as a dashboard panel</DialogTitle>
          <DialogDescription>
            The panel keeps this query — its grouping, measures, filters and time range — and asks it
            again every time the dashboard loads or refreshes.
          </DialogDescription>
        </DialogHeader>

        {savedTo ? (
          <>
            <div className="flex items-start gap-3 rounded-md border border-border bg-elev-2 p-3 text-sm">
              <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-ok" />
              <p>
                Added to <span className="font-medium">{savedTo.name}</span>. Move, resize or restyle it
                there.
              </p>
            </div>
            <DialogFooter>
              <Button variant="outline" onClick={close}>
                Keep exploring
              </Button>
              <Button render={<Link href={`/dashboards?id=${savedTo.id}`} />}>
                Open dashboard
              </Button>
            </DialogFooter>
          </>
        ) : (
          <>
            <div className="space-y-4">
              <div className="space-y-1.5">
                <Label className="text-xs">Title</Label>
                <Input
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  placeholder={defaultTitle}
                  className="h-8 text-xs"
                />
              </div>

              <div className="space-y-1.5">
                <Label className="text-xs">Display</Label>
                <div className="grid grid-cols-3 gap-2 sm:grid-cols-5">
                  {suggestions.map((suggestion, index) => {
                    const Icon = suggestion.def.icon;
                    const active = chosen?.def.type === suggestion.def.type;
                    return (
                      <button
                        key={suggestion.def.type}
                        type="button"
                        title={suggestion.reason ?? suggestion.def.hint}
                        onClick={() => setPicked(suggestion.def.type)}
                        className={cn(
                          "relative flex cursor-pointer flex-col items-center gap-2 rounded-lg border px-2 py-3 transition-colors duration-200",
                          active
                            ? "border-border-strong bg-elev-3 text-foreground"
                            : "border-border text-fg-subtle hover:text-foreground",
                        )}
                      >
                        <Icon className="size-5" />
                        <span className="text-[11px] leading-tight">{suggestion.def.label}</span>
                        {index === 0 && (
                          <Badge variant="outline" className="absolute -top-2 right-1 bg-background px-1 text-[10px]">
                            Suggested
                          </Badge>
                        )}
                      </button>
                    );
                  })}
                </div>
                {chosen && (
                  <p className="text-[11px] text-muted-foreground">{chosen.reason ?? chosen.def.hint}</p>
                )}
              </div>

              <div className="space-y-1.5">
                <Label className="text-xs">Dashboard</Label>
                <Select value={target || null} onValueChange={(v) => setTarget(v ?? "")}>
                  <SelectTrigger className="h-8 w-full text-xs">
                    <SelectValue placeholder={dashboardsQuery.isLoading ? "Loading…" : "Pick a dashboard"}>
                      {(value) =>
                        value === NEW
                          ? "New dashboard"
                          : (dashboards.find((d) => d.id === value)?.name ?? null)
                      }
                    </SelectValue>
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value={NEW}>New dashboard</SelectItem>
                    {dashboards.map((dashboard) => (
                      <SelectItem key={dashboard.id} value={dashboard.id}>
                        {dashboard.name}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
                {target === NEW && (
                  <Input
                    value={newName}
                    onChange={(e) => setNewName(e.target.value)}
                    placeholder="Dashboard name"
                    className="h-8 text-xs"
                  />
                )}
              </div>
            </div>

            <DialogFooter>
              <Button variant="outline" onClick={close}>
                Cancel
              </Button>
              <Button onClick={save} disabled={!canSave}>
                {saving && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
                Save panel
              </Button>
            </DialogFooter>
          </>
        )}
      </DialogContent>
    </Dialog>
  );
}
