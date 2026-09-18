"use client";

import { useState } from "react";
import { ChevronDown, Copy, Pencil, Plus, Trash2 } from "lucide-react";
import { DB_VIEW_TYPES, isApiError, type Database, type DbView } from "@/lib/api";
import { useCreateView, useDeleteView, useUpdateView } from "@/hooks/api";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuSub,
  DropdownMenuSubContent,
  DropdownMenuSubTrigger,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { cn } from "@/lib/utils";
import { VIEW_TYPE_META } from "./properties/icons";
import { layoutDefaults } from "./viewDefaults";

/**
 * View tabs. The active tab carries a menu for editors (rename, duplicate,
 * change layout, delete); "+" adds a view of any layout.
 */
export function ViewTabs({
  database,
  views,
  activeId,
  onSelect,
  editable,
  onError,
}: {
  database: Database;
  views: DbView[];
  activeId: string;
  onSelect: (viewId: string) => void;
  editable: boolean;
  onError: (err: unknown) => void;
}) {
  const create = useCreateView(database.id);
  const update = useUpdateView(database.id);
  const remove = useDeleteView(database.id);
  const [renaming, setRenaming] = useState<string | null>(null);

  const addView = (type: DbView["type"], base?: DbView) =>
    create.mutate(
      {
        name: base ? `${base.name} copy` : VIEW_TYPE_META[type].label,
        type,
        config: layoutDefaults(database, type, base?.config),
      },
      { onSuccess: (v) => onSelect(v.id), onError },
    );

  return (
    <div role="tablist" aria-label="Views" className="flex min-w-0 items-center gap-0.5 overflow-x-auto">
      {views.map((view) => {
        const Icon = VIEW_TYPE_META[view.type].icon;
        const active = view.id === activeId;
        if (renaming === view.id) {
          return (
            <input
              key={view.id}
              autoFocus
              defaultValue={view.name}
              aria-label="View name"
              className="h-7 w-32 rounded-md border border-input bg-transparent px-2 text-sm outline-none focus-visible:border-ring dark:bg-input/30"
              onBlur={(e) => {
                const name = e.target.value.trim();
                if (name && name !== view.name) update.mutate({ viewId: view.id, body: { name } }, { onError });
                setRenaming(null);
              }}
              onKeyDown={(e) => {
                if (e.key === "Enter") e.currentTarget.blur();
                if (e.key === "Escape") setRenaming(null);
              }}
            />
          );
        }
        return (
          <div
            key={view.id}
            className={cn(
              "flex shrink-0 items-center rounded-md border-b-2",
              active ? "border-foreground/80 text-foreground" : "border-transparent text-muted-foreground",
            )}
          >
            <button
              type="button"
              role="tab"
              aria-selected={active}
              onClick={() => onSelect(view.id)}
              onDoubleClick={() => editable && setRenaming(view.id)}
              className="flex h-7 items-center gap-1.5 rounded-md px-2 text-sm hover:bg-muted hover:text-foreground"
            >
              <Icon className="h-3.5 w-3.5" />
              {view.name}
            </button>
            {active && editable && (
              <DropdownMenu>
                <DropdownMenuTrigger
                  render={
                    <button
                      type="button"
                      aria-label={`${view.name} view options`}
                      className="flex h-7 items-center rounded-md px-0.5 hover:bg-muted"
                    />
                  }
                >
                  <ChevronDown className="h-3.5 w-3.5" />
                </DropdownMenuTrigger>
                <DropdownMenuContent className="w-48">
                  <DropdownMenuItem onClick={() => setRenaming(view.id)}>
                    <Pencil /> Rename
                  </DropdownMenuItem>
                  <DropdownMenuItem onClick={() => addView(view.type, view)}>
                    <Copy /> Duplicate
                  </DropdownMenuItem>
                  <DropdownMenuSub>
                    <DropdownMenuSubTrigger>
                      <Icon /> Layout
                    </DropdownMenuSubTrigger>
                    <DropdownMenuSubContent className="w-40">
                      {DB_VIEW_TYPES.map((t) => {
                        const TIcon = VIEW_TYPE_META[t].icon;
                        return (
                          <DropdownMenuItem
                            key={t}
                            disabled={t === view.type}
                            onClick={() =>
                              update.mutate(
                                { viewId: view.id, body: { type: t, config: layoutDefaults(database, t, view.config) } },
                                { onError },
                              )
                            }
                          >
                            <TIcon /> {VIEW_TYPE_META[t].label}
                          </DropdownMenuItem>
                        );
                      })}
                    </DropdownMenuSubContent>
                  </DropdownMenuSub>
                  <DropdownMenuSeparator />
                  <DropdownMenuItem
                    variant="destructive"
                    disabled={views.length <= 1}
                    onClick={() =>
                      remove.mutate(view.id, {
                        onSuccess: () => onSelect(views.find((v) => v.id !== view.id)?.id ?? ""),
                        onError: (err) =>
                          onError(isApiError(err) && err.code === "last_view" ? new Error("A database needs at least one view.") : err),
                      })
                    }
                  >
                    <Trash2 /> Delete view
                  </DropdownMenuItem>
                </DropdownMenuContent>
              </DropdownMenu>
            )}
          </div>
        );
      })}
      {editable && (
        <DropdownMenu>
          <DropdownMenuTrigger
            render={
              <button
                type="button"
                aria-label="Add a view"
                disabled={create.isPending}
                className="flex h-7 w-7 shrink-0 items-center justify-center rounded-md text-muted-foreground hover:bg-muted hover:text-foreground"
              />
            }
          >
            <Plus className="h-4 w-4" />
          </DropdownMenuTrigger>
          <DropdownMenuContent className="w-44">
            <DropdownMenuLabel>New view</DropdownMenuLabel>
            {DB_VIEW_TYPES.map((t) => {
              const TIcon = VIEW_TYPE_META[t].icon;
              return (
                <DropdownMenuItem key={t} onClick={() => addView(t)}>
                  <TIcon /> {VIEW_TYPE_META[t].label}
                </DropdownMenuItem>
              );
            })}
          </DropdownMenuContent>
        </DropdownMenu>
      )}
    </div>
  );
}
