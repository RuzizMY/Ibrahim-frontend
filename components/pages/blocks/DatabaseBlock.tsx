"use client";

import dynamic from "next/dynamic";
import { createReactBlockSpec } from "@blocknote/react";
import { Database } from "lucide-react";
import { usePageBlockContext } from "./context";
import { Skeleton } from "@/components/ops";

// Loaded on demand: most pages carry no database, and the full database UI
// (views, property editors, pickers) is heavy.
const DatabaseView = dynamic(() => import("@/components/pages/database/DatabaseView"), {
  ssr: false,
  loading: () => <Skeleton className="h-40 w-full rounded-lg" />,
});

/** An inline M3 database — the block only holds the id; everything else is the database's own. */
export const DatabaseBlock = createReactBlockSpec(
  {
    type: "database",
    content: "none",
    propSchema: {
      databaseId: { default: "" },
      // optional: pins the block to one view (templates' "My tasks" / "Backlog" pages);
      // no default, so loading a block without it never reads as an edit
      viewId: { default: undefined, type: "string" },
    },
  },
  {
    render: function DatabaseBlockView({ block }) {
      const { editable } = usePageBlockContext();
      const { databaseId, viewId } = block.props;
      if (!databaseId) {
        return (
          <div className="flex w-full items-center gap-2 rounded-lg border border-dashed border-border px-3 py-4 text-sm text-muted-foreground">
            <Database className="h-4 w-4" />
            This database block is not linked to a database.
          </div>
        );
      }
      return (
        // the database UI has its own inputs and drag handles; keep ProseMirror out of it
        <div contentEditable={false} className="w-full min-w-0">
          <DatabaseView databaseId={databaseId} initialViewId={viewId || undefined} inline editable={editable} />
        </div>
      );
    },
  },
);
