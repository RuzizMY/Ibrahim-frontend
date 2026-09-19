"use client";

import { useState } from "react";
import { ArrowDownUp, Eye, EyeOff, ListFilter, Plus, Search, Settings2, X } from "lucide-react";
import type { Database, DbFilterGroup, DbProperty, DbRelatedPage, DbSort, DbView, DbViewConfig } from "@/lib/api";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { GROUPABLE_TYPES, toggleVisible } from "@/lib/page-database/board";
import { countConditions } from "@/lib/page-database/filter-tree";
import { AutomationsButton } from "./automations/AutomationsDialog";
import { FilterBuilder } from "./filters/FilterBuilder";
import { SortEditor } from "./filters/SortEditor";
import { PROPERTY_TYPE_META, VIEW_TYPE_META } from "./properties/icons";
import { MiniSelect } from "./ui/MiniSelect";
import { Popover } from "./ui/Popover";

/**
 * Search, filter, sort, property visibility and layout settings for the
 * active view, plus "New". Filter/sort edits are a local draft until an
 * editor saves them to the view; viewers keep theirs for the session.
 */
export function Toolbar({
  database,
  view,
  config,
  filterRoot,
  sorts,
  onFilterChange,
  onSortsChange,
  dirty,
  onSaveDraft,
  onResetDraft,
  search,
  onSearchChange,
  setConfig,
  editable,
  onNew,
  creating,
  relatedPages,
}: {
  database: Database;
  view: DbView;
  config: DbViewConfig;
  filterRoot: DbFilterGroup;
  sorts: DbSort[];
  onFilterChange: (next: DbFilterGroup) => void;
  onSortsChange: (next: DbSort[]) => void;
  dirty: boolean;
  onSaveDraft: () => void;
  onResetDraft: () => void;
  search: string;
  onSearchChange: (q: string) => void;
  setConfig: (change: Partial<DbViewConfig>) => void;
  editable: boolean;
  onNew: () => void;
  creating: boolean;
  relatedPages?: Record<string, DbRelatedPage>;
}) {
  const [searchOpen, setSearchOpen] = useState(Boolean(search));
  const filterCount = countConditions(filterRoot);
  const iconBtn = "h-7 gap-1 px-2 text-xs text-muted-foreground";

  return (
    <div className="flex flex-wrap items-center justify-end gap-1">
      {dirty && (
        <div className="mr-auto flex items-center gap-1 text-xs text-muted-foreground">
          <span>Unsaved view changes</span>
          <Button variant="ghost" size="xs" onClick={onResetDraft}>
            Reset
          </Button>
          {editable && (
            <Button variant="secondary" size="xs" onClick={onSaveDraft}>
              Save for everyone
            </Button>
          )}
        </div>
      )}

      {searchOpen ? (
        <div className="flex items-center gap-1 rounded-md border border-input px-1.5 dark:bg-input/30">
          <Search className="h-3.5 w-3.5 text-muted-foreground" />
          <input
            autoFocus
            value={search}
            onChange={(e) => onSearchChange(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Escape") {
                onSearchChange("");
                setSearchOpen(false);
              }
            }}
            placeholder="Search rows…"
            aria-label="Search rows"
            className="h-7 w-40 bg-transparent text-xs outline-none"
          />
          <button
            type="button"
            aria-label="Close search"
            className="text-muted-foreground hover:text-foreground"
            onClick={() => {
              onSearchChange("");
              setSearchOpen(false);
            }}
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      ) : (
        <Button variant="ghost" size="icon-sm" aria-label="Search rows" onClick={() => setSearchOpen(true)}>
          <Search className="text-muted-foreground" />
        </Button>
      )}

      <Popover
        className="w-[34rem] max-w-[calc(100vw-2rem)]"
        align="end"
        trigger={
          <Button variant="ghost" size="sm" className={cn(iconBtn, filterCount > 0 && "text-primary")}>
            <ListFilter /> Filter{filterCount > 0 && ` · ${filterCount}`}
          </Button>
        }
      >
        <FilterBuilder
          databaseId={database.id}
          properties={database.properties}
          value={filterRoot}
          onChange={onFilterChange}
          relatedPages={relatedPages}
        />
      </Popover>

      <Popover
        className="w-[26rem] max-w-[calc(100vw-2rem)]"
        align="end"
        trigger={
          <Button variant="ghost" size="sm" className={cn(iconBtn, sorts.length > 0 && "text-primary")}>
            <ArrowDownUp /> Sort{sorts.length > 0 && ` · ${sorts.length}`}
          </Button>
        }
      >
        <SortEditor properties={database.properties} sorts={sorts} onChange={onSortsChange} />
      </Popover>

      <Popover
        className="w-64"
        align="end"
        trigger={
          <Button variant="ghost" size="sm" className={iconBtn}>
            <Eye /> Properties
          </Button>
        }
      >
        <PropertyVisibility properties={database.properties} config={config} setConfig={setConfig} />
      </Popover>

      <Popover
        className="w-72"
        align="end"
        trigger={
          <Button variant="ghost" size="icon-sm" aria-label="View settings">
            <Settings2 className="text-muted-foreground" />
          </Button>
        }
      >
        <ViewSettings database={database} view={view} config={config} setConfig={setConfig} />
      </Popover>

      {editable && <AutomationsButton database={database} />}

      {editable && (
        <Button size="sm" className="h-7 text-xs" disabled={creating} onClick={onNew}>
          <Plus /> New
        </Button>
      )}
    </div>
  );
}

