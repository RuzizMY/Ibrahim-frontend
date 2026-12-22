"use client";

// Add/edit one dashboard panel: what it plots, how it draws, how wide it sits on
// the 12-column grid. Layout is picked from presets rather than dragged, which
// keeps stored coordinates gap-free (see reflowPanels).

import { useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetFooter,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { AlertTriangle, Plus, Sparkles, Trash2 } from "lucide-react";
import { cn } from "@/lib/utils";
import type {
  MetricMapping,
  MetricUnit,
  MonitoredService,
  PanelColor,
  PanelConfig,
  PanelThreshold,
  PanelType,
} from "@/lib/api/endpoints/observe";
import {
  METRIC_UNITS,
  PANEL_COLORS,
  PANEL_TYPES,
} from "@/lib/api/endpoints/observe";
import {
  RuleSectionHeader,
  fieldCls as field,
  helpCls,
  lblCls as lbl,
  sectionCls,
} from "@/components/alerts/rule-shared";
import { Notice } from "@/components/ops";
import { metricLabel } from "./panel-utils";
import { matchesSuggestion, suggestPanel } from "./panel-suggest";
import { SERIES_STROKE, THRESHOLD_STROKE } from "./MetricPanel";

const WIDTHS: Array<{ value: number; label: string }> = [
  { value: 4, label: "One third" },
  { value: 6, label: "Half" },
  { value: 8, label: "Two thirds" },
  { value: 12, label: "Full width" },
];

const HEIGHTS: Array<{ value: number; label: string }> = [
  { value: 6, label: "Short" },
  { value: 8, label: "Medium" },
  { value: 12, label: "Tall" },
  { value: 16, label: "Extra tall" },
];

/** Types that plot one value rather than a series — extra series are ignored. */
const SINGLE_VALUE_TYPES: PanelType[] = ["stat", "gauge"];

interface PanelEditorSheetProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** null while closed; a fresh panel object when adding */
  panel: PanelConfig | null;
  /** adding rather than editing — only changes the wording */
  isNew?: boolean;
  mapping: MetricMapping;
  /** only sharpens the suggestion: a latency threshold comes from the declared SLO */
  service?: Pick<MonitoredService, "slo"> | null;
  onSave: (panel: PanelConfig) => void;
}

