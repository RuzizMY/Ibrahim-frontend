"use client";

// Catalog of built-in dashboard templates. Picking one seeds a service's metric
// mapping, panels and SLO in a single step — the difference between typing
// twenty PromQL expressions and pointing at a Prometheus URL.

import { useMemo, useState } from "react";
import { Pill } from "@/components/ops";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { QueryState } from "@/components/api/QueryState";
import {
  Boxes,
  Check,
  Database,
  Globe,
  LayoutTemplate,
  Radio,
  Search,
  Server,
  ScrollText,
} from "lucide-react";
import { cn } from "@/lib/utils";
import { useObserveTemplates } from "@/hooks/api/useObserve";
import type { ScrapeDriver, TemplateCategory } from "@/lib/api/endpoints/observe";

const CATEGORY_ICON: Record<TemplateCategory, React.ElementType> = {
  application: Boxes,
  infrastructure: Server,
  database: Database,
  messaging: Radio,
  web: Globe,
  probe: Radio,
  logs: ScrollText,
};

const DRIVER_LABEL: Record<ScrapeDriver, string> = {
  http: "HTTP check",
  prometheus: "direct scrape",
  promql: "PromQL API",
  elasticsearch: "Elasticsearch",
  telemetry: "own telemetry",
  model: "model traffic",
};

interface TemplatePickerProps {
  /** currently applied template id, if any */
  value: string | null;
  onSelect: (templateId: string | null) => void;
  /** hide templates that cannot run on the driver already chosen */
  driver?: ScrapeDriver;
  /** offer a "start from scratch" tile */
  allowNone?: boolean;
  className?: string;
}

export function TemplatePicker({
  value,
  onSelect,
  driver,
  allowNone = true,
  className,
}: TemplatePickerProps) {
  const q = useObserveTemplates();
  const [search, setSearch] = useState("");

  const items = useMemo(() => {
    const all = q.data?.items ?? [];
    const term = search.trim().toLowerCase();
    return all.filter(
      (t) =>
        (!driver || t.driver === driver) &&
        (term === "" ||
          t.name.toLowerCase().includes(term) ||
          t.description.toLowerCase().includes(term) ||
          t.category.includes(term)),
    );
  }, [q.data, search, driver]);

  return (
    <div className={cn("space-y-3", className)}>
      <div className="relative">
        <Search className="pointer-events-none absolute left-2 top-1/2 size-3.5 -translate-y-1/2 text-fg-subtle" />
        <Input
          placeholder="Search templates..."
          className="h-8 pl-7 text-xs"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
        />
      </div>

      <QueryState
        isLoading={q.isLoading}
        isError={q.isError}
        error={q.error}
        isEmpty={(q.data?.items ?? []).length === 0}
        emptyIcon={LayoutTemplate}
        emptyTitle="No templates"
        emptyText="No dashboard templates are available."
        onRetry={() => q.refetch()}
      >
        <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
          {allowNone && (
            <button
              type="button"
              onClick={() => onSelect(null)}
              className={cn(
                "rounded-lg border p-3 text-left transition-colors duration-200",
                value === null
                  ? "border-primary/60 bg-elev-3"
                  : "border-border bg-elev-2 hover:border-border-strong hover:bg-elev-3",
              )}
            >
              <div className="flex items-center gap-2">
                <LayoutTemplate className="size-4 text-fg-subtle" />
                <span className="text-xs font-medium text-foreground">Start from scratch</span>
                {value === null && <Check className="ml-auto size-3.5 text-primary" />}
              </div>
              <p className="mt-1 text-[11px] text-fg-subtle">
                Define your own metrics and build panels by hand.
              </p>
            </button>
          )}

          {items.map((t) => {
            const Icon = CATEGORY_ICON[t.category] ?? Boxes;
            const selected = value === t.id;
            return (
              <button
                key={t.id}
                type="button"
                onClick={() => onSelect(t.id)}
                className={cn(
                  "rounded-lg border p-3 text-left transition-colors duration-200",
                  selected
                    ? "border-primary/60 bg-elev-3"
                    : "border-border bg-elev-2 hover:border-border-strong hover:bg-elev-3",
                )}
              >
                <div className="flex items-center gap-2">
                  <Icon className="size-4 shrink-0 text-fg-subtle" />
                  <span className="truncate text-xs font-medium text-foreground">{t.name}</span>
                  {selected && <Check className="ml-auto size-3.5 shrink-0 text-primary" />}
                </div>
                <p className="mt-1 line-clamp-2 text-[11px] text-fg-subtle">{t.description}</p>
                <div className="mt-2 flex flex-wrap items-center gap-1.5">
                  <Pill className="px-2 py-0 text-[11px] tabular-nums">{DRIVER_LABEL[t.driver]}</Pill>
                  <Pill className="px-2 py-0 text-[11px] tabular-nums">{t.metricCount} metrics</Pill>
                  <Pill className="px-2 py-0 text-[11px] tabular-nums">{t.panelCount} panels</Pill>
                </div>
              </button>
            );
          })}
        </div>

        {items.length === 0 && (
          <p className="py-4 text-center text-xs text-fg-subtle">
            No template matches {search ? `"${search}"` : "this source type"}.
          </p>
        )}
      </QueryState>
    </div>
  );
}
