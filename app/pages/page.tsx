"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { FileText, LayoutTemplate, Plus, Search } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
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
    <div className="p-6 space-y-6">
      <div className="flex items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">Pages</h1>
          <p className="text-sm text-muted-foreground">
            Docs, runbooks and notes — block-based, searchable, versioned.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <Button variant="outline" onClick={() => setSearchOpen(true)}>
            <Search className="mr-2 h-4 w-4" />
            Search
            <kbd className="ml-2 rounded border border-border px-1 text-[10px] text-muted-foreground">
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

      <Card>
        <CardHeader>
          <CardTitle>Recently updated</CardTitle>
          <CardDescription>Every page in this workspace, newest first.</CardDescription>
        </CardHeader>
        <CardContent>
          {isLoading && <p className="text-sm text-muted-foreground">Loading…</p>}

          {!isLoading && recents.length === 0 && (
            <div className="flex flex-col items-center gap-2 py-12 text-center">
              <FileText className="h-8 w-8 text-muted-foreground" />
              <p className="text-sm font-medium">No pages yet</p>
              <p className="text-sm text-muted-foreground">
                Create one to start writing. Type “/” in the editor for blocks.
              </p>
              <Button variant="outline" size="sm" className="mt-2" onClick={() => setGalleryOpen(true)}>
                <LayoutTemplate className="mr-2 h-4 w-4" />
                Start from a template
              </Button>
            </div>
          )}

          <ul className="divide-y divide-border/60">
            {recents.map((page) => (
              <li key={page.id}>
                <Link
                  href={`/pages/${page.id}`}
                  className="flex items-center gap-3 py-2.5 hover:bg-accent/40"
                >
                  <span className="text-base leading-none">
                    {page.icon?.kind === "emoji" ? (
                      page.icon.value
                    ) : (
                      <FileText className="h-4 w-4 text-muted-foreground" />
                    )}
                  </span>
                  <span className="min-w-0 flex-1 truncate text-sm">{page.title || "Untitled"}</span>
                  <span className="shrink-0 text-xs text-muted-foreground">
                    {page.blockCount} blocks
                  </span>
                  <span className="shrink-0 text-xs text-muted-foreground">
                    {new Date(page.updatedAt).toLocaleDateString()}
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        </CardContent>
      </Card>

      <PageSearchDialog open={searchOpen} onOpenChange={setSearchOpen} />
      {galleryOpen && <TemplateGalleryDialog open onOpenChange={setGalleryOpen} />}
    </div>
  );
}
