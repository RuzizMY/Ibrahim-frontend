"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { FileText, LayoutTemplate, Plus, Search } from "lucide-react";
import { Button } from "@/components/ui/button";
import { EmptyState, Eyebrow, Frame, Meta } from "@/components/ops";
import { PageSearchDialog } from "@/components/pages/PageSearchDialog";
import { TemplateGalleryDialog } from "@/components/pages/templates/TemplateGalleryDialog";
import { useCreatePage, usePages } from "@/hooks/api";

export default function PagesIndex() {
  const router = useRouter();
  const [searchOpen, setSearchOpen] = useState(false);
  const [galleryOpen, setGalleryOpen] = useState(false);
  const { data, isLoading } = usePages({ limit: 30 });
  const createPage = useCreatePage();

  // ⌘K / Ctrl-K quick switcher
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key.toLowerCase() === "k" && (e.metaKey || e.ctrlKey)) {
        e.preventDefault();
        setSearchOpen(true);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  const recents = data?.items ?? [];

  return (
    <div className="@container mx-auto w-full max-w-7xl space-y-5 p-4 lg:p-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <Eyebrow>Knowledge</Eyebrow>
          <h1 className="mt-1 text-2xl font-semibold tracking-tight">Pages</h1>
          <p className="mt-1 text-[13px] text-muted-foreground">
            Docs, runbooks and notes — block-based, searchable, versioned.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Button variant="outline" onClick={() => setSearchOpen(true)}>
            <Search className="mr-2 h-4 w-4" />
            Search
            <kbd className="ml-2 rounded border border-border px-1 text-[11px] text-fg-subtle">
              ⌘K
            </kbd>
          </Button>
          <Button variant="outline" onClick={() => setGalleryOpen(true)}>
            <LayoutTemplate className="mr-2 h-4 w-4" />
            New from template
          </Button>
          <Button
            disabled={createPage.isPending}
            onClick={async () => {
              const page = await createPage.mutateAsync({});
              router.push(`/pages/${page.id}`);
            }}
          >
            <Plus className="mr-2 h-4 w-4" />
            New page
          </Button>
        </div>
      </div>

      <Frame
        crumbs={["pages", "recently updated"]}
        right={<Meta parts={[recents.length > 0 && `${recents.length} pages`, "newest first"]} />}
        bodyClassName="p-0 sm:p-0"
      >
        {isLoading && <p className="px-4 py-3 text-[13px] text-fg-subtle">Loading…</p>}

        {!isLoading && recents.length === 0 && (
          <EmptyState
            icon={<FileText />}
            title="No pages yet"
            description="Create one to start writing. Type “/” in the editor for blocks."
            action={
              <Button variant="outline" size="sm" onClick={() => setGalleryOpen(true)}>
                <LayoutTemplate className="mr-2 h-4 w-4" />
                Start from a template
              </Button>
            }
          />
        )}

        {recents.length > 0 && (
          <ul className="space-y-0.5 p-2">
            {recents.map((page) => (
              <li key={page.id}>
                <Link
                  href={`/pages/${page.id}`}
                  className="flex h-9 items-center gap-3 rounded-md px-2.5 text-[13px] transition-colors hover:bg-elev-3"
                >
                  <span className="flex w-4 shrink-0 justify-center text-sm leading-none">
                    {page.icon?.kind === "emoji" ? (
                      page.icon.value
                    ) : (
                      <FileText className="size-3.5 text-fg-subtle" />
                    )}
                  </span>
                  <span className="min-w-0 flex-1 truncate text-foreground">{page.title || "Untitled"}</span>
                  <Meta
                    className="shrink-0"
                    parts={[`${page.blockCount} blocks`, new Date(page.updatedAt).toLocaleDateString()]}
                  />
                </Link>
              </li>
            ))}
          </ul>
        )}
      </Frame>

      <PageSearchDialog open={searchOpen} onOpenChange={setSearchOpen} />
      {galleryOpen && <TemplateGalleryDialog open onOpenChange={setGalleryOpen} />}
    </div>
  );
}