export function PanelEditorSheet({
  open,
  onOpenChange,
  panel,
  isNew,
  mapping,
  service,
  onSave,
}: PanelEditorSheetProps) {
  const metricKeys = Object.keys(mapping);
  const [draft, setDraft] = useState<PanelConfig | null>(panel);

  // reset whenever a different panel (or "new") is opened
  useEffect(() => {
    setDraft(panel);
  }, [panel, open]);

  if (!draft) return null;

  const set = <K extends keyof PanelConfig>(k: K, v: PanelConfig[K]) =>
    setDraft((d) => (d ? { ...d, [k]: v } : d));

  const singleValue = SINGLE_VALUE_TYPES.includes(draft.type);

  // Proposed from the metrics currently picked. Never written behind the user:
  // the strip below the series list offers it, and Apply is a click.
  const suggestion = suggestPanel(
    draft.series.map((s) => s.key),
    mapping,
    { base: draft, service },
  );
  const applySuggestion = () => {
    if (!suggestion) return;
    const next = suggestion.panel;
    setDraft((d) =>
      d
        ? {
            ...d,
            // a title the user typed is theirs; the default one is the metric key
            title: d.title.trim() && !metricKeys.includes(d.title.trim()) ? d.title : next.title,
            type: next.type,
            series: next.series,
            unit: next.unit,
            min: next.min,
            max: next.max,
            stacked: next.stacked,
            percentiles: next.percentiles,
            thresholds: next.thresholds,
            layout: { ...d.layout, w: next.layout.w, h: next.layout.h },
          }
        : d,
    );
  };
  const suggestionApplied = suggestion ? matchesSuggestion(draft, suggestion.panel) : true;
  const canSave =
    draft.title.trim().length > 0 &&
    draft.series.length > 0 &&
    draft.series.every((s) => metricKeys.includes(s.key));

  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent
        side="right"
        className="w-full gap-0 p-0 sm:max-w-xl data-[side=right]:sm:max-w-xl"
      >
        <SheetHeader className="border-b border-border py-4 pl-4 pr-12 sm:pl-6">
          <SheetTitle>{isNew ? "Add panel" : "Edit panel"}</SheetTitle>
          <SheetDescription>
            Panels plot metrics this service already collects. Map a new metric first if the one you
            want is missing.
          </SheetDescription>
        </SheetHeader>

        <div className="grid flex-1 content-start gap-3 overflow-y-auto px-4 py-4 sm:px-6">
          <div className={sectionCls}>
            <RuleSectionHeader title="Panel" meta={draft.type} />
            <div className="grid grid-cols-3 gap-4">
              <div className={cn(field, "col-span-2")}>
                <Label className={lbl}>Title</Label>
                <Input
                  className="text-[13px]"
                  value={draft.title}
                  onChange={(e) => set("title", e.target.value)}
                />
              </div>
              <div className={field}>
                <Label className={lbl}>Type</Label>
                <Select
                  value={draft.type}
                  onValueChange={(v) => set("type", (v as PanelType) ?? "line")}
                >
                  <SelectTrigger className="text-xs">
                    <SelectValue placeholder="Type" />
                  </SelectTrigger>
                  <SelectContent>
                    {PANEL_TYPES.map((t) => (
                      <SelectItem key={t} value={t}>
                        {t}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            </div>

            <div className={field}>
              <Label className={lbl}>Description (optional)</Label>
              <Input
                className="text-[13px]"
                placeholder="What this panel tells you"
                value={draft.description ?? ""}
                onChange={(e) => set("description", e.target.value)}
              />
            </div>
          </div>

          {/* ── Series ── */}
          <div className={sectionCls}>
            <RuleSectionHeader
              title="Series"
              help={
                singleValue
                  ? "Stat and gauge panels show the first series only."
                  : "Plot up to 8 metrics on one panel."
              }
              meta={<span className="tabular-nums">{draft.series.length} / 8</span>}
              actions={
              <Button
                type="button"
                variant="outline"
                size="sm"
                className="h-7 shrink-0 text-xs"
                disabled={draft.series.length >= 8 || metricKeys.length === 0}
                onClick={() =>
                  set("series", [
                    ...draft.series,
                    { key: metricKeys.find((k) => !draft.series.some((s) => s.key === k)) ?? metricKeys[0] },
                  ])
                }
              >
                <Plus className="mr-1 size-3" />
                Add series
              </Button>
              }
            />

            {draft.series.map((s, i) => (
              <div key={i} className="grid grid-cols-2 gap-2 items-center sm:grid-cols-[1fr_1fr_7rem_auto]">
                <Select
                  value={s.key}
                  onValueChange={(v) =>
                    set(
                      "series",
                      draft.series.map((x, j) => (j === i ? { ...x, key: v ?? x.key } : x)),
                    )
                  }
                >
                  <SelectTrigger className="h-8 text-xs">
                    <SelectValue placeholder="Metric" />
                  </SelectTrigger>
                  <SelectContent>
                    {metricKeys.map((k) => (
                      <SelectItem key={k} value={k}>
                        {metricLabel(k, mapping[k])}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
                <Input
                  className="h-8 text-xs"
                  placeholder="Legend label"
                  value={s.label ?? ""}
                  onChange={(e) =>
                    set(
                      "series",
                      draft.series.map((x, j) => (j === i ? { ...x, label: e.target.value } : x)),
                    )
                  }
                />
                <Select
                  value={s.color ?? "primary"}
                  onValueChange={(v) =>
                    set(
                      "series",
                      draft.series.map((x, j) =>
                        j === i ? { ...x, color: (v as PanelColor) ?? "primary" } : x,
                      ),
                    )
                  }
                >
                  <SelectTrigger className="h-8 text-xs">
                    <SelectValue placeholder="Colour" />
                  </SelectTrigger>
                  <SelectContent>
                    {PANEL_COLORS.map((c) => (
                      <SelectItem key={c} value={c}>
                        <span className="flex items-center gap-2">
                          <span
                            className="size-1.5 rounded-full"
                            style={{ backgroundColor: SERIES_STROKE[c] }}
                          />
                          {c}
                        </span>
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  className="size-8 text-fg-subtle hover:text-error"
                  disabled={draft.series.length === 1}
                  onClick={() =>
                    set(
                      "series",
                      draft.series.filter((_, j) => j !== i),
                    )
                  }
                >
                  <Trash2 className="size-3.5" />
                </Button>
              </div>
            ))}
            {metricKeys.length === 0 && (
              <div className="flex items-start gap-2 rounded-md bg-warn/12 px-2.5 py-2 text-xs text-warn">
                <AlertTriangle className="mt-0.5 size-3.5 shrink-0" />
                <span>This service maps no metrics yet — add one under Metrics first.</span>
              </div>
            )}

            {suggestion && (
              <div className="rounded-md border border-border bg-elev-2 px-2.5 py-2">
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <div className="flex items-center gap-1.5 text-xs text-foreground">
                      <Sparkles className="size-3.5 text-primary" />
                      {suggestionApplied ? "Drawn the way these metrics read best" : "Suggested for what you picked"}
                    </div>
                    <ul className="mt-1 space-y-0.5">
                      {suggestion.reasons.map((r, i) => (
                        <li key={i} className={helpCls}>
                          {r}
                        </li>
                      ))}
                    </ul>
                  </div>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    className="h-7 shrink-0 text-xs"
                    disabled={suggestionApplied}
                    onClick={applySuggestion}
                  >
                    {suggestionApplied ? "Applied" : "Apply"}
                  </Button>
                </div>
                {suggestion.warning && (
                  <Notice tone="warn" icon={<AlertTriangle />} className="mt-2">
                    {suggestion.warning}
                  </Notice>
                )}
              </div>
            )}
          </div>

          {/* ── Axis ── */}
          <div className={sectionCls}>
            <RuleSectionHeader title="Axis" />
            <div className="grid grid-cols-2 gap-4 sm:grid-cols-3">
              <div className={field}>
                <Label className={lbl}>Unit</Label>
                <Select
                  value={draft.unit ?? "inherit"}
                  onValueChange={(v) =>
                    set("unit", v && v !== "inherit" ? (v as MetricUnit) : undefined)
                  }
                >
                  <SelectTrigger className="tabular-nums text-xs">
                    <SelectValue placeholder="Unit" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="inherit">from metric</SelectItem>
                    {METRIC_UNITS.map((u) => (
                      <SelectItem key={u} value={u}>
                        {u}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div className={field}>
                <Label className={lbl}>Y min</Label>
                <Input
                  type="number"
                  className="tabular-nums text-xs"
                  placeholder="auto"
                  value={draft.min ?? ""}
                  onChange={(e) => set("min", e.target.value === "" ? undefined : Number(e.target.value))}
                />
              </div>
              <div className={field}>
                <Label className={lbl}>Y max</Label>
                <Input
                  type="number"
                  className="tabular-nums text-xs"
                  placeholder="auto"
                  value={draft.max ?? ""}
                  onChange={(e) => set("max", e.target.value === "" ? undefined : Number(e.target.value))}
                />
              </div>
            </div>
          </div>

          {/* ── Thresholds ── */}
          <div className={sectionCls}>
            <RuleSectionHeader
              title="Thresholds"
              help="Draws a reference line, and tints stat/gauge values above it."
              meta={<span className="tabular-nums">{draft.thresholds.length} / 4</span>}
              actions={
              <Button
                type="button"
                variant="outline"
                size="sm"
                className="h-7 shrink-0 text-xs"
                disabled={draft.thresholds.length >= 4}
                onClick={() => set("thresholds", [...draft.thresholds, { value: 80, color: "amber" }])}
              >
                <Plus className="mr-1 size-3" />
                Add
              </Button>
              }
            />
            {draft.thresholds.map((t, i) => (
              <div key={i} className="grid grid-cols-[1fr_9rem_auto] gap-2 items-center">
                <Input
                  type="number"
                  className="h-8 tabular-nums text-xs"
                  value={t.value}
                  onChange={(e) =>
                    set(
                      "thresholds",
                      draft.thresholds.map((x, j) =>
                        j === i ? { ...x, value: Number(e.target.value) } : x,
                      ),
                    )
                  }
                />
                <Select
                  value={t.color}
                  onValueChange={(v) =>
                    set(
                      "thresholds",
                      draft.thresholds.map((x, j) =>
                        j === i ? { ...x, color: (v as PanelThreshold["color"]) ?? "amber" } : x,
                      ),
                    )
                  }
                >
                  <SelectTrigger className="h-8 text-xs">
                    <SelectValue placeholder="Colour" />
                  </SelectTrigger>
                  <SelectContent>
                    {(["emerald", "amber", "red"] as const).map((c) => (
                      <SelectItem key={c} value={c}>
                        <span className="flex items-center gap-2">
                          <span
                            className="size-1.5 rounded-full"
                            style={{ backgroundColor: THRESHOLD_STROKE[c] }}
                          />
                          {c}
                        </span>
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  className="size-8 text-fg-subtle hover:text-error"
                  onClick={() =>
                    set(
                      "thresholds",
                      draft.thresholds.filter((_, j) => j !== i),
                    )
                  }
                >
                  <Trash2 className="size-3.5" />
                </Button>
              </div>
            ))}
          </div>

          {/* ── Layout + toggles ── */}
          <div className={sectionCls}>
            <RuleSectionHeader title="Layout" />
            <div className="grid grid-cols-2 gap-4">
              <div className={field}>
                <Label className={lbl}>Width</Label>
                <Select
                  value={String(draft.layout.w)}
                  onValueChange={(v) => set("layout", { ...draft.layout, w: Number(v ?? 6) })}
                >
                  <SelectTrigger className="text-xs">
                    <SelectValue placeholder="Width" />
                  </SelectTrigger>
                  <SelectContent>
                    {WIDTHS.map((w) => (
                      <SelectItem key={w.value} value={String(w.value)}>
                        {w.label}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div className={field}>
                <Label className={lbl}>Height</Label>
                <Select
                  value={String(draft.layout.h)}
                  onValueChange={(v) => set("layout", { ...draft.layout, h: Number(v ?? 8) })}
                >
                  <SelectTrigger className="text-xs">
                    <SelectValue placeholder="Height" />
                  </SelectTrigger>
                  <SelectContent>
                    {HEIGHTS.map((h) => (
                      <SelectItem key={h.value} value={String(h.value)}>
                        {h.label}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-4">
              <label className="flex items-center gap-2 text-xs text-foreground">
                <input
                  type="checkbox"
                  className="size-3.5 accent-primary"
                  checked={draft.stacked}
                  onChange={(e) => set("stacked", e.target.checked)}
                />
                Stack series
              </label>
              <label className="flex items-center gap-2 text-xs text-foreground">
                <input
                  type="checkbox"
                  className="size-3.5 accent-primary"
                  checked={draft.percentiles}
                  onChange={(e) => set("percentiles", e.target.checked)}
                />
                Show p50 / p95 / p99
              </label>
            </div>
            {draft.percentiles && (
              <p className={helpCls}>
                Percentiles come from a single metric aggregated with{" "}
                <code className="font-mono text-muted-foreground">p95</code>; the panel plots its first
                series only.
              </p>
            )}
          </div>
        </div>

        <SheetFooter className="flex-row justify-end gap-2 border-t border-border px-4 py-4 sm:px-6">
          <Button variant="outline" onClick={() => onOpenChange(false)}>
            Cancel
          </Button>
          <Button
            disabled={!canSave}
            onClick={() => {
              onSave(draft);
              onOpenChange(false);
            }}
          >
            Save panel
          </Button>
        </SheetFooter>
      </SheetContent>
    </Sheet>
  );
}
