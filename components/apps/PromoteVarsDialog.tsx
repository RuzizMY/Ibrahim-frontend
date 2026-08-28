"use client";

// PLAN_6 A4 §16 — "Copy Development → Staging → Production", with the diff first.
//
// The preview is computed on the backend, INCLUDING for secrets: it can compare
// two vault entries and tell you the value changed without ever telling you what
// either value is. That is why a secret row shows •••• on both sides and is
// still marked "changed" — the one fact you need before overwriting production.

import { useState } from "react";
import { ArrowRight, Loader2, Minus, Pencil, Plus } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { QueryState } from "@/components/api/QueryState";
import { toast } from "@/components/api/toast";
import { ConfirmEnvironmentDialog, needsConfirmation } from "@/components/apps/ConfirmEnvironmentDialog";
import { useAppVarsDiff, useCopyAppVars } from "@/hooks/api/useApplications";
import { isApiError } from "@/lib/api";
import type { AppEnvironment, VarDiffEntry, VarDiffKind } from "@/lib/api/endpoints/applications";
import { cn } from "@/lib/utils";

const KIND_META: Record<VarDiffKind, { label: string; className: string; icon: typeof Plus }> = {
  added: { label: "new", className: "border-emerald-500 text-emerald-500", icon: Plus },
  changed: { label: "changed", className: "border-amber-500 text-amber-500", icon: Pencil },
  removed: { label: "only here", className: "border-muted-foreground text-muted-foreground", icon: Minus },
  unchanged: { label: "same", className: "border-border text-muted-foreground", icon: ArrowRight },
};

/** What a value looks like in the preview — a secret never looks like anything. */
const shown = (entry: VarDiffEntry, value: string | null): string =>
  entry.isSecret ? "••••••••" : value === null ? "—" : value || '""';

