"use client";

import { use } from "react";
import dynamic from "next/dynamic";
import { FileQuestion } from "lucide-react";
import { EmptyState } from "@/components/ops";
import { PageCover } from "@/components/pages/PageCover";
import { PageHeader } from "@/components/pages/PageHeader";
import DatabaseView from "@/components/pages/database/DatabaseView";
import RowPropertiesPanel from "@/components/pages/database/RowPropertiesPanel";
import { useAuthStore } from "@/lib/auth-store";
import type { PageCover as PageCoverValue } from "@/lib/api";
import { useDatabase, useDatabaseLookup, usePage, usePageBlocks, useUpdatePage } from "@/hooks/api";

// BlockNote needs `window`, and ssr:false also sidesteps the whole class of
// React-19/Next-15 hydration issues with third-party editors.
const PageEditor = dynamic(() => import("@/components/pages/PageEditor"), {
  ssr: false,
  loading: () => <div className="h-64 animate-pulse rounded-lg bg-elev-2" />,
});

export default function PageDetailRoute({ params }: { params: Promise<{ pageId: string }> }) {
  const { pageId } = use(params);

  const { data: page, isLoading, error } = usePage(pageId);
  const { data: blocks, isLoading: blocksLoading } = usePageBlocks(pageId);
  const update = useUpdatePage();
  // Is this page a database host, or a row of one? Neither → plain page.
  const { data: lookup } = useDatabaseLookup(pageId);
  const hostedId = lookup?.database?.id;
  const { data: hosted } = useDatabase(hostedId);

  const role = useAuthStore((s) => s.workspaces.find((w) => w.id === s.activeWorkspaceId)?.role);
  const editable = role === "editor" || role === "admin" || role === "owner";

  if (isLoading || blocksLoading) {
    return (
      <div className="w-full space-y-4 px-4 py-10 sm:px-8 lg:px-12">
        <div className="h-10 w-2/3 animate-pulse rounded bg-elev-2" />
        <div className="h-64 animate-pulse rounded-lg bg-elev-2" />
      </div>
    );
  }

  if (error || !page) {
    return (
      <div className="p-4 sm:p-6">
        <EmptyState
          className="py-24"
          icon={<FileQuestion />}
          title="Page not found"
          description="It may have been deleted, or you may not have access to it."
        />
      </div>
    );
  }

  const embedsHosted = Boolean(
    hostedId && blocks?.items.some((b) => b.type === "database" && b.props.databaseId === hostedId),
  );
  const setCover = (cover: PageCoverValue | null) => update.mutate({ id: pageId, body: { cover } });

  return (
    <div className="pb-24">
      {page.cover && (
        <PageCover pageId={pageId} cover={page.cover} editable={editable} onChange={setCover} />
      )}

      {/* full-bleed cover above, full-width content below — blocks use the
          whole viewport rather than a centred reading column */}
      <div className="w-full px-4 pt-6 sm:px-8 lg:px-12">
        <PageHeader page={page} editable={editable} onCoverChange={setCover} />

        {lookup?.row && (
          <div className="mt-4">
            <RowPropertiesPanel databaseId={lookup.row.databaseId} rowId={pageId} editable={editable} />
          </div>
        )}

        {/* an inline database renders through its `database` block; the host
            page shows it full-page unless that block already sits in its body */}
        {hostedId && hosted && !(hosted.inline && embedsHosted) && (
          <div className="mt-6">
            <DatabaseView databaseId={hostedId} editable={editable} />
          </div>
        )}

        <div className="mt-6">
          <PageEditor
            key={pageId}
            pageId={pageId}
            initialRows={blocks?.items ?? []}
            initialVersion={blocks?.version ?? page.version}
            editable={editable}
          />
        </div>
      </div>
    </div>
  );
}