function PropertyVisibility({
  properties,
  config,
  setConfig,
}: {
  properties: DbProperty[];
  config: DbViewConfig;
  setConfig: (change: Partial<DbViewConfig>) => void;
}) {
  const shown = new Set(config.visiblePropertyIds ?? properties.map((p) => p.id));
  return (
    <div className="flex flex-col gap-0.5 p-1">
      <div className="flex items-center justify-between px-1 pb-1 text-xs text-muted-foreground">
        <span>Shown in this view</span>
        <span className="flex gap-1">
          <button type="button" className="hover:text-foreground" onClick={() => setConfig({ visiblePropertyIds: properties.map((p) => p.id) })}>
            Show all
          </button>
          ·
          <button type="button" className="hover:text-foreground" onClick={() => setConfig({ visiblePropertyIds: [] })}>
            Hide all
          </button>
        </span>
      </div>
      {properties.length === 0 && <p className="px-1 text-xs text-muted-foreground">No properties yet.</p>}
      {properties.map((p) => {
        const Icon = PROPERTY_TYPE_META[p.type].icon;
        const on = shown.has(p.id);
        return (
          <button
            key={p.id}
            type="button"
            role="switch"
            aria-checked={on}
            onClick={() => setConfig({ visiblePropertyIds: toggleVisible(properties, config.visiblePropertyIds, p.id) })}
            className="flex items-center gap-2 rounded-md px-2 py-1 text-left text-sm hover:bg-elev-3"
          >
            <Icon className="h-3.5 w-3.5 text-muted-foreground" />
            <span className={cn("flex-1 truncate", !on && "text-muted-foreground")}>{p.name}</span>
            {on ? <Eye className="h-3.5 w-3.5" /> : <EyeOff className="h-3.5 w-3.5 text-muted-foreground" />}
          </button>
        );
      })}
    </div>
  );
}

function ViewSettings({
  database,
  view,
  config,
  setConfig,
}: {
  database: Database;
  view: DbView;
  config: DbViewConfig;
  setConfig: (change: Partial<DbViewConfig>) => void;
}) {
  const dates = database.properties.filter((p) => p.type === "date");
  const groupable = database.properties.filter((p) => GROUPABLE_TYPES.includes(p.type));
  const Icon = VIEW_TYPE_META[view.type].icon;
  const row = "grid grid-cols-[7rem_1fr] items-center gap-2 text-xs";

  return (
    <div className="flex flex-col gap-2 p-1.5">
      <p className="flex items-center gap-1.5 text-xs font-medium text-muted-foreground">
        <Icon className="h-3.5 w-3.5" /> {VIEW_TYPE_META[view.type].label} settings
      </p>
      {view.type === "board" && (
        <label className={row}>
          <span className="text-muted-foreground">Group by</span>
          <MiniSelect
            ariaLabel="Group by"
            value={config.groupByPropertyId}
            options={groupable.map((p) => ({ value: p.id, label: p.name }))}
            placeholder={groupable.length ? "Select…" : "No groupable property"}
            onChange={(groupByPropertyId) => setConfig({ groupByPropertyId })}
            className="w-full"
          />
        </label>
      )}
      {(view.type === "calendar" || view.type === "timeline") && (
        <label className={row}>
          <span className="text-muted-foreground">{view.type === "calendar" ? "Show by" : "Start date"}</span>
          <MiniSelect
            ariaLabel="Date property"
            value={config.datePropertyId ?? dates[0]?.id}
            options={dates.map((p) => ({ value: p.id, label: p.name }))}
            placeholder={dates.length ? "Select…" : "No date property"}
            onChange={(datePropertyId) => setConfig({ datePropertyId })}
            className="w-full"
          />
        </label>
      )}
      {view.type === "timeline" && (
        <label className={row}>
          <span className="text-muted-foreground">End date</span>
          <MiniSelect
            ariaLabel="End date property"
            value={config.endDatePropertyId ?? "__cell__"}
            options={[
              { value: "__cell__", label: "Use the date’s own end" },
              ...dates.filter((p) => p.id !== (config.datePropertyId ?? dates[0]?.id)).map((p) => ({ value: p.id, label: p.name })),
            ]}
            onChange={(v) => setConfig({ endDatePropertyId: v === "__cell__" ? null : v })}
            className="w-full"
          />
        </label>
      )}
      {(view.type === "table" || view.type === "list" || view.type === "gallery") && (
        <p className="text-xs text-muted-foreground">
          Change the layout from the view tab menu; column widths and visible properties are saved per view.
        </p>
      )}
    </div>
  );
}
