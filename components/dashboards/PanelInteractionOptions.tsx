"use client";

// PLAN_12 D3 §15/§16 — the drill path and what a click does.
//
// Both are stored on the panel because both are the AUTHOR's decision: the
// server reads the hierarchy off the panel and takes only a level index from
// the request, so what a reader can drill into is exactly what is configured
// here and nothing else.

import { ArrowDown, ArrowUp, X } from "lucide-react";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { cn } from "@/lib/utils";
import type { SemanticField } from "@/lib/api/endpoints/analytics";
import type { DashboardPage } from "@/lib/api/endpoints/dashboards";
import type { Granularity, VizPanelConfig } from "@/lib/viz-types";

const GRANULARITIES: Granularity[] = ["hour", "day", "week", "month", "quarter", "year"];
const DATE_TYPES = new Set(["date", "datetime"]);

const CLICK_LABEL: Record<string, string> = {
  filter: "Filter the other panels",
  drill: "Drill into the next level",
  none: "Nothing",
  page: "Go to another page",
  dashboard: "Go to another dashboard",
  url: "Open a link",
};

export function PanelInteractionOptions({
  config,
  fields,
  pages,
  panelId,
  canDrill,
  hasQueryModel,
  onChange,
}: {
  config: VizPanelConfig;
  fields: SemanticField[];
  pages: DashboardPage[];
  panelId: string;
  canDrill: boolean;
  hasQueryModel: boolean;
  onChange: (patch: VizPanelConfig) => void;
}) {
  const drill = config.drill ?? {};
  const levels = drill.levels ?? [];
  const interaction = config.interaction ?? {};
  const dimensions = fields.filter((f) => f.kind === "dimension");

  const setLevels = (next: { field: string; granularity?: Granularity }[]) =>
    onChange({ drill: { levels: next } });

  const addLevel = (field: string) => {
    const semantic = fields.find((f) => f.key === field);
    setLevels([
      ...levels,
      DATE_TYPES.has(semantic?.semanticType ?? "")
        ? { field, granularity: "month" as Granularity }
        : { field },
    ]);
  };

  const moveLevel = (index: number, delta: number) => {
    const target = index + delta;
    if (target < 0 || target >= levels.length) return;
    const next = [...levels];
    const [moved] = next.splice(index, 1);
    next.splice(target, 0, moved!);
    setLevels(next);
  };

  return (
    <div className="space-y-3 border-t border-border pt-3">
      <p className="text-xs font-medium text-foreground">Interaction</p>
      {canDrill && (
        <div className="space-y-1.5">
          <Label className="text-[11px] font-normal text-fg-subtle">Drill path</Label>
          <p className="text-[11px] text-fg-subtle">
            {hasQueryModel
              ? "Outermost first. Clicking a mark swaps the grouping to the next level and keeps what was clicked as a filter."
              : "Drilling needs the query model — turn on “Aggregate in the database” first."}
          </p>

          {levels.map((level, index) => {
            const semantic = fields.find((f) => f.key === level.field);
            const isDate = DATE_TYPES.has(semantic?.semanticType ?? "");
            return (
              <div key={`${level.field}-${index}`} className="flex items-center gap-1">
                <span className="w-4 shrink-0 text-[11px] text-fg-subtle">{index + 1}</span>
                <span className="min-w-0 flex-1 truncate text-[11px]">{semantic?.label ?? level.field}</span>
                {isDate && (
                  <Select
                    value={level.granularity ?? "month"}
                    onValueChange={(v) =>
                      setLevels(
                        levels.map((l, i) =>
                          i === index ? { ...l, granularity: (v ?? "month") as Granularity } : l,
                        ),
                      )
                    }
                  >
                    <SelectTrigger className="h-6 w-24 text-[11px]">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {GRANULARITIES.map((g) => (
                        <SelectItem key={g} value={g}>
                          per {g}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                )}
                <button
                  type="button"
                  disabled={index === 0}
                  onClick={() => moveLevel(index, -1)}
                  className="cursor-pointer text-fg-subtle hover:text-foreground disabled:opacity-30"
                >
                  <ArrowUp className="size-3" />
                </button>
                <button
                  type="button"
                  disabled={index === levels.length - 1}
                  onClick={() => moveLevel(index, 1)}
                  className="cursor-pointer text-fg-subtle hover:text-foreground disabled:opacity-30"
                >
                  <ArrowDown className="size-3" />
                </button>
                <button
                  type="button"
                  onClick={() => setLevels(levels.filter((_, i) => i !== index))}
                  className="cursor-pointer text-fg-subtle hover:text-error"
                >
                  <X className="size-3" />
                </button>
              </div>
            );
          })}

          <Select value={null} onValueChange={(v) => v && addLevel(v)}>
            <SelectTrigger className="h-7 w-full text-[11px]">
              <SelectValue placeholder="Add a level" />
            </SelectTrigger>
            <SelectContent>
              {dimensions.map((field) => (
                <SelectItem key={field.key} value={field.key}>
                  {field.label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
      )}

      <div className="space-y-1.5">
        <Label className="text-[11px] font-normal text-fg-subtle">Clicking a mark</Label>
        <Select
          value={interaction.onClick ?? "filter"}
          onValueChange={(v) => onChange({ interaction: { ...interaction, onClick: (v ?? "filter") as never } })}
        >
          <SelectTrigger className="h-8 w-full text-xs">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {Object.entries(CLICK_LABEL)
              .filter(([key]) => key !== "drill" || levels.length > 1)
              .map(([key, label]) => (
                <SelectItem key={key} value={key}>
                  {label}
                </SelectItem>
              ))}
          </SelectContent>
        </Select>
      </div>

      {interaction.onClick === "page" && (
        <Select
          value={interaction.targetPageId || null}
          onValueChange={(v) => onChange({ interaction: { ...interaction, targetPageId: v ?? "" } })}
        >
          <SelectTrigger className="h-8 w-full text-xs">
            <SelectValue placeholder="Which page" />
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

      {interaction.onClick === "dashboard" && (
        <Input
          value={interaction.targetDashboardId ?? ""}
          onChange={(e) => onChange({ interaction: { ...interaction, targetDashboardId: e.target.value } })}
          placeholder="Dashboard id"
          className="h-8 text-xs"
        />
      )}

      {interaction.onClick === "url" && (
        <div className="space-y-1">
          <Input
            value={interaction.url ?? ""}
            onChange={(e) => onChange({ interaction: { ...interaction, url: e.target.value } })}
            placeholder="https://…"
            className="h-8 text-xs"
          />
          <p className="text-[11px] text-fg-subtle">
            https only, and it opens in a new tab — a dashboard never navigates this one away.
          </p>
        </div>
      )}

      {(interaction.onClick ?? "filter") === "filter" && (
        <div className="space-y-1.5">
          <Label className="text-[11px] font-normal text-fg-subtle">Which panels it narrows</Label>
          <div className="flex flex-wrap gap-1.5">
            {(["all", "none"] as const).map((mode) => (
              <button
                key={mode}
                type="button"
                onClick={() => onChange({ interaction: { ...interaction, emit: mode } })}
                className={cn(
                  "cursor-pointer rounded-md border px-2 py-1 text-[11px] transition-colors duration-200",
                  (interaction.emit ?? "all") === mode
                    ? "border-border-strong bg-elev-3 text-foreground"
                    : "border-border text-fg-subtle hover:text-foreground",
                )}
              >
                {mode === "all" ? "Every panel" : "No panel"}
              </button>
            ))}
            {pages
              .flatMap((page) => page.panels)
              .filter((panel) => panel.id !== panelId)
              .map((panel) => {
                const list = Array.isArray(interaction.emit) ? interaction.emit : [];
                const on = list.includes(panel.id);
                return (
                  <button
                    key={panel.id}
                    type="button"
                    onClick={() =>
                      onChange({
                        interaction: {
                          ...interaction,
                          emit: on ? list.filter((id) => id !== panel.id) : [...list, panel.id],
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
              })}
          </div>
        </div>
      )}

      <button
        type="button"
        onClick={() => onChange({ interaction: { ...interaction, receive: interaction.receive === false } })}
        className={cn(
          "cursor-pointer rounded-md border px-2 py-1 text-[11px] transition-colors duration-200",
          interaction.receive !== false
            ? "border-border-strong bg-elev-3 text-foreground"
            : "border-border text-fg-subtle hover:text-foreground",
        )}
      >
        Responds to other panels
      </button>
    </div>
  );
}
