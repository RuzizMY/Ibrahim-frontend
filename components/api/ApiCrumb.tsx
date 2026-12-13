"use client";

// Topbar scope on the API Client and a collection's home page:
//   workspace / Billing API ⌄ / GET List invoices ⌄
// The API twin of components/query/DataCrumb: two click-to-open menus with a
// search box — the collection, and the request inside it (grouped by folder).
//
// Which collection and request a page shows is read, not stored here: the API
// Client → its active tab (the collection is whichever holds that request);
// /api/collections/<id> → the URL.

import { useMemo, useState } from "react";
import { usePathname, useRouter } from "next/navigation";
import { Check, ChevronsUpDown, Layers, List } from "lucide-react";
import { Popover } from "@/components/pages/database/ui/Popover";
import { CrumbSep, SearchMenu, crumbButton } from "@/components/layout/crumb-menu";
import { MethodLabel } from "@/components/api/method";
import { useApiCollections } from "@/hooks/api/useApiBuilder";
import { apiCollectionsToUi } from "@/lib/api-collections-map";
import { collectionOf, collectionRequests, isApiCollectionPath, openApiRequest, openCollection, type ApiObject } from "@/lib/api-objects";
import { useApiRequestTabs } from "@/lib/api-request-tabs";
import type { ApiCollection } from "@/lib/api-collections";
import { cn } from "@/lib/utils";

/** Routes that show an API collection scope. */
export function apiCrumbKey(pathname: string): string | null {
  return isApiCollectionPath(pathname) ? pathname : null;
}

export function ApiCrumb({ id: pathnameKey }: { id: string }) {
  const pathname = usePathname() ?? pathnameKey;
  const router = useRouter();
  const activeTab = useApiRequestTabs((s) => s.active);
  const [colOpen, setColOpen] = useState(false);
  const [reqOpen, setReqOpen] = useState(false);

  const colsQ = useApiCollections();
  const collections = useMemo(() => apiCollectionsToUi(colsQ.data?.items ?? []), [colsQ.data]);

  const home = /^\/api\/collections\/([^/]+)/.exec(pathname);
  const requestId = home ? null : activeTab;
  const collection = home
    ? (collections.find((c) => c.id === decodeURIComponent(home[1]!)) ?? null)
    : collectionOf(requestId, collections);
  const objects = useMemo(() => (collection ? collectionRequests(collection) : []), [collection]);
  const current = objects.find((o) => o.id === requestId) ?? null;

  const pickCollection = (c: ApiCollection) => {
    setColOpen(false);
    openCollection(router.push, c);
  };
  const pickRequest = (o: ApiObject) => {
    setReqOpen(false);
    if (collection) openApiRequest(router.push, collection.id, o.request);
  };

  return (
    <>
      <Popover
        open={colOpen}
        onOpenChange={setColOpen}
        className="w-max min-w-72 max-w-[min(28rem,calc(100vw-1rem))] p-0"
        trigger={
          <button type="button" aria-label="Switch collection" className={crumbButton}>
            <Layers aria-hidden className="size-3.5 shrink-0 text-muted-foreground" />
            <span className={cn("truncate", !collection && "font-normal text-muted-foreground")}>
              {collection?.name ?? "Pick a collection"}
            </span>
            <ChevronsUpDown aria-hidden className="size-3.5 shrink-0 opacity-50" />
          </button>
        }
      >
        <SearchMenu
          items={collections.map((c) => ({ key: c.id, label: c.name, group: null, collection: c }))}
          placeholder="Find a collection"
          isLoading={colsQ.isLoading}
          empty="No collection matches."
          onPick={(it) => pickCollection(it.collection)}
          render={(it) => (
            <>
              <Layers aria-hidden className="size-3.5 shrink-0 text-muted-foreground" />
              <span className="min-w-0 flex-1 truncate">{it.label}</span>
              <span className="shrink-0 text-xs tabular-nums text-muted-foreground">
                {collectionRequests(it.collection).length}
              </span>
              {it.key === collection?.id && <Check aria-hidden className="size-4 shrink-0" />}
            </>
          )}
        />
      </Popover>

      {collection && (
        <>
          <CrumbSep className="hidden sm:inline" />
          <Popover
            open={reqOpen}
            onOpenChange={setReqOpen}
            className="w-80 p-0"
            trigger={
              <button type="button" aria-label="Switch request" className={cn(crumbButton, "hidden sm:flex")}>
                {current && <MethodLabel method={current.request.method} />}
                <span className={cn("truncate", !current && "font-normal text-muted-foreground")}>
                  {current?.name ?? "Pick a request"}
                </span>
                <ChevronsUpDown aria-hidden className="size-3.5 shrink-0 opacity-50" />
              </button>
            }
          >
            <SearchMenu
              items={objects.map((o) => ({ key: o.id, label: `${o.request.method} ${o.name}`, group: o.group, object: o }))}
              placeholder="Find a request"
              empty="No request matches."
              onPick={(it) => pickRequest(it.object)}
              render={(it) => (
                <>
                  <MethodLabel method={it.object.request.method} className="w-11" />
                  <span className="min-w-0 flex-1 truncate">{it.object.name}</span>
                  {it.key === current?.id && <Check aria-hidden className="size-4 shrink-0" />}
                </>
              )}
              footer={
                <button
                  type="button"
                  onClick={() => {
                    setReqOpen(false);
                    router.push(`/api/collections/${collection.id}`);
                  }}
                  className="flex h-8 w-full items-center gap-2 rounded-md px-2 text-sm hover:bg-accent"
                >
                  <List aria-hidden className="size-4" />
                  All requests in {collection.name}
                </button>
              }
            />
          </Popover>
        </>
      )}
    </>
  );
}
