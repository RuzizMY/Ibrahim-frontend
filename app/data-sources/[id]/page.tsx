"use client";

// A connection's home: what is inside it — indices, tables or collections — as
// one searchable list. Opening a connection from the sidebar lands here until
// something has been opened on it; after that it lands on the last thing
// opened (lib/data-objects.ts). Switching connection is the topbar's job.

import { use, useMemo, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ChevronRight, Database, Search, Table2, Terminal } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { QueryState } from "@/components/api/QueryState";
import { EmptyState, Frame, PageHeader, StatusPill, statusTone } from "@/components/ops";
import { useDataSource } from "@/hooks/api/useDataSources";
import { SURFACE_LABEL, openDataObject, surfaceOf, useSourceObjects, type DataObject } from "@/lib/data-objects";
import { useLayoutStore } from "@/lib/store";

export default function ConnectionHomePage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  const router = useRouter();
  const sourceQ = useDataSource(id);
  const source = sourceQ.data ?? null;
  const surface = surfaceOf(source?.type);
  const objects = useSourceObjects(source?.id, source?.type, !!source);
  const [q, setQ] = useState("");
  const setSelection = useLayoutStore((s) => s.setSelection);

  const needle = q.trim().toLowerCase();
  const groups = useMemo(() => {
    const shown = objects.items.filter(
      (o) => !needle || o.id.toLowerCase().includes(needle),
    );
    const m = new Map<string, DataObject[]>();
    for (const o of shown) m.set(o.group ?? "", [...(m.get(o.group ?? "") ?? []), o]);
    return [...m.entries()];
  }, [objects.items, needle]);
  const shownCount = groups.reduce((n, [, items]) => n + items.length, 0);

  const words = surface ? SURFACE_LABEL[surface] : null;

  return (
    <div className="@container w-full space-y-5 p-3 sm:p-4">
      <QueryState isLoading={sourceQ.isLoading} isError={sourceQ.isError} error={sourceQ.error} onRetry={() => sourceQ.refetch()}>
        {source && (
          <>
            <PageHeader
              title={source.name}
              description={
                words
                  ? `Pick ${words.one === "index" ? "an" : "a"} ${words.one} to open it in Discover.`
                  : "This connection is not browsable here."
              }
              actions={
                <>
                  <StatusPill status={statusTone(source.status)}>{source.status}</StatusPill>
                  {surface === "sql" && (
                    <Button
                      variant="outline"
                      size="sm"
                      onClick={() => {
                        setSelection(source.id, source.type);
                        router.push("/sql/console");
                      }}
                    >
                      <Terminal className="size-3.5" />
                      Open console
                    </Button>
                  )}
                  {surface === "es" && (
                    <Button variant="outline" size="sm" render={<Link href={`/elasticsearch/connections/${source.id}`} />}>
                      Cluster overview
                    </Button>
                  )}
                </>
              }
            />

            {!surface ? (
              <EmptyState
                icon={<Database />}
                title="Nothing to browse"
                description="Only Elasticsearch, SQL and MongoDB connections have indices, tables or collections to open."
              />
            ) : (
              <Frame
                crumbs={[source.name, `${words!.many[0]!.toUpperCase()}${words!.many.slice(1)} in this connection`]}
                description={`Every ${words!.one} the connection reports. Opening one remembers it, so the sidebar returns you there next time.`}
                bodyClassName="p-0 space-y-0 sm:p-0"
                right={
                  <div className="relative">
                    <Search aria-hidden className="pointer-events-none absolute top-1/2 left-2 size-3.5 -translate-y-1/2 text-muted-foreground" />
                    <Input
                      autoFocus
                      value={q}
                      onChange={(e) => setQ(e.target.value)}
                      placeholder={`Find ${words!.one === "index" ? "an" : "a"} ${words!.one}`}
                      className="h-7 w-56 pl-7 text-sm"
                    />
                  </div>
                }
              >
                <QueryState
                  isLoading={objects.isLoading}
                  isError={objects.isError}
                  error={objects.error}
                  onRetry={objects.refetch}
                  isEmpty={shownCount === 0}
                  emptyIcon={Table2}
                  emptyTitle={objects.items.length === 0 ? `No ${words!.many}` : `No ${words!.one} matches`}
                  emptyText={
                    objects.items.length === 0
                      ? `The connection reported no ${words!.many}.`
                      : "Try another name."
                  }
                >
                  <div className="divide-y divide-border">
                    {groups.map(([group, items]) => (
                      <div key={group || "_"}>
                        {group && (
                          <div className="bg-muted/40 px-3 py-1.5 text-xs font-medium text-muted-foreground sm:px-4">
                            {group} <span className="tabular-nums">· {items.length}</span>
                          </div>
                        )}
                        <ul>
                          {items.map((o) => (
                            <li key={o.id} className="border-b border-border last:border-b-0">
                              <button
                                type="button"
                                onClick={() => openDataObject(router.push, source, o.id)}
                                className="group flex h-9 w-full items-center gap-2.5 px-3 text-left text-sm hover:bg-muted/40 sm:px-4"
                              >
                                <Table2 aria-hidden className="size-3.5 shrink-0 text-muted-foreground" />
                                <span className="truncate font-mono text-[13px]">{o.name}</span>
                                <ChevronRight aria-hidden className="ml-auto size-4 shrink-0 text-muted-foreground opacity-0 group-hover:opacity-100" />
                              </button>
                            </li>
                          ))}
                        </ul>
                      </div>
                    ))}
                  </div>
                </QueryState>
              </Frame>
            )}
          </>
        )}
      </QueryState>
    </div>
  );
}
