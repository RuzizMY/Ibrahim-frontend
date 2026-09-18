"use client";

import { useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { Database as DatabaseIcon } from "lucide-react";
import { api } from "@/lib/api";
import { queryKeys, useDatabase, usePageSearch } from "@/hooks/api";
import { RowIcon } from "../cells/chips";

/**
 * Choose the database a relation points at. There is no "list databases"
 * endpoint, so this searches pages and resolves the picked page through
 * /page-databases/lookup — only pages that host a database are accepted.
 */
export function RelationTargetPicker({
  value,
  currentDatabaseId,
  onChange,
}: {
  value: string | undefined;
  currentDatabaseId: string;
  onChange: (databaseId: string) => void;
}) {
  const qc = useQueryClient();
  const [q, setQ] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [resolving, setResolving] = useState<string | null>(null);
  const { data: target } = useDatabase(value);
  const { data: hits, isFetching } = usePageSearch(q, { limit: 8 });

  const pick = async (pageId: string) => {
    setError(null);
    setResolving(pageId);
    try {
      const res = await qc.fetchQuery({
        queryKey: queryKeys.pageDatabaseLookup(pageId),
        queryFn: () => api.pageDatabases.lookup(pageId),
      });
      if (res.database) {
        onChange(res.database.id);
        setQ("");
      } else setError("That page is not a database.");
    } catch {
      setError("Could not check that page.");
    } finally {
      setResolving(null);
    }
  };

  return (
    <div className="flex flex-col gap-1">
      <p className="px-1 text-xs font-medium text-muted-foreground">Related database</p>
      <div className="flex items-center gap-1.5 px-1 text-sm">
        <DatabaseIcon className="h-3.5 w-3.5 text-muted-foreground" />
        <span className="truncate">
          {value ? (value === currentDatabaseId ? "This database" : target?.title || "Untitled") : "None selected"}
        </span>
      </div>
      {value !== currentDatabaseId && (
        <button
          type="button"
          className="rounded-md px-2 py-1 text-left text-sm hover:bg-muted"
          onClick={() => onChange(currentDatabaseId)}
        >
          Relate to this database
        </button>
      )}
      <input
        value={q}
        onChange={(e) => setQ(e.target.value)}
        placeholder="Search for a database page…"
        aria-label="Search database pages"
        className="h-7 rounded-md border border-input bg-transparent px-1.5 text-sm outline-none focus-visible:border-ring dark:bg-input/30"
      />
      {q.trim() && (
        <ul className="max-h-40 overflow-y-auto">
          {(hits?.items ?? []).map((hit) => (
            <li key={hit.id}>
              <button
                type="button"
                disabled={resolving !== null}
                onClick={() => void pick(hit.id)}
                className="flex w-full items-center gap-1.5 rounded-md px-2 py-1 text-left text-sm hover:bg-muted disabled:opacity-60"
              >
                <RowIcon icon={hit.icon} />
                <span className="truncate">{hit.title || "Untitled"}</span>
                {resolving === hit.id && <span className="ml-auto text-xs text-muted-foreground">Checking…</span>}
              </button>
            </li>
          ))}
          {!isFetching && (hits?.items.length ?? 0) === 0 && (
            <li className="px-2 py-1 text-xs text-muted-foreground">No pages found</li>
          )}
        </ul>
      )}
      {error && <p className="px-1 text-xs text-destructive">{error}</p>}
    </div>
  );
}
