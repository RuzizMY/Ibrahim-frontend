"use client";

// The SQL console's saved-script library: a rail listing what this workspace has
// written before, and the dialog that names a new script.
//
// The rail is the console's memory, so it lists by LAST EDITED rather than by
// name — "the query I wrote yesterday" is how somebody looks for one, and an
// alphabetical list buries it under everything ever saved.

import { useMemo, useState } from "react";
import {
  FileCode2,
  MoreVertical,
  Pencil,
  Copy,
  Trash2,
  Search,
  Plus,
  Loader2,
  Save,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { ScrollArea } from "@/components/ui/scroll-area";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { EmptyState, StatusDot } from "@/components/ops";
import type { SqlScript } from "@/lib/api/endpoints/sql-scripts";

/** "3m ago" / "2d ago" — enough to sort a list by memory, not by clock. */
export function relTime(iso: string): string {
  const ms = Date.now() - new Date(iso).getTime();
  if (!Number.isFinite(ms)) return "";
  const min = Math.round(ms / 60000);
  if (min < 1) return "just now";
  if (min < 60) return `${min}m ago`;
  const hr = Math.round(min / 60);
  if (hr < 24) return `${hr}h ago`;
  const day = Math.round(hr / 24);
  if (day < 30) return `${day}d ago`;
  return new Date(iso).toLocaleDateString();
}

export function ScriptLibrary({
  scripts,
  loading,
  activeId,
  dirty,
  search,
  onSearch,
  onOpen,
  onNew,
  onRename,
  onDuplicate,
  onDelete,
}: {
  scripts: SqlScript[];
  loading: boolean;
  activeId: string | null;
  dirty: boolean;
  search: string;
  onSearch: (v: string) => void;
  onOpen: (script: SqlScript) => void;
  onNew: () => void;
  onRename: (script: SqlScript) => void;
  onDuplicate: (script: SqlScript) => void;
  onDelete: (script: SqlScript) => void;
}) {
  return (
    <div className="flex max-h-48 w-full shrink-0 flex-col border-b border-border md:max-h-none md:w-64 md:border-b-0 md:border-r">
      <div className="flex h-11 shrink-0 items-center justify-between gap-2 border-b border-border px-3">
        <span className="flex items-center gap-2 text-xs font-medium text-foreground">
          Saved scripts
          {!loading && <span className="tabular-nums text-[11px] font-normal text-fg-subtle">{scripts.length}</span>}
        </span>
        <Button variant="ghost" size="icon-sm" title="New script" onClick={onNew}>
          <Plus className="size-3.5" />
        </Button>
      </div>
      <div className="border-b border-border p-2">
        <div className="relative">
          <Search className="pointer-events-none absolute left-2 top-1/2 size-3.5 -translate-y-1/2 text-fg-subtle" />
          <Input
            value={search}
            onChange={(e) => onSearch(e.target.value)}
            placeholder="Find a script…"
            className="h-7 pl-7 text-xs"
          />
        </div>
      </div>
      <ScrollArea className="flex-1">
        {loading ? (
          <div className="flex items-center justify-center py-8 text-fg-subtle">
            <Loader2 className="size-4 animate-spin" />
          </div>
        ) : scripts.length === 0 ? (
          <EmptyState
            className="px-4 py-10"
            icon={<FileCode2 />}
            title={search ? "No script matches that name" : "Nothing saved yet"}
            description={search ? undefined : "Write a query, then press Save to keep it here."}
          />
        ) : (
          <div className="space-y-0.5 p-1.5">
            {scripts.map((s) => {
              const active = s.id === activeId;
              return (
                <div
                  key={s.id}
                  className={`group flex items-start gap-1 rounded-md px-2 py-1.5 transition-colors duration-200 ${
                    active ? "bg-elev-3" : "hover:bg-elev-3"
                  }`}
                >
                  <button
                    className="min-w-0 flex-1 text-left"
                    onClick={() => onOpen(s)}
                    title={s.description || s.name}
                  >
                    <div className="flex items-center gap-1.5">
                      <span
                        className={`truncate text-xs ${
                          active ? "font-medium text-foreground" : "text-muted-foreground"
                        }`}
                      >
                        {s.name}
                      </span>
                      {active && dirty && (
                        <StatusDot status="warn" title="Unsaved changes" />
                      )}
                    </div>
                    <span className="tabular-nums text-[11px] text-fg-subtle">{relTime(s.updatedAt)}</span>
                  </button>
                  <DropdownMenu>
                    <DropdownMenuTrigger
                      className="mt-0.5 text-fg-subtle outline-none transition-opacity hover:text-foreground data-[popup-open]:opacity-100 sm:opacity-0 sm:group-hover:opacity-100"
                      title="Script actions"
                    >
                      <MoreVertical className="size-3.5" />
                    </DropdownMenuTrigger>
                    <DropdownMenuContent align="end" className="w-40">
                      <DropdownMenuItem className="text-xs" onClick={() => onRename(s)}>
                        <Pencil className="mr-2 size-3.5" />
                        Rename
                      </DropdownMenuItem>
                      <DropdownMenuItem className="text-xs" onClick={() => onDuplicate(s)}>
                        <Copy className="mr-2 size-3.5" />
                        Duplicate
                      </DropdownMenuItem>
                      <DropdownMenuItem
                        className="text-xs text-error"
                        onClick={() => onDelete(s)}
                      >
                        <Trash2 className="mr-2 size-3.5" />
                        Delete
                      </DropdownMenuItem>
                    </DropdownMenuContent>
                  </DropdownMenu>
                </div>
              );
            })}
          </div>
        )}
      </ScrollArea>
    </div>
  );
}

export interface ScriptDraft {
  name: string;
  description: string;
}

/**
 * Names a script. One dialog for save-as, rename and duplicate — the fields are
 * identical and three copies would be three places for the 409 to be handled
 * differently.
 */
export function ScriptSaveDialog({
  open,
  title,
  initial,
  saving,
  sourceName,
  onOpenChange,
  onSubmit,
}: {
  open: boolean;
  title: string;
  initial: ScriptDraft;
  saving: boolean;
  sourceName: string | null;
  onOpenChange: (open: boolean) => void;
  onSubmit: (draft: ScriptDraft) => void;
}) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
          <DialogDescription>
            {sourceName
              ? `Saved against ${sourceName}. The script opens on that connection next time.`
              : "The script is saved without a connection — pick one before running it."}
          </DialogDescription>
        </DialogHeader>
        {/* The form mounts with the draft as its initial state and is keyed by
            it, so opening the dialog is what seeds the fields — no effect
            writing state back on every open. */}
        {open && (
          <ScriptSaveForm
            key={`${title}:${initial.name}`}
            initial={initial}
            saving={saving}
            onCancel={() => onOpenChange(false)}
            onSubmit={onSubmit}
          />
        )}
      </DialogContent>
    </Dialog>
  );
}

