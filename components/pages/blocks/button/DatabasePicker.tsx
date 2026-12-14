"use client";

import { useState } from "react";
import { ArrowLeft, Database as DatabaseIcon, FileText, Search } from "lucide-react";
import type { BlockRow } from "@/lib/api";
import { useDatabase, useDatabaseLookup } from "@/hooks/api/usePageDatabases";
import { usePageBlocks, usePageSearch } from "@/hooks/api/usePages";
import { cn } from "@/lib/utils";
import { Skeleton } from "@/components/ops";

/** `database` blocks among a page's rows — inline databases embedded in it. */
export function inlineDatabaseIds(rows: Array<Pick<BlockRow, "type" | "props">>): string[] {
  return rows
    .filter((r) => r.type === "database" && typeof r.props?.databaseId === "string" && r.props.databaseId)
    .map((r) => r.props.databaseId as string);
}

/**
 * Choose the database a button acts on: databases embedded in the current page
 * first, then any page found by search — resolved as a database host via the
 * lookup endpoint, or, failing that, by the inline database blocks it contains.
 */
export function DatabasePicker({
  value,
  onChange,
  onThisPage,
}: {
  value: string;
  onChange: (databaseId: string) => void;
  /** inline databases in the editor's current document */
  onThisPage: string[];
}) {
  const [term, setTerm] = useState("");
  const [pageId, setPageId] = useState<string | null>(null);
  const search = usePageSearch(term, { limit: 8 });

  if (pageId) {
    return <PageDatabases pageId={pageId} value={value} onChange={onChange} onBack={() => setPageId(null)} />;
  }

  return (
    <div className="space-y-2">
      {onThisPage.length > 0 && (
        <div className="space-y-0.5">
          <p className="px-1 text-[11px] font-medium text-muted-foreground">On this page</p>
          {onThisPage.map((id) => (
            <DatabaseOption key={id} id={id} selected={id === value} onPick={() => onChange(id)} />
          ))}
        </div>
      )}
      <div className="relative">
        <Search className="pointer-events-none absolute left-2 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" />
        <input
          value={term}
          onChange={(e) => setTerm(e.target.value)}
          placeholder="Find a page with a database…"
          aria-label="Search pages"
          className="h-7 w-full rounded-md border border-input bg-transparent pl-7 pr-2 text-xs outline-none focus-visible:border-ring dark:bg-input/30"
        />
      </div>
      {term.trim() && (
        <div className="max-h-40 space-y-0.5 overflow-y-auto">
          {(search.data?.items ?? []).map((hit) => (
            <button
              key={hit.id}
              type="button"
              onClick={() => setPageId(hit.id)}
              className="flex w-full items-center gap-2 rounded-md px-2 py-1 text-left text-xs hover:bg-elev-3"
            >
              {hit.icon?.kind === "emoji" ? (
                <span className="shrink-0">{hit.icon.value}</span>
              ) : (
                <FileText className="h-3.5 w-3.5 shrink-0 text-muted-foreground" />
              )}
              <span className="truncate">{hit.title || "Untitled"}</span>
            </button>
          ))}
          {search.data && search.data.items.length === 0 && (
            <p className="px-2 py-1 text-xs text-muted-foreground">No pages match.</p>
          )}
        </div>
      )}
    </div>
  );
}

function PageDatabases({
  pageId,
  value,
  onChange,
  onBack,
}: {
  pageId: string;
  value: string;
  onChange: (id: string) => void;
  onBack: () => void;
}) {
  const lookup = useDatabaseLookup(pageId);
  const blocks = usePageBlocks(pageId);
  const hosted = lookup.data?.database?.id;
  const ids = [...new Set([...(hosted ? [hosted] : []), ...inlineDatabaseIds(blocks.data?.items ?? [])])];
  const loading = lookup.isLoading || blocks.isLoading;

  return (
    <div className="space-y-1">
      <button
        type="button"
        onClick={onBack}
        className="flex items-center gap-1 px-1 text-[11px] text-muted-foreground hover:text-foreground"
      >
        <ArrowLeft className="h-3 w-3" />
        Back to search
      </button>
      {loading && <Skeleton className="h-8" />}
      {!loading && ids.length === 0 && (
        <p className="px-1 py-2 text-xs text-muted-foreground">That page is not a database and embeds none.</p>
      )}
      {ids.map((id) => (
        <DatabaseOption key={id} id={id} selected={id === value} onPick={() => onChange(id)} />
      ))}
    </div>
  );
}

function DatabaseOption({ id, selected, onPick }: { id: string; selected: boolean; onPick: () => void }) {
  const { data, isError } = useDatabase(id);
  return (
    <button
      type="button"
      onClick={onPick}
      disabled={isError}
      className={cn(
        "flex w-full items-center gap-2 rounded-md px-2 py-1 text-left text-xs disabled:opacity-50",
        selected ? "bg-elev-3 text-foreground" : "hover:bg-elev-3",
      )}
    >
      <DatabaseIcon className="h-3.5 w-3.5 shrink-0" />
      <span className="truncate">{isError ? "Unavailable database" : (data?.title || (data ? "Untitled database" : "Loading…"))}</span>
    </button>
  );
}
