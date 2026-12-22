"use client";

// A collection's home: its requests, grouped by folder, as one searchable list.
// Opening a collection from the sidebar lands here until a request has been
// opened in it; after that it lands on the last request opened (lib/api-objects.ts).
// Switching collection or request is the topbar's job (components/api/ApiCrumb).

import { use, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { ChevronRight, DatabaseZap, FilePlus2, FolderPlus, Layers, MoreHorizontal, Pencil, Search, Share2, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { QueryState } from "@/components/api/QueryState";
import { MethodLabel } from "@/components/api/method";
import { toast } from "@/components/api/toast";
import { ApiAddDialog, CollectionActionDialog, type ApiAddMode } from "@/components/api/CollectionDialogs";
import { Frame, PageHeader, StatusDot, confirmAction } from "@/components/ops";
import { useApiCollection, useDeleteApiCollection } from "@/hooks/api/useApiBuilder";
import { apiCollectionToUi } from "@/lib/api-collections-map";
import { collectionRequests, openApiRequest, type ApiObject } from "@/lib/api-objects";

export default function CollectionHomePage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  const router = useRouter();
  const colQ = useApiCollection(id);
  const collection = useMemo(() => (colQ.data ? apiCollectionToUi(colQ.data) : null), [colQ.data]);
  const objects = useMemo(() => (collection ? collectionRequests(collection) : []), [collection]);
  const deleteColM = useDeleteApiCollection();

  const [q, setQ] = useState("");
  const [addMode, setAddMode] = useState<ApiAddMode | null>(null);
  const [action, setAction] = useState<null | { mode: "rename" | "share"; id: string; name: string }>(null);

  const needle = q.trim().toLowerCase();
  const groups = useMemo(() => {
    const m = new Map<string, ApiObject[]>();
    for (const o of objects) {
      if (needle && !`${o.group ?? ""} ${o.name} ${o.request.method} ${o.request.url}`.toLowerCase().includes(needle)) continue;
      m.set(o.group ?? "", [...(m.get(o.group ?? "") ?? []), o]);
    }
    return [...m.entries()];
  }, [objects, needle]);
  const shownCount = groups.reduce((n, [, items]) => n + items.length, 0);

  const remove = async () => {
    if (!collection) return;
    const ok = await confirmAction({
      title: `Delete the collection "${collection.name}"?`,
      description: "Every request saved in it is deleted with it. This cannot be undone.",
      confirmLabel: "Delete collection",
      tone: "danger",
    });
    if (!ok) return;
    deleteColM.mutate(collection.id, {
      onSuccess: () => router.push("/api/request"),
      onError: (err) => toast.error(err instanceof Error ? err.message : "Failed to delete"),
    });
  };

  return (
    <div className="@container w-full space-y-5 p-3 sm:p-4">
      <QueryState isLoading={colQ.isLoading} isError={colQ.isError} error={colQ.error} onRetry={() => colQ.refetch()}>
        {collection && (
          <>
            <PageHeader
              title={collection.name}
              description="Pick a request to open it. Opening one remembers it, so the sidebar returns you there next time."
              actions={
                <>
                  <Button variant="outline" size="sm" onClick={() => setAddMode("request")}>
                    <FilePlus2 className="size-3.5" />
                    New request
                  </Button>
                  <DropdownMenu>
                    <DropdownMenuTrigger
                      render={<Button variant="ghost" size="icon" aria-label="Collection actions" className="size-8" />}
                    >
                      <MoreHorizontal className="size-4" />
                    </DropdownMenuTrigger>
                    <DropdownMenuContent align="end" className="w-44">
                      <DropdownMenuItem onClick={() => setAddMode("folder")}>
                        <FolderPlus className="size-3.5" />
                        New folder
                      </DropdownMenuItem>
                      <DropdownMenuItem onClick={() => setAction({ mode: "rename", id: collection.id, name: collection.name })}>
                        <Pencil className="size-3.5" />
                        Rename
                      </DropdownMenuItem>
                      <DropdownMenuItem onClick={() => setAction({ mode: "share", id: collection.id, name: collection.name })}>
                        <Share2 className="size-3.5" />
                        Share
                      </DropdownMenuItem>
                      <DropdownMenuSeparator />
                      <DropdownMenuItem className="text-destructive" onClick={remove}>
                        <Trash2 className="size-3.5" />
                        Delete
                      </DropdownMenuItem>
                    </DropdownMenuContent>
                  </DropdownMenu>
                </>
              }
            />

            <Frame
              crumbs={[collection.name, "Requests in this collection"]}
              description="Every request saved in the collection, grouped by folder."
              bodyClassName="p-0 space-y-0 sm:p-0"
              right={
                <div className="relative">
                  <Search aria-hidden className="pointer-events-none absolute top-1/2 left-2 size-3.5 -translate-y-1/2 text-muted-foreground" />
                  <Input
                    autoFocus
                    value={q}
                    onChange={(e) => setQ(e.target.value)}
                    placeholder="Find a request"
                    className="h-7 w-56 pl-7 text-sm"
                  />
                </div>
              }
            >
              <QueryState
                isLoading={false}
                isError={false}
                isEmpty={shownCount === 0}
                emptyIcon={Layers}
                emptyTitle={objects.length === 0 ? "No requests yet" : "No request matches"}
                emptyText={objects.length === 0 ? "Add the first request with New request." : "Try another name or URL."}
              >
                <div className="divide-y divide-border">
                  {groups.map(([group, items]) => (
                    <div key={group || "_"}>
                      {group && (
                        <div className="bg-muted/40 px-3 py-1.5 text-xs font-medium text-muted-foreground sm:px-4">
                          {group} <span className="tabular-nums">· {items.length}</span>
                        </div>
                      )}
                      <ul>
                        {items.map((o) => (
                          <li key={o.id} className="border-b border-border last:border-b-0">
                            <button
                              type="button"
                              onClick={() => openApiRequest(router.push, collection.id, o.request)}
                              className="group flex h-9 w-full items-center gap-2.5 px-3 text-left text-sm hover:bg-muted/40 sm:px-4"
                            >
                              <MethodLabel method={o.request.method} className="w-12" />
                              <span className="min-w-0 shrink-0 truncate font-medium">{o.name}</span>
                              <span className="min-w-0 flex-1 truncate font-mono text-xs text-muted-foreground">
                                {o.request.url}
                              </span>
                              {o.request.source === "sql" && (
                                <DatabaseZap aria-label="SQL API" className="size-3.5 shrink-0 text-muted-foreground" />
                              )}
                              {o.request.endpoint?.deployment.status === "deployed" && <StatusDot status="ok" />}
                              <ChevronRight aria-hidden className="size-4 shrink-0 text-muted-foreground opacity-0 group-hover:opacity-100" />
                            </button>
                          </li>
                        ))}
                      </ul>
                    </div>
                  ))}
                </div>
              </QueryState>
            </Frame>
          </>
        )}
      </QueryState>

      {addMode && <ApiAddDialog mode={addMode} defaultCollectionId={id} onClose={() => setAddMode(null)} />}
      {action && <CollectionActionDialog key={action.id + action.mode} action={action} onClose={() => setAction(null)} />}
    </div>
  );
}
