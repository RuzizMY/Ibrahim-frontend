"use client";

// Catalog of built-in dashboard templates. Picking one seeds a service's metric
// mapping, panels and SLO in a single step — the difference between typing
// twenty PromQL expressions and pointing at a Prometheus URL.

import { useMemo, useState } from "react";
import { Badge } from "@/components/ui/badge";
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
        <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-muted-foreground" />
        <Input
          placeholder="Search templates..."
          className="pl-8 h-8 bg-muted/50 text-xs"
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
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
          {allowNone && (
            <button
              type="button"
              onClick={() => onSelect(null)}
              className={cn(
                "text-left rounded-lg border p-3 transition-colors",
                value === null
                  ? "border-primary bg-primary/5"
                  : "border-border/60 hover:border-border",
              )}
            >
              <div className="flex items-center gap-2">
                <LayoutTemplate className="h-4 w-4 text-muted-foreground" />
                <span className="text-sm font-semibold">Start from scratch</span>
                {value === null && <Check className="h-3.5 w-3.5 text-primary ml-auto" />}
              </div>
              <p className="text-[11px] text-muted-foreground mt-1">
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
                  "text-left rounded-lg border p-3 transition-colors",
                  selected ? "border-primary bg-primary/5" : "border-border/60 hover:border-border",
                )}
              >
                <div className="flex items-center gap-2">
                  <Icon className="h-4 w-4 text-muted-foreground shrink-0" />
                  <span className="text-sm font-semibold truncate">{t.name}</span>
                  {selected && <Check className="h-3.5 w-3.5 text-primary ml-auto shrink-0" />}
                </div>
                <p className="text-[11px] text-muted-foreground mt-1 line-clamp-2">{t.description}</p>
                <div className="flex items-center gap-1.5 mt-2 flex-wrap">
                  <Badge
                    variant="outline"
                    className="text-[10px] h-4 px-1.5 border-border/60 text-muted-foreground"
                  >
                    {DRIVER_LABEL[t.driver]}
                  </Badge>
                  <Badge
                    variant="outline"
                    className="text-[10px] h-4 px-1.5 border-border/60 text-muted-foreground"
                  >
                    {t.metricCount} metrics
                  </Badge>
                  <Badge
                    variant="outline"
                    className="text-[10px] h-4 px-1.5 border-border/60 text-muted-foreground"
                  >
                    {t.panelCount} panels
                  </Badge>
                </div>
              </button>
            );
          })}
        </div>

        {items.length === 0 && (
          <p className="text-xs text-muted-foreground py-4 text-center">
            No template matches {search ? `"${search}"` : "this source type"}.
          </p>
        )}
      </QueryState>
    </div>
  );
}
