"use client";

// PLAN_12 D2 — the per-type half of the properties rail (§11).
//
// Everything a form needs that no other form does. It is a switch on the type
// because per-type options ARE per type; what the registry removes is the
// switch in the dashboard core — the frame, the grid and the renderer never
// learn that "gauge" exists.

import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { cn } from "@/lib/utils";
import type { SemanticField } from "@/lib/api/endpoints/analytics";
import type { VizPanelConfig, VizType } from "@/lib/viz-types";
// The same rollup picker the /visualize builder uses — a platform panel
// configured in a dashboard and one configured there are the same object.
import { PlatformOptions } from "@/components/viz/panels/platform/PlatformOptions";

export interface PanelTypeOptionsProps {
  type: VizType;
  config: VizPanelConfig;
  fields: SemanticField[];
  onChange: (patch: VizPanelConfig) => void;
}

/** A labelled on/off, since the design system has no switch primitive. */
function Toggle({
  label,
  value,
  onChange,
}: {
  label: string;
  value: boolean;
  onChange: (next: boolean) => void;
}) {
  return (
    <button
      type="button"
      onClick={() => onChange(!value)}
      className={cn(
        "cursor-pointer rounded-md border px-2 py-1 text-[11px] transition-colors duration-200",
        value ? "border-border-strong bg-elev-3 text-foreground" : "border-border text-fg-subtle hover:text-foreground",
      )}
    >
      {label}
    </button>
  );
}

