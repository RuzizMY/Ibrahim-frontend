"use client";

import { useEffect, useMemo, useState } from "react";
import type { DbRelatedPage } from "@/lib/api";
import { useDatabase, useDatabaseQuery } from "@/hooks/api";
import { RowIcon } from "./chips";
import { PickerList } from "./PickerList";

/**
 * Pick rows of the relation's target database. Searches server-side through
 * the target's query endpoint; titles of already-linked rows come from the
 * cell's relatedPages so they render before the search returns.
 */
export function RelationPicker({
  targetDatabaseId,
  value,
  multi,
  onChange,
  relatedPages,
}: {
  targetDatabaseId: string | undefined;
  value: string[];
  multi: boolean;
  onChange: (ids: string[]) => void;
  relatedPages?: Record<string, DbRelatedPage>;
}) {
  const [query, setQuery] = useState("");
  const [search, setSearch] = useState("");
  useEffect(() => {
    const t = setTimeout(() => setSearch(query.trim()), 200);
    return () => clearTimeout(t);
  }, [query]);

  const { data: target } = useDatabase(targetDatabaseId);
  const { data, isFetching } = useDatabaseQuery(targetDatabaseId, { search: search || undefined, limit: 50 });
  const selected = useMemo(() => new Set(value), [value]);

  if (!targetDatabaseId) {
    return <p className="px-2 py-1.5 text-xs text-muted-foreground">Choose a related database in the property settings first.</p>;
  }

  const rows = data?.items ?? [];
  const known = new Map<string, { title: string; icon: unknown }>();
  for (const id of value) if (relatedPages?.[id]) known.set(id, relatedPages[id]);
  for (const r of rows) known.set(r.id, r);

  // linked rows first so they are easy to unlink, then the search results
  const ids = [...value, ...rows.map((r) => r.id).filter((id) => !selected.has(id))];
  const items = ids.map((id) => {
    const row = known.get(id);
    return {
      id,
      label: row?.title || "Untitled",
      render: (
        <span className="flex min-w-0 items-center gap-1.5">
          <RowIcon icon={row?.icon} />
          <span className="truncate">{row?.title || "Untitled"}</span>
        </span>
      ),
    };
  });

  const toggle = (id: string) => {
    if (multi) onChange(selected.has(id) ? value.filter((v) => v !== id) : [...value, id]);
    else onChange(selected.has(id) ? [] : [id]);
  };

  return (
    <PickerList
      multi={multi}
      items={items}
      selected={selected}
      onToggle={toggle}
      query={query}
      onQueryChange={setQuery}
      filterLocally={false}
      loading={isFetching}
      placeholder={target ? `Search ${target.title || "Untitled"}…` : "Search rows…"}
      emptyText="No rows found"
    />
  );
}
