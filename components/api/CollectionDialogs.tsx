"use client";

// The collection dialogs — new collection / folder / request, rename, share.
// Each owns its mutations, so the sidebar's "+" menu and the collection home
// page open the same dialog and get the same result.

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { toast } from "@/components/api/toast";
import { methodTextClass } from "@/components/api/method";
import {
  useApiCollections,
  useCreateApiCollection,
  usePutCollectionItems,
  useRenameApiCollection,
  useShareCollection,
} from "@/hooks/api/useApiBuilder";
import type { ApiFolder, HttpMethod } from "@/lib/api-collections";
import { apiCollectionsToUi, apiItemToRequest, appendItem, newFolderItem, newHttpItem } from "@/lib/api-collections-map";
import { openApiRequest } from "@/lib/api-objects";
import { cn } from "@/lib/utils";

export type ApiAddMode = "collection" | "folder" | "request";

const DIALOG_TITLE: Record<ApiAddMode, string> = {
  collection: "New collection",
  folder: "New folder",
  request: "New API request",
};

/**
 * New collection / folder / request. A new collection opens its home page; a new
 * request opens in the API Client.
 */
export function ApiAddDialog({
  mode,
  defaultCollectionId,
  onClose,
}: {
  mode: ApiAddMode;
  defaultCollectionId?: string;
  onClose: () => void;
}) {
  const router = useRouter();
  const { data } = useApiCollections();
  const raw = data?.items ?? [];
  const collections = apiCollectionsToUi(raw);
  const createColM = useCreateApiCollection();
  const putItemsM = usePutCollectionItems();

  const [name, setName] = useState("");
  const [collectionId, setCollectionId] = useState(defaultCollectionId ?? collections[0]?.id ?? "");
  const [folderId, setFolderId] = useState("root");
  const [method, setMethod] = useState<HttpMethod>("GET");

  const folders = (collections.find((c) => c.id === collectionId)?.items.filter((i) => i.type === "folder") ??
    []) as ApiFolder[];

  const canCreate = name.trim().length > 0 && (mode === "collection" || !!collectionId);

  const fail = (what: string) => (err: unknown) => toast.error(err instanceof Error ? err.message : `Failed to create ${what}`);

  const handleCreate = () => {
    if (!canCreate) return;
    const trimmed = name.trim();
    if (mode === "collection") {
      createColM.mutate(
        { name: trimmed },
        { onSuccess: (col) => router.push(`/api/collections/${col.id}`), onError: fail("collection") },
      );
    } else {
      const col = raw.find((c) => c.id === collectionId);
      if (!col) return;
      if (mode === "folder") {
        const id = `fld-${crypto.randomUUID().slice(0, 8)}`;
        putItemsM.mutate(
          { id: collectionId, items: appendItem(col.items, null, newFolderItem(id, trimmed)) },
          { onError: fail("folder") },
        );
      } else {
        const id = `req-${crypto.randomUUID().slice(0, 8)}`;
        const item = newHttpItem(id, trimmed, method);
        putItemsM.mutate(
          { id: collectionId, items: appendItem(col.items, folderId === "root" ? null : folderId, item) },
          {
            onSuccess: () => openApiRequest(router.push, collectionId, apiItemToRequest(item)),
            onError: fail("request"),
          },
        );
      }
    }
    onClose();
  };

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{DIALOG_TITLE[mode]}</DialogTitle>
        </DialogHeader>

        <div className="space-y-3">
          <div className="space-y-1.5">
            <span className="text-xs text-muted-foreground">Name</span>
            <Input
              autoFocus
              value={name}
              onChange={(e) => setName(e.target.value)}
              onKeyDown={(e) => e.key === "Enter" && handleCreate()}
              placeholder={mode === "collection" ? "e.g. Billing API" : mode === "folder" ? "e.g. Invoices" : "e.g. List invoices"}
              className="h-8 text-xs"
            />
          </div>

          {mode !== "collection" && (
            <div className="space-y-1.5">
              <span className="text-xs text-muted-foreground">Collection</span>
              <Select
                value={collectionId}
                onValueChange={(v) => {
                  setCollectionId(v ?? "");
                  setFolderId("root");
                }}
              >
                <SelectTrigger className="h-8 w-full text-xs">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {collections.map((c) => (
                    <SelectItem key={c.id} value={c.id}>
                      {c.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          )}

          {mode === "request" && (
            <>
              <div className="space-y-1.5">
                <span className="text-xs text-muted-foreground">Folder</span>
                <Select value={folderId} onValueChange={(v) => setFolderId(v ?? "root")}>
                  <SelectTrigger className="h-8 w-full text-xs">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="root">— collection root —</SelectItem>
                    {folders.map((f) => (
                      <SelectItem key={f.id} value={f.id}>
                        {f.name}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-1.5">
                <span className="text-xs text-muted-foreground">Method</span>
                <Select value={method} onValueChange={(v) => setMethod((v as HttpMethod) ?? "GET")}>
                  <SelectTrigger className="h-8 w-full text-xs">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {(["GET", "POST", "PUT", "PATCH", "DELETE"] as HttpMethod[]).map((m) => (
                      <SelectItem key={m} value={m} className={cn("text-xs font-medium", methodTextClass(m))}>
                        {m}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            </>
          )}
        </div>

        <DialogFooter>
          <Button variant="outline" size="sm" onClick={onClose}>
            Cancel
          </Button>
          <Button size="sm" disabled={!canCreate} onClick={handleCreate}>
            Create
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/** Rename a collection, or share it (by email, or as a link when the email is blank). */
export function CollectionActionDialog({
  action,
  onClose,
}: {
  action: { mode: "rename" | "share"; id: string; name: string };
  onClose: () => void;
}) {
  const renameColM = useRenameApiCollection();
  const shareColM = useShareCollection();
  const [name, setName] = useState(action.name);
  const [email, setEmail] = useState("");
  const [access, setAccess] = useState<"view" | "edit">("view");

  const submit = () => {
    if (action.mode === "rename") {
      if (name.trim())
        renameColM.mutate(
          { id: action.id, name: name.trim() },
          { onError: (err) => toast.error(err instanceof Error ? err.message : "Failed to rename") },
        );
    } else {
      const to = email.trim() || undefined;
      shareColM.mutate(
        { id: action.id, email: to, access },
        {
          onSuccess: () => toast.success(to ? `Shared with ${to}` : "Share link created"),
          onError: (err) => toast.error(err instanceof Error ? err.message : "Failed to share"),
        },
      );
    }
    onClose();
  };

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{action.mode === "rename" ? "Rename collection" : `Share "${action.name}"`}</DialogTitle>
        </DialogHeader>

        {action.mode === "rename" ? (
          <div className="space-y-1.5">
            <span className="text-xs text-muted-foreground">Name</span>
            <Input
              autoFocus
              value={name}
              onChange={(e) => setName(e.target.value)}
              onKeyDown={(e) => e.key === "Enter" && submit()}
              className="h-8 text-xs"
            />
          </div>
        ) : (
          <div className="space-y-3">
            <div className="space-y-1.5">
              <span className="text-xs text-muted-foreground">Invite by email (leave blank to create a shareable link)</span>
              <Input
                autoFocus
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                onKeyDown={(e) => e.key === "Enter" && submit()}
                placeholder="teammate@company.com"
                className="h-8 text-xs"
              />
            </div>
            <div className="space-y-1.5">
              <span className="text-xs text-muted-foreground">Access</span>
              <Select value={access} onValueChange={(v) => setAccess((v as "view" | "edit") ?? "view")}>
                <SelectTrigger className="h-8 w-full text-xs">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="view" className="text-xs">
                    Can view
                  </SelectItem>
                  <SelectItem value="edit" className="text-xs">
                    Can edit
                  </SelectItem>
                </SelectContent>
              </Select>
            </div>
          </div>
        )}

        <DialogFooter>
          <Button variant="outline" size="sm" onClick={onClose}>
            Cancel
          </Button>
          <Button size="sm" onClick={submit}>
            {action.mode === "rename" ? "Save" : "Share"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
