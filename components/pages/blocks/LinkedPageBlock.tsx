"use client";

import { useRouter } from "next/navigation";
import { createReactBlockSpec } from "@blocknote/react";
import { ArrowUpRight, FileQuestion, FileText } from "lucide-react";
import { usePage } from "@/hooks/api/usePages";
import { cn } from "@/lib/utils";

/**
 * A link card to another page. Title and icon are read live, so a rename shows
 * up everywhere; the inline content is the label the block was written with,
 * shown only while the live page is unavailable (loading, deleted, no access)
 * and kept so a downgraded client still sees readable text.
 */
export const LinkedPageBlock = createReactBlockSpec(
  {
    type: "linkedPage",
    content: "inline",
    propSchema: {
      pageId: { default: "" },
    },
  },
  {
    render: function LinkedPage({ block, contentRef }) {
      const router = useRouter();
      const { pageId } = block.props;
      const { data: page, isError } = usePage(pageId || undefined);
      const missing = !pageId || isError;
      const live = page && !page.archivedAt;

      const open = () => {
        if (pageId && !missing) router.push(`/pages/${pageId}`);
      };

      return (
        <div
          className={cn(
            "group flex w-full items-center gap-2 rounded-lg border border-border/60 px-3 py-2 transition-colors",
            !missing && "hover:bg-accent/40",
          )}
        >
          <button
            type="button"
            contentEditable={false}
            onClick={open}
            disabled={missing}
            aria-label="Open linked page"
            className="flex shrink-0 items-center text-base leading-none disabled:cursor-default"
          >
            {missing ? (
              <FileQuestion className="h-4 w-4 text-muted-foreground" />
            ) : page?.icon?.kind === "emoji" ? (
              page.icon.value
            ) : (
              <FileText className="h-4 w-4 text-muted-foreground" />
            )}
          </button>

          {live && (
            <button
              type="button"
              contentEditable={false}
              onClick={open}
              className="min-w-0 flex-1 truncate text-left text-sm font-medium text-foreground underline-offset-4 group-hover:underline"
            >
              {page.title || "Untitled"}
            </button>
          )}
          {/* always mounted: ProseMirror owns this node for the block's lifetime */}
          <div
            ref={contentRef}
            className={cn("min-w-0 flex-1 text-sm", live ? "hidden" : missing && "text-muted-foreground line-through")}
          />

          {!missing && (
            <button
              type="button"
              contentEditable={false}
              onClick={open}
              aria-label="Open linked page"
              className="shrink-0 text-muted-foreground opacity-0 group-hover:opacity-100"
            >
              <ArrowUpRight className="h-3.5 w-3.5" />
            </button>
          )}
        </div>
      );
    },
  },
);
