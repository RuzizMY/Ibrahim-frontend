"use client";

import { useState } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import {
  ChevronDown,
  ChevronRight,
  Copy,
  FileText,
  LayoutTemplate,
  MoreHorizontal,
  Plus,
  Trash2,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import type { PageNode } from "@/lib/api";
import { cn } from "@/lib/utils";
import { useLayoutStore } from "@/lib/store";
import {
  useCreatePage,
  useDeletePage,
  useDuplicatePage,
  useMovePage,
  usePageTree,
} from "@/hooks/api/usePages";
import { usePageTreeStream } from "@/hooks/api/usePageStream";
import { TemplateGalleryDialog } from "./templates/TemplateGalleryDialog";

/** Where a drop lands relative to the hovered row. */
type DropZone = "before" | "into" | "after";

interface DragState {
  id: string;
  overId: string | null;
  zone: DropZone | null;
}

/** Open the template gallery; `parentId` null builds at the top level. */
type OpenGallery = (parentId: string | null) => void;

export function PageTree() {
  const { data, isLoading } = usePageTree();
  const createPage = useCreatePage();
  const router = useRouter();
  usePageTreeStream();

  const [drag, setDrag] = useState<DragState | null>(null);
  // undefined = closed; one dialog for the whole tree
  const [galleryParent, setGalleryParent] = useState<string | null | undefined>(undefined);
  const openGallery: OpenGallery = (parentId) => setGalleryParent(parentId);

  const items = data?.items ?? [];

  return (
    <div className="space-y-1 mt-2">
      <div className="flex items-center justify-between px-2 py-1.5">
        <span className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
          Pages
        </span>
        <div className="flex items-center gap-0.5">
          <Button
            variant="ghost"
            size="icon"
            className="h-5 w-5 rounded-md p-0 text-muted-foreground hover:text-foreground"
            aria-label="New page from template"
            title="New from template"
            onClick={() => openGallery(null)}
          >
            <LayoutTemplate className="h-3.5 w-3.5" />
          </Button>
          <Button
            variant="ghost"
            size="icon"
            className="h-5 w-5 rounded-md p-0 text-muted-foreground hover:text-foreground"
            aria-label="New page"
            onClick={async () => {
              const page = await createPage.mutateAsync({});
              router.push(`/pages/${page.id}`);
            }}
          >
            <Plus className="h-3.5 w-3.5" />
          </Button>
        </div>
      </div>

      {isLoading && <p className="px-2 py-1 text-xs text-muted-foreground">Loading…</p>}

      {!isLoading && items.length === 0 && (
        <p className="px-2 py-1 text-xs text-muted-foreground">No pages yet</p>
      )}

      {items.map((node) => (
        <PageTreeNode
          key={node.id}
          node={node}
          depth={0}
          drag={drag}
          setDrag={setDrag}
          openGallery={openGallery}
        />
      ))}

      {data?.truncated && (
        <p className="px-2 py-1 text-xs text-muted-foreground">
          Showing the first 2000 pages — use search to find the rest.
        </p>
      )}

      {galleryParent !== undefined && (
        <TemplateGalleryDialog
          open
          onOpenChange={(open) => {
            if (!open) setGalleryParent(undefined);
          }}
          parentId={galleryParent}
        />
      )}
    </div>
  );
}

function PageTreeNode({
  node,
  depth,
  drag,
  setDrag,
  openGallery,
}: {
  node: PageNode;
  depth: number;
  drag: DragState | null;
  setDrag: (drag: DragState | null) => void;
  openGallery: OpenGallery;
}) {
  const pathname = usePathname();
  const router = useRouter();
  const { expandedPages, toggleExpandedPage } = useLayoutStore();
  const createPage = useCreatePage();
  const duplicate = useDuplicatePage();
  const remove = useDeletePage();
  const move = useMovePage();

  const expanded = expandedPages[node.id] ?? false;
  const active = pathname === `/pages/${node.id}`;
  const isDropTarget = drag?.overId === node.id && drag.id !== node.id;

  /**
   * Hand-rolled HTML5 drag and drop rather than a dnd library: this repo has
   * deliberately avoided one, and a tree only needs three drop zones. The row
   * rect is split into thirds — top reorders before, middle nests into, bottom
   * reorders after.
   */
  const zoneFor = (e: React.DragEvent<HTMLDivElement>): DropZone => {
    const rect = e.currentTarget.getBoundingClientRect();
    const offset = (e.clientY - rect.top) / rect.height;
    if (offset < 0.3) return "before";
    if (offset > 0.7) return "after";
    return "into";
  };

  const onDrop = async (e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    e.stopPropagation();
    const sourceId = e.dataTransfer.getData("text/page-id") || drag?.id;
    const zone = drag?.zone ?? zoneFor(e);
    setDrag(null);
    if (!sourceId || sourceId === node.id) return;

    // The server is the authority on cycles (409 page_cycle); this only avoids
    // the obvious self-drop. Dropping onto a descendant still round-trips and
    // is rejected there.
    if (zone === "into") {
      await move.mutateAsync({ id: sourceId, body: { parentId: node.id } });
      if (!expanded) toggleExpandedPage(node.id);
    } else if (zone === "before") {
      await move.mutateAsync({ id: sourceId, body: { parentId: node.parentId, beforeId: node.id } });
    } else {
      await move.mutateAsync({ id: sourceId, body: { parentId: node.parentId, afterId: node.id } });
    }
  };

  return (
    <div>
      <div
        draggable
        onDragStart={(e) => {
          e.dataTransfer.setData("text/page-id", node.id);
          e.dataTransfer.effectAllowed = "move";
          setDrag({ id: node.id, overId: null, zone: null });
        }}
        onDragEnd={() => setDrag(null)}
        onDragOver={(e) => {
          if (!drag || drag.id === node.id) return;
          e.preventDefault();
          e.dataTransfer.dropEffect = "move";
          const zone = zoneFor(e);
          if (drag.overId !== node.id || drag.zone !== zone) {
            setDrag({ ...drag, overId: node.id, zone });
          }
        }}
        onDragLeave={() => {
          if (drag?.overId === node.id) setDrag({ ...drag, overId: null, zone: null });
        }}
        onDrop={(e) => void onDrop(e)}
        style={{ paddingLeft: `${depth * 12 + 8}px` }}
        className={cn(
          "group relative flex items-center gap-1 rounded-lg py-1.5 pr-1 text-sm",
          active
            ? "bg-primary/15 font-medium text-primary shadow-sm"
            : "text-muted-foreground hover:bg-accent hover:text-accent-foreground",
          isDropTarget && drag?.zone === "into" && "ring-1 ring-primary",
        )}
      >
        {isDropTarget && drag?.zone === "before" && (
          <span className="pointer-events-none absolute inset-x-1 top-0 h-0.5 rounded bg-primary" />
        )}
        {isDropTarget && drag?.zone === "after" && (
          <span className="pointer-events-none absolute inset-x-1 bottom-0 h-0.5 rounded bg-primary" />
        )}

        <button
          type="button"
          aria-label={expanded ? "Collapse" : "Expand"}
          className={cn("shrink-0 rounded p-0.5 hover:bg-accent", !node.hasChildren && "invisible")}
          onClick={() => toggleExpandedPage(node.id)}
        >
          {expanded ? <ChevronDown className="h-3 w-3" /> : <ChevronRight className="h-3 w-3" />}
        </button>

        <Link href={`/pages/${node.id}`} className="flex min-w-0 flex-1 items-center gap-1.5">
          <span className="shrink-0 text-sm leading-none">
            {node.icon?.kind === "emoji" ? node.icon.value : <FileText className="h-3.5 w-3.5" />}
          </span>
          <span className="truncate">{node.title || "Untitled"}</span>
        </Link>

        <DropdownMenu>
          <DropdownMenuTrigger
            render={
              <Button
                variant="ghost"
                size="icon"
                aria-label="Page actions"
                className="h-5 w-5 shrink-0 opacity-0 group-hover:opacity-100"
              >
                <MoreHorizontal className="h-3.5 w-3.5" />
              </Button>
            }
          />
          <DropdownMenuContent align="end" className="w-48">
            <DropdownMenuItem
              className="cursor-pointer text-xs"
              onClick={async () => {
                const child = await createPage.mutateAsync({ parentId: node.id });
                if (!expanded) toggleExpandedPage(node.id);
                router.push(`/pages/${child.id}`);
              }}
            >
              <Plus className="h-3.5 w-3.5" />
              Add subpage
            </DropdownMenuItem>
            <DropdownMenuItem
              className="cursor-pointer text-xs"
              onClick={() => {
                if (!expanded) toggleExpandedPage(node.id);
                openGallery(node.id);
              }}
            >
              <LayoutTemplate className="h-3.5 w-3.5" />
              Add from template
            </DropdownMenuItem>
            <DropdownMenuItem
              className="cursor-pointer text-xs"
              onClick={() => duplicate.mutate({ id: node.id, includeChildren: true })}
            >
              <Copy className="h-3.5 w-3.5" />
              Duplicate
            </DropdownMenuItem>
            <DropdownMenuItem
              className="cursor-pointer text-xs text-destructive"
              onClick={async () => {
                await remove.mutateAsync({ id: node.id });
                if (active) router.push("/pages");
              }}
            >
              <Trash2 className="h-3.5 w-3.5" />
              Move to trash
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      </div>

      {expanded &&
        node.children.map((child) => (
          <PageTreeNode
            key={child.id}
            node={child}
            depth={depth + 1}
            drag={drag}
            setDrag={setDrag}
            openGallery={openGallery}
          />
        ))}
    </div>
  );
}