function ScriptSaveForm({
  initial,
  saving,
  onCancel,
  onSubmit,
}: {
  initial: ScriptDraft;
  saving: boolean;
  onCancel: () => void;
  onSubmit: (draft: ScriptDraft) => void;
}) {
  const [name, setName] = useState(initial.name);
  const [description, setDescription] = useState(initial.description);

  const submit = () => {
    const trimmed = name.trim();
    if (!trimmed) return;
    onSubmit({ name: trimmed, description: description.trim() });
  };

  return (
    <>
      <div className="space-y-3">
        <div className="space-y-1">
          <label className="text-[11px] text-fg-subtle">Name</label>
          <Input
            autoFocus
            value={name}
            onChange={(e) => setName(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter") submit();
            }}
            placeholder="Daily active users"
            className="h-8 text-xs"
          />
        </div>
        <div className="space-y-1">
          <label className="text-[11px] text-fg-subtle">Description (optional)</label>
          <Input
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            placeholder="What this query answers"
            className="h-8 text-xs"
          />
        </div>
      </div>
      <DialogFooter>
        <Button variant="outline" size="sm" onClick={onCancel}>
          Cancel
        </Button>
        <Button size="sm" onClick={submit} disabled={saving || !name.trim()}>
          {saving ? <Loader2 className="size-3.5 animate-spin" /> : <Save className="size-3.5" />}
          Save
        </Button>
      </DialogFooter>
    </>
  );
}

/** Client-side name filter for the rail while the server list is paged. */
export function useFilteredScripts(scripts: SqlScript[], search: string): SqlScript[] {
  return useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return scripts;
    return scripts.filter(
      (s) =>
        s.name.toLowerCase().includes(q) ||
        s.description.toLowerCase().includes(q) ||
        s.sql.toLowerCase().includes(q),
    );
  }, [scripts, search]);
}
