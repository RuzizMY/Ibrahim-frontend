"use client";

// The schema beside the SQL editor — tables grouped by schema, each opening to
// its columns. It is the tree that used to live in the global sidebar, moved to
// the one page that needs it while writing a query. Clicking a table or a column
// inserts its name at the cursor; nothing here runs a query.

import { useMemo, useState } from "react";
import { ChevronDown, ChevronRight, KeyRound, Link2, PanelRightClose, PanelRightOpen, Search, Table2 } from "lucide-react";
import { useSqlTable } from "@/hooks/api/useDataSources";
import { useSourceObjects, type DataObject } from "@/lib/data-objects";
import { parseSqlColumns } from "@/lib/sql-introspect";
import { cn } from "@/lib/utils";

function TableRow({
  sourceId,
  object,
  onInsert,
}: {
  sourceId: string;
  object: DataObject;
  onInsert: (text: string) => void;
}) {
  const [open, setOpen] = useState(false);
  const schema = object.group ?? "";
  const cols = useSqlTable(sourceId, schema, object.name, open && !!schema);
  const columns = cols.data ? parseSqlColumns(cols.data) : [];

  return (
    <li>
      <div className="group flex h-7 items-center gap-1 rounded-md pr-1 hover:bg-accent">
        <button
          type="button"
          aria-label={open ? `Hide columns of ${object.name}` : `Show columns of ${object.name}`}
          aria-expanded={open}
          onClick={() => setOpen((o) => !o)}
          className="flex size-6 shrink-0 items-center justify-center rounded text-muted-foreground hover:text-foreground"
        >
          {open ? <ChevronDown className="size-3.5" /> : <ChevronRight className="size-3.5" />}
        </button>
        <button
          type="button"
          title={`Insert ${object.id}`}
          onClick={() => onInsert(object.id)}
          className="flex min-w-0 flex-1 items-center gap-1.5 text-left"
        >
          <Table2 aria-hidden className="size-3.5 shrink-0 text-muted-foreground" />
          <span className="truncate font-mono text-xs text-foreground">{object.name}</span>
        </button>
      </div>
      {open && (
        <ul className="ml-3 rounded-md bg-muted/40 p-0.5">
          {cols.isLoading && <li className="px-2 py-1 text-xs text-muted-foreground">Loading columns…</li>}
          {cols.isError && <li className="px-2 py-1 text-xs text-error">Could not read the columns.</li>}
          {!cols.isLoading && !cols.isError && columns.length === 0 && (
            <li className="px-2 py-1 text-xs text-muted-foreground">No columns reported.</li>
          )}
          {columns.map((c) => (
            <li key={c.name}>
              <button
                type="button"
                title={`Insert ${c.name}`}
                onClick={() => onInsert(c.name)}
                className="flex h-6 w-full min-w-0 items-center gap-1.5 rounded px-2 text-left hover:bg-accent"
              >
                <span className="min-w-0 flex-1 truncate font-mono text-xs text-muted-foreground">{c.name}</span>
                {c.isPrimaryKey && <KeyRound aria-label="primary key" className="size-3 shrink-0 text-muted-foreground" />}
                {c.isForeignKey && <Link2 aria-label="foreign key" className="size-3 shrink-0 text-muted-foreground" />}
              </button>
            </li>
          ))}
        </ul>
      )}
    </li>
  );
}

export function SchemaPane({
  sourceId,
  sourceType,
  open,
  onOpenChange,
  onInsert,
}: {
  sourceId: string;
  sourceType: string | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onInsert: (text: string) => void;
}) {
  const objects = useSourceObjects(sourceId, sourceType, open);
  const [q, setQ] = useState("");
  const needle = q.trim().toLowerCase();
  const groups = useMemo(() => {
    const m = new Map<string, DataObject[]>();
    for (const o of objects.items) {
      if (needle && !o.id.toLowerCase().includes(needle)) continue;
      m.set(o.group ?? "", [...(m.get(o.group ?? "") ?? []), o]);
    }
    return [...m.entries()];
  }, [objects.items, needle]);

  if (!open) {
    return (
      <div className="hidden shrink-0 border-l border-border md:flex md:w-9 md:flex-col md:items-center md:pt-2">
        <button
          type="button"
          title="Show schema"
          aria-label="Show schema"
          onClick={() => onOpenChange(true)}
          className="flex size-7 items-center justify-center rounded-md text-muted-foreground hover:bg-accent hover:text-foreground"
        >
          <PanelRightOpen className="size-4" />
        </button>
      </div>
    );
  }

  return (
    <div className="hidden min-h-0 w-60 shrink-0 flex-col border-l border-border md:flex">
      <div className="flex h-11 shrink-0 items-center justify-between gap-2 border-b border-border px-3">
        <span className="flex items-center gap-2 text-xs font-medium text-foreground">
          Schema
          {!objects.isLoading && (
            <span className="tabular-nums text-[11px] font-normal text-muted-foreground">{objects.items.length} tables</span>
          )}
        </span>
        <button
          type="button"
          title="Hide schema"
          aria-label="Hide schema"
          onClick={() => onOpenChange(false)}
          className="flex size-7 items-center justify-center rounded-md text-muted-foreground hover:bg-accent hover:text-foreground"
        >
          <PanelRightClose className="size-4" />
        </button>
      </div>
      <div className="relative shrink-0 border-b border-border p-2">
        <Search aria-hidden className="pointer-events-none absolute top-1/2 left-4 size-3.5 -translate-y-1/2 text-muted-foreground" />
        <input
          value={q}
          onChange={(e) => setQ(e.target.value)}
          placeholder="Find a table"
          className="h-7 w-full rounded-md border border-input bg-transparent pr-2 pl-7 text-xs outline-none placeholder:text-muted-foreground focus-visible:border-ring"
        />
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto p-1.5 [scrollbar-width:thin]">
        {objects.isLoading && <p className="px-2 py-1.5 text-xs text-muted-foreground">Loading tables…</p>}
        {objects.isError && <p className="px-2 py-1.5 text-xs text-error">Could not list the tables.</p>}
        {!objects.isLoading && !objects.isError && groups.length === 0 && (
          <p className="px-2 py-1.5 text-xs text-muted-foreground">{needle ? "No table matches." : "No tables."}</p>
        )}
        {groups.map(([group, items]) => (
          <div key={group || "_"} className={cn("pb-1", group && "pt-1")}>
            {group && <div className="px-2 pb-1 text-xs font-medium text-muted-foreground">{group}</div>}
            <ul className="flex flex-col gap-px">
              {items.map((o) => (
                <TableRow key={o.id} sourceId={sourceId} object={o} onInsert={onInsert} />
              ))}
            </ul>
          </div>
        ))}
      </div>
    </div>
  );
}