function FieldSelect({
  label,
  value,
  options,
  onChange,
  placeholder,
}: {
  label: string;
  value: string | undefined;
  options: SemanticField[];
  onChange: (next: string) => void;
  placeholder?: string;
}) {
  return (
    <div className="space-y-1.5">
      <Label className="text-[11px] font-normal text-fg-subtle">{label}</Label>
      <Select value={value || null} onValueChange={(v) => onChange(v ?? "")}>
        <SelectTrigger className="h-8 w-full text-xs">
          <SelectValue placeholder={placeholder ?? "First one in the result"} />
        </SelectTrigger>
        <SelectContent>
          {options.map((field) => (
            <SelectItem key={field.key} value={field.key}>
              {field.label}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    </div>
  );
}

function NumberInput({
  label,
  value,
  onChange,
  placeholder,
}: {
  label: string;
  value: number | undefined;
  onChange: (next: number | undefined) => void;
  placeholder?: string;
}) {
  return (
    <div className="space-y-1.5">
      <Label className="text-[11px] font-normal text-fg-subtle">{label}</Label>
      <Input
        value={value ?? ""}
        placeholder={placeholder}
        onChange={(e) => {
          const n = Number(e.target.value);
          onChange(e.target.value === "" || !Number.isFinite(n) ? undefined : n);
        }}
        className="h-8 text-xs"
      />
    </div>
  );
}

export function PanelTypeOptions({ type, config, fields, onChange }: PanelTypeOptionsProps) {
  const dimensions = fields.filter((f) => f.kind === "dimension");
  const metrics = fields.filter((f) => f.kind === "metric");
  const set = (patch: VizPanelConfig) => onChange(patch);

  switch (type) {
    case "kpi": {
      const kpi = config.kpi ?? {};
      return (
        <div className="space-y-3">
          <FieldSelect
            label="Number"
            value={kpi.metric}
            options={metrics}
            onChange={(metric) => set({ kpi: { ...kpi, metric } })}
          />
          <NumberInput
            label="Target"
            value={kpi.target}
            placeholder="none"
            onChange={(target) => set({ kpi: { ...kpi, target } })}
          />
          <div className="flex flex-wrap gap-1.5">
            <Toggle
              label="Compare to previous"
              value={(kpi.compareTo ?? "previous") === "previous"}
              onChange={(on) => set({ kpi: { ...kpi, compareTo: on ? "previous" : "none" } })}
            />
            <Toggle
              label="Sparkline"
              value={kpi.sparkline !== false}
              onChange={(on) => set({ kpi: { ...kpi, sparkline: on } })}
            />
            <Toggle
              label="Down is good"
              value={kpi.invertDelta === true}
              onChange={(on) => set({ kpi: { ...kpi, invertDelta: on } })}
            />
          </div>
        </div>
      );
    }

    case "gauge": {
      const gauge = config.gauge ?? {};
      return (
        <div className="space-y-3">
          <FieldSelect
            label="Number"
            value={gauge.metric}
            options={metrics}
            onChange={(metric) => set({ gauge: { ...gauge, metric } })}
          />
          <div className="grid grid-cols-2 gap-2">
            <NumberInput
              label="Minimum"
              value={gauge.min}
              placeholder="0"
              onChange={(min) => set({ gauge: { ...gauge, min } })}
            />
            <NumberInput
              label="Maximum"
              value={gauge.max}
              placeholder="required"
              onChange={(max) => set({ gauge: { ...gauge, max } })}
            />
          </div>
          <div className="space-y-1.5">
            <Label className="text-[11px] font-normal text-fg-subtle">Warn above / critical above</Label>
            <div className="grid grid-cols-2 gap-2">
              {(["warning", "critical"] as const).map((level) => {
                const existing = gauge.thresholds?.find((t) => t.color === level);
                return (
                  <Input
                    key={level}
                    value={existing?.value ?? ""}
                    placeholder={level}
                    onChange={(e) => {
                      const n = Number(e.target.value);
                      const rest = (gauge.thresholds ?? []).filter((t) => t.color !== level);
                      set({
                        gauge: {
                          ...gauge,
                          thresholds:
                            e.target.value === "" || !Number.isFinite(n)
                              ? rest
                              : [...rest, { value: n, color: level }],
                        },
                      });
                    }}
                    className="h-8 text-xs"
                  />
                );
              })}
            </div>
          </div>
        </div>
      );
    }

    case "table": {
      const table = config.table ?? {};
      return (
        <div className="space-y-3">
          <div className="space-y-1.5">
            <Label className="text-[11px] font-normal text-fg-subtle">Columns</Label>
            <p className="text-[11px] text-fg-subtle">
              None picked ⇒ every column the query returns, in its order.
            </p>
            <div className="flex flex-wrap gap-1.5">
              {fields.map((field) => {
                const chosen = table.columns?.includes(field.key) ?? false;
                return (
                  <Toggle
                    key={field.key}
                    label={field.label}
                    value={chosen}
                    onChange={() =>
                      set({
                        table: {
                          ...table,
                          columns: chosen
                            ? (table.columns ?? []).filter((k) => k !== field.key)
                            : [...(table.columns ?? []), field.key],
                        },
                      })
                    }
                  />
                );
              })}
            </div>
          </div>
          <NumberInput
            label="Rows per page"
            value={table.pageSize}
            placeholder="20"
            onChange={(pageSize) => set({ table: { ...table, pageSize } })}
          />
          <div className="flex flex-wrap gap-1.5">
            <Toggle
              label="Striped"
              value={table.striped !== false}
              onChange={(striped) => set({ table: { ...table, striped } })}
            />
            <Toggle
              label="Wrap long text"
              value={table.wrap === true}
              onChange={(wrap) => set({ table: { ...table, wrap } })}
            />
          </div>
        </div>
      );
    }

    case "pivot": {
      const pivot = config.pivot ?? {};
      return (
        <div className="space-y-3">
          <FieldSelect
            label="Rows"
            value={pivot.rowField}
            options={dimensions}
            onChange={(rowField) => set({ pivot: { ...pivot, rowField } })}
          />
          <FieldSelect
            label="Columns"
            value={pivot.columnField}
            options={dimensions}
            onChange={(columnField) => set({ pivot: { ...pivot, columnField } })}
          />
          <FieldSelect
            label="Cells"
            value={pivot.metric}
            options={metrics}
            onChange={(metric) => set({ pivot: { ...pivot, metric } })}
          />
          <Toggle
            label="Show totals"
            value={pivot.showTotals !== false}
            onChange={(showTotals) => set({ pivot: { ...pivot, showTotals } })}
          />
        </div>
      );
    }

    case "leaderboard": {
      const board = config.leaderboard ?? {};
      return (
        <div className="space-y-3">
          <FieldSelect
            label="Label"
            value={board.labelField}
            options={dimensions}
            onChange={(labelField) => set({ leaderboard: { ...board, labelField } })}
          />
          <FieldSelect
            label="Ranked by"
            value={board.metric}
            options={metrics}
            onChange={(metric) => set({ leaderboard: { ...board, metric } })}
          />
          <div className="flex flex-wrap gap-1.5">
            <Toggle
              label="Bars"
              value={board.showBars !== false}
              onChange={(showBars) => set({ leaderboard: { ...board, showBars } })}
            />
            <Toggle
              label="Rank numbers"
              value={board.showRank !== false}
              onChange={(showRank) => set({ leaderboard: { ...board, showRank } })}
            />
          </div>
        </div>
      );
    }

    case "combo": {
      const combo = config.combo ?? {};
      return (
        <div className="space-y-3">
          <div className="space-y-1.5">
            <Label className="text-[11px] font-normal text-fg-subtle">Draw as a line</Label>
            <p className="text-[11px] text-fg-subtle">Everything else is drawn as a bar.</p>
            <div className="flex flex-wrap gap-1.5">
              {metrics.map((field) => {
                const chosen = combo.lineKeys?.includes(field.key) ?? false;
                return (
                  <Toggle
                    key={field.key}
                    label={field.label}
                    value={chosen}
                    onChange={() =>
                      set({
                        combo: {
                          ...combo,
                          lineKeys: chosen
                            ? (combo.lineKeys ?? []).filter((k) => k !== field.key)
                            : [...(combo.lineKeys ?? []), field.key],
                        },
                      })
                    }
                  />
                );
              })}
            </div>
          </div>
          <div className="space-y-1.5">
            <Label className="text-[11px] font-normal text-fg-subtle">Use the right-hand scale</Label>
            <p className="text-[11px] text-fg-subtle">
              For a metric whose magnitude would flatten the others.
            </p>
            <div className="flex flex-wrap gap-1.5">
              {metrics.map((field) => {
                const chosen = combo.rightAxisKeys?.includes(field.key) ?? false;
                return (
                  <Toggle
                    key={field.key}
                    label={field.label}
                    value={chosen}
                    onChange={() =>
                      set({
                        combo: {
                          ...combo,
                          rightAxisKeys: chosen
                            ? (combo.rightAxisKeys ?? []).filter((k) => k !== field.key)
                            : [...(combo.rightAxisKeys ?? []), field.key],
                        },
                      })
                    }
                  />
                );
              })}
            </div>
          </div>
        </div>
      );
    }

    case "text": {
      const text = config.text ?? {};
      return (
        <div className="space-y-3">
          <div className="space-y-1.5">
            <Label className="text-[11px] font-normal text-fg-subtle">Text</Label>
            <Textarea
              value={text.body ?? ""}
              onChange={(e) => set({ text: { ...text, body: e.target.value } })}
              rows={5}
              className="text-xs"
              placeholder="What this section of the dashboard is about."
            />
          </div>
          <div className="flex gap-1.5">
            <Toggle
              label="Centre"
              value={text.align === "center"}
              onChange={(on) => set({ text: { ...text, align: on ? "center" : "left" } })}
            />
          </div>
        </div>
      );
    }

    case "image": {
      const image = config.image ?? {};
      return (
        <div className="space-y-3">
          <div className="space-y-1.5">
            <Label className="text-[11px] font-normal text-fg-subtle">Image URL</Label>
            <Input
              value={image.url ?? ""}
              onChange={(e) => set({ image: { ...image, url: e.target.value } })}
              placeholder="https://…"
              className="h-8 text-xs"
            />
          </div>
          <div className="space-y-1.5">
            <Label className="text-[11px] font-normal text-fg-subtle">Alt text</Label>
            <Input
              value={image.alt ?? ""}
              onChange={(e) => set({ image: { ...image, alt: e.target.value } })}
              className="h-8 text-xs"
            />
          </div>
          <Toggle
            label="Fill the panel"
            value={image.fit === "cover"}
            onChange={(on) => set({ image: { ...image, fit: on ? "cover" : "contain" } })}
          />
        </div>
      );
    }

    case "divider": {
      const divider = config.divider ?? {};
      return (
        <div className="space-y-1.5">
          <Label className="text-[11px] font-normal text-fg-subtle">Section label</Label>
          <Input
            value={divider.label ?? ""}
            onChange={(e) => set({ divider: { label: e.target.value } })}
            placeholder="optional"
            className="h-8 text-xs"
          />
        </div>
      );
    }

    case "iframe": {
      const iframe = config.iframe ?? {};
      return (
        <div className="space-y-1.5">
          <Label className="text-[11px] font-normal text-fg-subtle">Page URL</Label>
          <Input
            value={iframe.url ?? ""}
            onChange={(e) => set({ iframe: { url: e.target.value } })}
            placeholder="https://…"
            className="h-8 text-xs"
          />
          <p className="text-[11px] text-fg-subtle">
            https only, and the page is sandboxed — it cannot reach this app.
          </p>
        </div>
      );
    }

    case "platform":
      return <PlatformOptions config={config} onChange={set} />;

    default:
      return null;
  }
}
