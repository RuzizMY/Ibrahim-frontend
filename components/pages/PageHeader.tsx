"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  BookmarkPlus,
  ChevronRight,
  Copy,
  History,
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
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { useLayoutStore } from "@/lib/store";
import type { PageDetail, PageIcon, PageCover as PageCoverValue } from "@/lib/api";
import {
  useCreatePage,
  useDeletePage,
  useDuplicatePage,
  useUpdatePage,
} from "@/hooks/api/usePages";
import { IconPicker } from "./IconPicker";
import { PageCover } from "./PageCover";
import { SaveAsTemplateDialog } from "./templates/SaveAsTemplateDialog";
import { TemplateGalleryDialog } from "./templates/TemplateGalleryDialog";
import { VersionHistoryPanel } from "./VersionHistoryPanel";

const TITLE_DEBOUNCE_MS = 600;

export function PageHeader({
  page,
  editable,
  onCoverChange,
}: {
  page: PageDetail;
  editable: boolean;
  onCoverChange: (cover: PageCoverValue | null) => void;
}) {
  const router = useRouter();
  const update = useUpdatePage();
  const createPage = useCreatePage();
  const duplicate = useDuplicatePage();
  const remove = useDeletePage();
  const { setRightPanel } = useLayoutStore();

  const [title, setTitle] = useState(page.title);
  const [saveTemplateOpen, setSaveTemplateOpen] = useState(false);
  const [galleryOpen, setGalleryOpen] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  // Adopt a title changed elsewhere (another tab, a restore) unless the user is
  // mid-edit — clobbering their keystrokes would be worse than being stale.
  const dirty = useRef(false);
  useEffect(() => {
    if (!dirty.current) setTitle(page.title);
  }, [page.title]);

  const commitTitle = (value: string) => {
    dirty.current = false;
    if (value === page.title) return;
    update.mutate({ id: page.id, body: { title: value } });
  };

  const onTitleChange = (value: string) => {
    dirty.current = true;
    setTitle(value);
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => commitTitle(value), TITLE_DEBOUNCE_MS);
  };

  useEffect(() => () => { if (timer.current) clearTimeout(timer.current); }, []);

  const setIcon = (icon: PageIcon | null) => update.mutate({ id: page.id, body: { icon } });

  return (
    <div className="space-y-2">
      <nav className="flex flex-wrap items-center gap-1 text-xs text-fg-subtle">
        <Link href="/pages" className="hover:text-foreground">
          Pages
        </Link>
        {page.breadcrumb.map((crumb) => (
          <span key={crumb.id} className="flex items-center gap-1">
            <ChevronRight className="h-3 w-3 text-fg-subtle/60" />
            {crumb.id === page.id ? (
              <span className="text-muted-foreground">{crumb.title || "Untitled"}</span>
            ) : (
              <Link href={`/pages/${crumb.id}`} className="hover:text-foreground">
                {crumb.title || "Untitled"}
              </Link>
            )}
          </span>
        ))}
      </nav>

      <div className="flex items-start gap-2">
        <IconPicker icon={page.icon} onChange={setIcon} disabled={!editable} />

        <input
          value={title}
          onChange={(e) => onTitleChange(e.target.value)}
          onBlur={(e) => {
            if (timer.current) clearTimeout(timer.current);
            commitTitle(e.target.value);
          }}
          disabled={!editable}
          placeholder="Untitled"
          aria-label="Page title"
          className="min-w-0 flex-1 bg-transparent text-3xl font-semibold sm:text-4xl tracking-tight text-foreground outline-none placeholder:text-fg-subtle/50 disabled:cursor-default"
        />

        <div className="flex shrink-0 items-center gap-1 pt-3">
          <Button
            variant="ghost"
            size="icon"
            aria-label="Version history"
            onClick={() => setRightPanel("Version history", <VersionHistoryPanel pageId={page.id} />)}
          >
            <History className="h-4 w-4" />
          </Button>

          {editable && (
            <DropdownMenu>
              <DropdownMenuTrigger
                render={
                  <Button variant="ghost" size="icon" aria-label="Page actions">
                    <MoreHorizontal className="h-4 w-4" />
                  </Button>
                }
              />
              <DropdownMenuContent align="end" className="w-52">
                <DropdownMenuItem
                  className="cursor-pointer"
                  onClick={async () => {
                    const child = await createPage.mutateAsync({ parentId: page.id });
                    router.push(`/pages/${child.id}`);
                  }}
                >
                  <Plus className="h-3.5 w-3.5" />
                  Add subpage
                </DropdownMenuItem>
                <DropdownMenuItem className="cursor-pointer" onClick={() => setGalleryOpen(true)}>
                  <LayoutTemplate className="h-3.5 w-3.5" />
                  Add subpage from template
                </DropdownMenuItem>
                <DropdownMenuItem
                  className="cursor-pointer"
                  onClick={async () => {
                    const copy = await duplicate.mutateAsync({ id: page.id, includeChildren: true });
                    router.push(`/pages/${copy.id}`);
                  }}
                >
                  <Copy className="h-3.5 w-3.5" />
                  Duplicate
                </DropdownMenuItem>
                <DropdownMenuItem className="cursor-pointer" onClick={() => setSaveTemplateOpen(true)}>
                  <BookmarkPlus className="h-3.5 w-3.5" />
                  Save as template
                </DropdownMenuItem>
                <DropdownMenuSeparator />
                <DropdownMenuItem
                  className="cursor-pointer text-error"
                  onClick={async () => {
                    // soft delete — recoverable from the archived list, so no confirm dialog
                    await remove.mutateAsync({ id: page.id });
                    router.push("/pages");
                  }}
                >
                  <Trash2 className="h-3.5 w-3.5" />
                  Move to trash
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          )}
        </div>
      </div>

      {/* mounted only while open: the save form seeds from the page as it is
          now, and the gallery does not fetch the catalogue on every page view */}
      {saveTemplateOpen && (
        <SaveAsTemplateDialog page={page} open onOpenChange={setSaveTemplateOpen} />
      )}
      {galleryOpen && <TemplateGalleryDialog open onOpenChange={setGalleryOpen} parentId={page.id} />}

      {/* the "Add cover" affordance; the rendered cover itself sits full-bleed
          above this header, in the route */}
      {!page.cover && editable && (
        <div className="-ml-3 pb-1">
          <PageCover pageId={page.id} cover={null} editable onChange={onCoverChange} />
        </div>
      )}
    </div>
  );
}
