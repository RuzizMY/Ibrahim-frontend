"use client";

// K6_TESTING L1 — pick a saved `/api/runner` collection and bring its requests
// in as steps. What will not come across is listed BEFORE anything is added:
// a request on another host, a SQL request, auth a step cannot carry.
import { useMemo, useState } from "react";
import { Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Notice } from "@/components/ops";
import { useApiCollection, useApiCollections } from "@/hooks/api/useApiBuilder";
import { cn } from "@/lib/utils";
import { collectionToSteps, type CollectionImport } from "@/lib/loadtest-import";

export function ImportCollectionDialog({
  baseUrl,
  room,
  onImport,
  onClose,
}: {
  /** the test's current target — imported requests must be on it */
  baseUrl: string;
  /** steps the test can still take when appending */
  room: number;
  onImport: (result: CollectionImport, replace: boolean) => void;
  onClose: () => void;
}) {
  const list = useApiCollections({ limit: 100 });
  const [picked, setPicked] = useState("");
  const collection = useApiCollection(picked);
  const result = useMemo(() => (collection.data ? collectionToSteps(collection.data, baseUrl) : null), [collection.data, baseUrl]);
  const items = list.data?.items ?? [];
  const overflow = result ? Math.max(0, result.steps.length - room) : 0;

  return (
    <Dialog open onOpenChange={(next) => !next && onClose()}>
      <DialogContent className="max-w-lg">
        <DialogHeader>
          <DialogTitle>Import a collection</DialogTitle>
          <DialogDescription>Its requests become steps, in order. The collection itself is not changed.</DialogDescription>
        </DialogHeader>

        <div className="max-h-48 overflow-y-auto rounded-md border border-border">
          {list.isLoading ? (
            <p className="p-3 text-xs text-fg-subtle">Loading…</p>
          ) : items.length === 0 ? (
            <p className="p-3 text-xs text-fg-subtle">No saved collections yet. Build one under API → Runner.</p>
          ) : (
            items.map((c) => (
              <button
                key={c.id}
                type="button"
                aria-pressed={picked === c.id}
                onClick={() => setPicked(c.id)}
                className={cn(
                  "flex h-9 w-full items-center px-3 text-left text-xs transition-colors duration-200 hover:bg-elev-3",
                  picked === c.id ? "bg-elev-3 text-foreground" : "text-muted-foreground",
                )}
              >
                <span className="truncate">{c.name}</span>
              </button>
            ))
          )}
        </div>

        {picked && collection.isLoading && (
          <p className="flex items-center gap-2 text-xs text-fg-subtle">
            <Loader2 className="size-3.5 animate-spin" />
            Reading the collection…
          </p>
        )}

        {result && (
          <div className="space-y-2 text-xs">
            <p className="text-muted-foreground">
              <span className="font-medium text-foreground tabular-nums">{result.steps.length}</span> request
              {result.steps.length === 1 ? "" : "s"} will be added
              {result.baseUrl ? (
                <>
                  , and the target set to <span className="font-mono text-foreground">{result.baseUrl}</span>
                </>
              ) : null}
              {result.variables.length > 0 ? `, with ${result.variables.length} variable${result.variables.length === 1 ? "" : "s"}` : ""}.
            </p>
            {result.secretNames.length > 0 && (
              <Notice tone="info">
                Secret values are not copied. Set these under Variables → Secret: <span className="font-mono">{result.secretNames.join(", ")}</span>
              </Notice>
            )}
            {result.skipped.length > 0 && (
              <Notice tone="warn">
                <div>
                  <p className="font-medium">Not carried over as written</p>
                  <ul className="mt-1 list-disc space-y-0.5 pl-4">
                    {result.skipped.slice(0, 8).map((s, i) => (
                      <li key={i}>
                        {s.name}: {s.reason}
                      </li>
                    ))}
                    {result.skipped.length > 8 && <li>and {result.skipped.length - 8} more</li>}
                  </ul>
                </div>
              </Notice>
            )}
            {overflow > 0 && (
              <Notice tone="warn">Adding these would pass the 50-step limit by {overflow}. Replace the current steps instead.</Notice>
            )}
          </div>
        )}

        <DialogFooter>
          <Button variant="outline" onClick={onClose}>
            Cancel
          </Button>
          <Button variant="outline" disabled={!result || result.steps.length === 0} onClick={() => result && onImport(result, true)}>
            Replace steps
          </Button>
          <Button disabled={!result || result.steps.length === 0 || overflow > 0} onClick={() => result && onImport(result, false)}>
            Add to steps
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
