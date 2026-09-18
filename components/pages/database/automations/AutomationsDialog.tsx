"use client";

import { useState } from "react";
import { formatDistanceToNow } from "date-fns";
import { Pencil, Plus, Trash2, Zap } from "lucide-react";
import type { Database, DbAutomation } from "@/lib/api";
import { useAutomations, useDeleteAutomation, useUpdateAutomation } from "@/hooks/api";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { cn } from "@/lib/utils";
import { summarizeAutomation } from "@/lib/page-database/mutations";
import { useWorkspaceMembers } from "../useWorkspaceMembers";
import { AutomationForm } from "./AutomationForm";

/** ⚡ toolbar button + dialog listing this database's automations, with create/edit. Editors only. */
export function AutomationsButton({ database }: { database: Database }) {
  const [open, setOpen] = useState(false);
  const [editing, setEditing] = useState<DbAutomation | "new" | null>(null);
  const { data } = useAutomations(database.id);
  const count = data?.items.filter((a) => a.enabled).length ?? 0;

  return (
    <>
      <Button
        variant="ghost"
        size="sm"
        className="h-7 gap-1 px-2 text-xs text-muted-foreground"
        onClick={() => setOpen(true)}
        aria-label="Automations"
      >
        <Zap /> Automations{count > 0 && ` · ${count}`}
      </Button>
      <Dialog
        open={open}
        onOpenChange={(next) => {
          setOpen(next);
          if (!next) setEditing(null);
        }}
      >
        <DialogContent className="max-h-[90vh] w-[95vw] overflow-y-auto sm:max-w-2xl">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <Zap className="h-4 w-4" />
              {editing === "new" ? "New automation" : editing ? "Edit automation" : "Automations"}
            </DialogTitle>
            {!editing && (
              <DialogDescription>
                Run property changes automatically when rows are created or edited. An automation’s own changes never
                trigger other automations.
              </DialogDescription>
            )}
          </DialogHeader>
          {editing ? (
            <AutomationForm
              key={editing === "new" ? "new" : editing.id}
              database={database}
              initial={editing === "new" ? undefined : editing}
              onDone={() => setEditing(null)}
            />
          ) : (
            <AutomationList database={database} onEdit={setEditing} />
          )}
        </DialogContent>
      </Dialog>
    </>
  );
}

function AutomationList({ database, onEdit }: { database: Database; onEdit: (a: DbAutomation | "new") => void }) {
  const { data, isLoading, error } = useAutomations(database.id);
  const update = useUpdateAutomation(database.id);
  const remove = useDeleteAutomation(database.id);
  const { nameOf } = useWorkspaceMembers();
  const [confirm, setConfirm] = useState<string | null>(null);
  const items = data?.items ?? [];

  return (
    <div className="flex flex-col gap-2">
      {isLoading && <div className="h-16 animate-pulse rounded-md bg-muted/40" />}
      {error && <p className="text-sm text-destructive">Could not load automations.</p>}
      {!isLoading && items.length === 0 && (
        <p className="rounded-md border border-dashed border-border p-4 text-center text-sm text-muted-foreground">
          No automations yet — e.g. “When Status → Done, set Completed to today”.
        </p>
      )}
      <ul className="flex flex-col gap-2">
        {items.map((a) => (
          <li key={a.id} className={cn("flex items-start gap-3 rounded-md border border-border/60 p-3", !a.enabled && "opacity-70")}>
            <button
              type="button"
              role="switch"
              aria-checked={a.enabled}
              aria-label={`${a.enabled ? "Disable" : "Enable"} ${a.name}`}
              onClick={() => update.mutate({ automationId: a.id, body: { enabled: !a.enabled } })}
              className={cn(
                "mt-0.5 flex h-5 w-9 shrink-0 items-center rounded-full p-0.5 transition-colors",
                a.enabled ? "bg-primary" : "bg-muted",
              )}
            >
              <span className={cn("h-4 w-4 rounded-full bg-background shadow transition-transform", a.enabled && "translate-x-4")} />
            </button>
            <div className="flex min-w-0 flex-1 flex-col gap-0.5">
              <span className="truncate text-sm font-medium">{a.name}</span>
              <span className="text-xs text-muted-foreground">
                {summarizeAutomation(a, database.properties, { memberName: nameOf })}
              </span>
              <span className="text-[11px] text-muted-foreground">
                {a.runCount === 0
                  ? "Never run"
                  : `Ran ${a.runCount} ${a.runCount === 1 ? "time" : "times"}${
                      a.lastRunAt ? ` · last ${formatDistanceToNow(new Date(a.lastRunAt), { addSuffix: true })}` : ""
                    }`}
              </span>
              {a.lastError && <span className="text-[11px] text-destructive">Last error: {a.lastError}</span>}
            </div>
            <Button variant="ghost" size="icon-sm" aria-label={`Edit ${a.name}`} onClick={() => onEdit(a)}>
              <Pencil />
            </Button>
            <Button
              variant={confirm === a.id ? "destructive" : "ghost"}
              size="icon-sm"
              aria-label={confirm === a.id ? `Confirm delete ${a.name}` : `Delete ${a.name}`}
              disabled={remove.isPending}
              onClick={() => (confirm === a.id ? remove.mutate(a.id) : setConfirm(a.id))}
              onBlur={() => setConfirm((c) => (c === a.id ? null : c))}
            >
              <Trash2 />
            </Button>
          </li>
        ))}
      </ul>
      <Button variant="outline" size="sm" className="w-fit" onClick={() => onEdit("new")}>
        <Plus /> New automation
      </Button>
    </div>
  );
}