export function PromoteVarsDialog({
  appId,
  target,
  environments,
  open,
  onOpenChange,
}: {
  appId: string;
  /** the environment being written to */
  target: AppEnvironment;
  environments: AppEnvironment[];
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const sources = environments.filter((e) => e.id !== target.id);
  const [fromId, setFromId] = useState<string>(sources[0]?.id ?? "");
  const [selected, setSelected] = useState<Set<string> | null>(null);
  const [prune, setPrune] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const diffQuery = useAppVarsDiff(appId, target.id, open ? fromId : undefined);
  const copy = useCopyAppVars();

  const diff = diffQuery.data;
  // null selection = "everything that differs", which is what the user means by
  // pressing Copy without touching a checkbox
  const copyable = (diff?.entries ?? []).filter((e) => e.kind === "added" || e.kind === "changed");
  const keys = selected ? [...selected] : copyable.map((e) => e.key);

  const toggle = (key: string) => {
    setSelected((prev) => {
      const next = new Set(prev ?? copyable.map((e) => e.key));
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  };

  const run = (confirmEnvironment?: string) => {
    if (keys.length === 0 && !prune) {
      toast.info("Nothing to copy — the two environments already match");
      return;
    }
    copy.mutate(
      {
        id: appId,
        envId: target.id,
        body: { fromEnvironmentId: fromId, keys, prune, confirmEnvironment },
      },
      {
        onSuccess: (result) => {
          setConfirming(false);
          onOpenChange(false);
          setSelected(null);
          toast.success(
            `${result.added.length} added, ${result.updated.length} updated${
              result.removed.length ? `, ${result.removed.length} removed` : ""
            } in ${target.name}`,
          );
        },
        onError: (err) => toast.error(isApiError(err) ? err.message : "Could not copy the variables"),
      },
    );
  };

  const submit = () => {
    if (needsConfirmation(target)) setConfirming(true);
    else run();
  };

  return (
    <>
      <Dialog open={open} onOpenChange={onOpenChange}>
        <DialogContent className="max-w-2xl">
          <DialogHeader>
            <DialogTitle>Copy variables into {target.name}</DialogTitle>
            <DialogDescription>
              Review what changes before it lands. Secret values are compared without being shown.
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-4">
            <div className="flex flex-wrap items-end gap-3">
              <div className="space-y-1.5">
                <Label className="text-xs">Copy from</Label>
                <Select value={fromId} onValueChange={(v) => setFromId(v ?? "")}>
                  <SelectTrigger className="w-56">
                    <SelectValue placeholder="Pick an environment" />
                  </SelectTrigger>
                  <SelectContent>
                    {sources.map((env) => (
                      <SelectItem key={env.id} value={env.id}>
                        {env.name}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div className="flex items-center gap-2 pb-1.5">
                <ArrowRight className="h-4 w-4 text-muted-foreground" />
                <Badge variant="outline">{target.name}</Badge>
              </div>
            </div>

            <div className="max-h-72 space-y-1.5 overflow-y-auto rounded-lg border border-border/60 p-2">
              <QueryState
                isLoading={diffQuery.isLoading}
                isError={diffQuery.isError}
                error={diffQuery.error}
                isEmpty={(diff?.entries.length ?? 0) === 0}
                emptyTitle="Nothing to compare"
                emptyText="The source environment has no variables yet."
                className="py-8"
              >
                {(diff?.entries ?? []).map((entry) => {
                  const meta = KIND_META[entry.kind];
                  const Icon = meta.icon;
                  const selectable = entry.kind === "added" || entry.kind === "changed";
                  const checked = selectable && (selected ? selected.has(entry.key) : true);
                  return (
                    <label
                      key={entry.key}
                      className={cn(
                        "flex flex-wrap items-center gap-3 rounded-md px-2 py-1.5 text-xs",
                        selectable ? "cursor-pointer hover:bg-muted/50" : "opacity-60",
                      )}
                    >
                      <input
                        type="checkbox"
                        className="accent-primary"
                        disabled={!selectable}
                        checked={checked}
                        onChange={() => toggle(entry.key)}
                      />
                      <Badge variant="outline" className={meta.className}>
                        <Icon className="mr-1 h-3 w-3" />
                        {meta.label}
                      </Badge>
                      <span className="font-mono">{entry.key}</span>
                      <span className="ml-auto flex items-center gap-2 font-mono text-muted-foreground">
                        <span className="max-w-40 truncate">{shown(entry, entry.toValue)}</span>
                        <ArrowRight className="h-3 w-3" />
                        <span className="max-w-40 truncate text-foreground">{shown(entry, entry.fromValue)}</span>
                      </span>
                    </label>
                  );
                })}
              </QueryState>
            </div>

            {(diff?.counts.removed ?? 0) > 0 && (
              <label className="flex items-center gap-2 text-xs text-muted-foreground">
                <input type="checkbox" className="accent-primary" checked={prune} onChange={() => setPrune(!prune)} />
                Also delete the {diff?.counts.removed} variable
                {diff?.counts.removed === 1 ? "" : "s"} {target.name} has and {diff?.from.name} does not
              </label>
            )}
          </div>

          <DialogFooter>
            <Button variant="outline" onClick={() => onOpenChange(false)}>
              Cancel
            </Button>
            <Button disabled={copy.isPending || !fromId} onClick={submit}>
              {copy.isPending && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
              Copy {keys.length > 0 ? `${keys.length} variable${keys.length === 1 ? "" : "s"}` : ""}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <ConfirmEnvironmentDialog
        environment={target}
        open={confirming}
        pending={copy.isPending}
        title={`Overwrite ${target.name}?`}
        description={`${keys.length} variable${keys.length === 1 ? "" : "s"} from ${
          diff?.from.name ?? "the source environment"
        } will replace what production uses.`}
        confirmLabel="Copy into production"
        onConfirm={(typed) => run(typed)}
        onOpenChange={setConfirming}
      />
    </>
  );
}
