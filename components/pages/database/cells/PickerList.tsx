"use client";

import { useEffect, useId, useMemo, useRef, useState, type ReactNode } from "react";
import { Check, Plus } from "lucide-react";
import { cn } from "@/lib/utils";

export interface PickerItem {
  id: string;
  label: string;
  /** custom rendering (pill, avatar…); `label` still drives search and a11y */
  render?: ReactNode;
}

/**
 * Searchable, keyboard-driven list used by every picker (options, people,
 * relation rows, filter values): ↑/↓ move, Enter toggles, Escape is left to
 * the surrounding popover. A listbox with aria-activedescendant so screen
 * readers follow the highlight while focus stays in the search box.
 */
export function PickerList({
  items,
  selected,
  onToggle,
  placeholder = "Search…",
  query: controlledQuery,
  onQueryChange,
  filterLocally = true,
  onCreate,
  createLabel = (q: string) => `Create “${q}”`,
  emptyText = "No results",
  loading,
  header,
  multi = false,
}: {
  items: PickerItem[];
  selected: ReadonlySet<string>;
  onToggle: (id: string) => void;
  placeholder?: string;
  /** controlled search — pass with onQueryChange when the server filters */
  query?: string;
  onQueryChange?: (q: string) => void;
  filterLocally?: boolean;
  /** offer "Create …" for a query that matches no item exactly */
  onCreate?: (name: string) => void;
  createLabel?: (q: string) => string;
  emptyText?: string;
  loading?: boolean;
  header?: ReactNode;
  multi?: boolean;
}) {
  const [localQuery, setLocalQuery] = useState("");
  const query = controlledQuery ?? localQuery;
  const [active, setActive] = useState(0);
  const setQuery = (next: string) => {
    setActive(0);
    if (onQueryChange) onQueryChange(next);
    else setLocalQuery(next);
  };
  const listId = useId();
  const inputRef = useRef<HTMLInputElement>(null);

  const q = query.trim().toLowerCase();
  const visible = useMemo(
    () => (filterLocally && q ? items.filter((i) => i.label.toLowerCase().includes(q)) : items),
    [items, q, filterLocally],
  );
  const canCreate = Boolean(onCreate && q && !items.some((i) => i.label.toLowerCase() === q));
  const total = visible.length + (canCreate ? 1 : 0);

  useEffect(() => {
    // focus after the popover has mounted and positioned
    const t = setTimeout(() => inputRef.current?.focus(), 0);
    return () => clearTimeout(t);
  }, []);

  const choose = (index: number) => {
    if (index < visible.length) {
      onToggle(visible[index].id);
      if (multi) setQuery("");
    } else if (canCreate) {
      onCreate!(query.trim());
      setQuery("");
    }
  };

  return (
    <div className="flex flex-col gap-1">
      {header}
      <input
        ref={inputRef}
        value={query}
        onChange={(e) => setQuery(e.target.value)}
        placeholder={placeholder}
        role="combobox"
        aria-expanded
        aria-controls={listId}
        aria-activedescendant={total ? `${listId}-${active}` : undefined}
        className="h-8 w-full rounded-md border border-input bg-transparent px-2 text-sm outline-none placeholder:text-muted-foreground focus-visible:border-ring dark:bg-input/30"
        onKeyDown={(e) => {
          if (e.key === "ArrowDown") {
            e.preventDefault();
            setActive((a) => Math.min(a + 1, Math.max(total - 1, 0)));
          } else if (e.key === "ArrowUp") {
            e.preventDefault();
            setActive((a) => Math.max(a - 1, 0));
          } else if (e.key === "Enter") {
            e.preventDefault();
            if (total) choose(active);
          }
        }}
      />
      <ul id={listId} role="listbox" aria-multiselectable={multi} className="max-h-64 overflow-y-auto">
        {visible.map((item, i) => {
          const isSelected = selected.has(item.id);
          return (
            <li
              key={item.id}
              id={`${listId}-${i}`}
              role="option"
              aria-selected={isSelected}
              className={cn(
                "flex cursor-pointer items-center gap-2 rounded-md px-2 py-1",
                i === active && "bg-accent text-accent-foreground",
              )}
              onMouseEnter={() => setActive(i)}
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => choose(i)}
            >
              <span className="min-w-0 flex-1 truncate">{item.render ?? item.label}</span>
              {isSelected && <Check className="h-3.5 w-3.5 shrink-0 text-muted-foreground" />}
            </li>
          );
        })}
        {canCreate && (
          <li
            id={`${listId}-${visible.length}`}
            role="option"
            aria-selected={false}
            className={cn(
              "flex cursor-pointer items-center gap-2 rounded-md px-2 py-1 text-muted-foreground",
              active === visible.length && "bg-accent text-accent-foreground",
            )}
            onMouseEnter={() => setActive(visible.length)}
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => choose(visible.length)}
          >
            <Plus className="h-3.5 w-3.5" />
            <span className="truncate">{createLabel(query.trim())}</span>
          </li>
        )}
        {total === 0 && (
          <li className="px-2 py-1.5 text-xs text-muted-foreground">{loading ? "Loading…" : emptyText}</li>
        )}
      </ul>
    </div>
  );
}
