"use client";

// "Add to collection" (PLAN_4 × §15.1): the seam between the catalog and the
// request tool. One operation, or a whole revision, becomes requests somebody can
// send, edit and re-run.
//
// The dialog only decides WHERE things land. What gets built is the caller's —
// the endpoint panel adds one operation with whatever the reader typed into
// "Try it", the explorer header adds every operation in the revision — and both
// arrive here as finished collection items from `lib/api-catalog-request.ts`.

import { useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { toast } from "@/components/api/toast";
import { isApiError } from "@/lib/api";
import {
  useApiCollections,
  useCreateApiCollection,
  usePutCollectionItems,
} from "@/hooks/api/useApiBuilder";
import { useVarStore } from "@/lib/api-variables";
import { upsertItem } from "@/lib/api-collections-map";
import { withBaseUrlVariable } from "@/lib/api-catalog-request";
import type { CollectionItem as ApiItemDto } from "@/lib/api/endpoints/api-builder";
import { Loader2, Plus } from "lucide-react";

const NEW = "__new__";

interface Props {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** Finished items to add — one request, or a tree of folders and requests. */
  items: ApiItemDto[];
  /** What is being added, in the reader's words: "GET /pets", "24 operations". */
  subject: string;
  /** Base URL the items were written against, offered for `{{base_url}}` rewriting. */
  server: string;
  /** Name proposed for a new collection — the API's name. */
  suggestedName: string;
  /** Called with the collection the items landed in. */
  onAdded?: (collectionId: string) => void;
}

export function AddToCollectionDialog({
  open,
  onOpenChange,
  items,
  subject,
  server,
  suggestedName,
  onAdded,
}: Props) {
  const router = useRouter();
  const { data: page, isLoading } = useApiCollections();
  const collections = useMemo(() => page?.items ?? [], [page]);

  const createCollection = useCreateApiCollection();
  const putItems = usePutCollectionItems();
  const upsertVar = useVarStore((s) => s.upsertVar);

  // Both fields default to something derived (the first collection; the API's
  // name) and only hold a value once somebody has chosen one — so nothing has to
  // be reset when the dialog reopens, and a collection list that arrives after
  // the first render still lands on a sensible default.
  const [chosen, setChosen] = useState<string | null>(null);
  const [typedName, setTypedName] = useState<string | null>(null);
  const [useVariable, setUseVariable] = useState(true);

  // Adding to somewhere that already exists is the common case once a workspace
  // has collections, so that is what the dialog opens on.
  const target = chosen ?? (collections.length > 0 ? collections[0].id : NEW);
  const name = typedName ?? suggestedName;

  const close = () => {
    setChosen(null);
    setTypedName(null);
    onOpenChange(false);
  };

  const pending = createCollection.isPending || putItems.isPending;

  const prepared = useMemo(
    () => (useVariable && server ? withBaseUrlVariable(items, server) : items),
    [items, server, useVariable],
  );

  const requestCount = useMemo(() => countRequests(items), [items]);

  const submit = async () => {
    try {
      let collectionId: string;
      if (target === NEW) {
        const created = await createCollection.mutateAsync({ name: name.trim() || suggestedName, items: prepared });
        collectionId = created.id;
      } else {
        const existing = collections.find((c) => c.id === target);
        if (!existing) return;
        // upsert rather than append: an operation carries a stable id derived from
        // the catalog, so adding the same one twice updates it instead of leaving
        // the reader two copies to guess between.
        const merged = prepared.reduce<ApiItemDto[]>((acc, item) => upsertItem(acc, item), existing.items);
        await putItems.mutateAsync({ id: target, items: merged });
        collectionId = target;
      }

      // The URLs now say {{base_url}}, so the collection has to know what that is.
      // Variables are resolved from the local store (see lib/api-variables), which
      // is where the request tool reads them from at send time.
      if (useVariable && server) upsertVar("collection", "base_url", server, collectionId);

      toast.success(
        requestCount === 1
          ? "Added to the collection."
          : `Added ${requestCount} requests to the collection.`,
      );
      onAdded?.(collectionId);
      close();
    } catch (err) {
      toast.error(isApiError(err) ? err.message : "Could not add to the collection.");
    }
  };

  return (
    <Dialog open={open} onOpenChange={(next) => (next ? onOpenChange(true) : close())}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>Add to a collection</DialogTitle>
          <DialogDescription>
            {subject} — saved as {requestCount === 1 ? "a request" : `${requestCount} requests`} you can send, edit and
            re-run from the API request tool.
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-4">
          <div className="space-y-1.5">
            <Label className="text-xs">Collection</Label>
            <Select value={target} onValueChange={(v) => setChosen(v ?? NEW)} disabled={isLoading}>
              <SelectTrigger className="w-full">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {collections.map((c) => (
                  <SelectItem key={c.id} value={c.id}>
                    {c.name}
                  </SelectItem>
                ))}
                <SelectItem value={NEW}>New collection…</SelectItem>
              </SelectContent>
            </Select>
          </div>

          {target === NEW && (
            <div className="space-y-1.5">
              <Label className="text-xs">Name</Label>
              <Input value={name} onChange={(e) => setTypedName(e.target.value)} placeholder={suggestedName} />
            </div>
          )}

          {server && (
            <label className="flex cursor-pointer items-start gap-2.5 rounded-md border border-border bg-elev-2 px-3 py-2.5">
              <input
                type="checkbox"
                checked={useVariable}
                onChange={(e) => setUseVariable(e.target.checked)}
                className="mt-0.5 size-3.5 shrink-0 cursor-pointer rounded accent-primary"
              />
              <span className="space-y-0.5">
                <span className="block text-xs font-medium text-foreground">
                  Write the server as <code className="rounded bg-elev-3 px-1 font-mono text-[11px]">{"{{base_url}}"}</code>
                </span>
                <span className="block text-[11px] text-fg-subtle">
                  A collection outlives one revision&apos;s server list. Pointing every request at one variable is what
                  lets the same collection run against staging tomorrow without editing every URL.{" "}
                  <code className="rounded bg-elev-3 px-1 font-mono text-[11px]">{server}</code> is stored as its value.
                </span>
              </span>
            </label>
          )}
        </div>

        <DialogFooter>
          <Button variant="outline" onClick={close} disabled={pending}>
            Cancel
          </Button>
          <Button onClick={submit} disabled={pending || items.length === 0}>
            {pending ? <Loader2 className="size-3.5 animate-spin" /> : <Plus className="size-3.5" />}
            Add
          </Button>
        </DialogFooter>

        {/* Where the requests end up, so "added" is not the end of the trail. */}
        <button
          type="button"
          onClick={() => router.push("/api/request")}
          className="text-left text-[11px] text-fg-subtle underline-offset-2 transition-colors hover:text-foreground hover:underline"
        >
          Open the API request tool
        </button>
      </DialogContent>
    </Dialog>
  );
}

function countRequests(items: ApiItemDto[]): number {
  return items.reduce(
    (total, item) => total + (item.type === "folder" ? countRequests(item.children) : 1),
    0,
  );
}
