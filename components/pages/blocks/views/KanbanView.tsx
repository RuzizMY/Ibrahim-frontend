"use client";

import { useEffect, useRef, useState } from "react";
import { Plus } from "lucide-react";
import { cn } from "@/lib/utils";
import { formatValue, humanize, isEmptyValue, laneOf, laneValues, type ViewRow } from "@/lib/blocknote/viewModel";
import { EmptyRows, RowIcon, type ViewBodyProps } from "./shared";

const ROW_MIME = "application/x-ibrahim-page-row";
/** Cards show at most this many properties besides the lane itself. */
const CARD_PROPS = 3;

/**
 * Lanes by `groupBy`; drag a card to another lane to rewrite that property.
 *
 * Drop is wired with a NATIVE listener, not React's onDrop: ProseMirror listens
 * on the editor root, which sits below React's root listener, so by the time a
 * React handler ran, ProseMirror would already have treated the drop as content
 * pasted into the document. preventDefault() here makes ProseMirror ignore it.
 */
export function KanbanView({ config, rows, schema, editable, onOpen, onCreate, onUpdateProperties }: ViewBodyProps) {
  const groupBy = config.groupBy ?? "status";
  const boardRef = useRef<HTMLDivElement>(null);
  const [overLane, setOverLane] = useState<string | null>(null);
  // optimistic lane per row while its PATCH is in flight
  const [moved, setMoved] = useState<Record<string, string>>({});

  const laneFor = (r: ViewRow) => moved[r.id] ?? laneOf(r, groupBy);
  const lanes = laneValues(rows, groupBy, schema);

  // the native listeners below are bound once; they read the latest props from here
  const latest = useRef({ rows, groupBy, onUpdateProperties });
  useEffect(() => {
    latest.current = { rows, groupBy, onUpdateProperties };
  });

  useEffect(() => {
    const el = boardRef.current;
    if (!el || !editable) return;
    const laneAt = (e: DragEvent) => (e.target as HTMLElement | null)?.closest<HTMLElement>("[data-lane]");
    const onOver = (e: DragEvent) => {
      if (!e.dataTransfer?.types.includes(ROW_MIME)) return;
      e.preventDefault();
      e.dataTransfer.dropEffect = "move";
      setOverLane(laneAt(e)?.dataset.lane ?? null);
    };
    const onDrop = (e: DragEvent) => {
      const id = e.dataTransfer?.getData(ROW_MIME);
      if (!id) return;
      e.preventDefault();
      setOverLane(null);
      const lane = laneAt(e)?.dataset.lane;
      const { rows: current, groupBy: key, onUpdateProperties: update } = latest.current;
      const row = current.find((r) => r.id === id);
      if (lane === undefined || !row || laneOf(row, key) === lane) return;
      setMoved((m) => ({ ...m, [id]: lane }));
      // the update resolves after the list refetch, so dropping the override
      // then never flashes the card back; on failure it snaps back
      void update(row, { ...row.properties, [key]: lane === "" ? null : lane })
        .catch(() => {})
        .finally(() =>
          setMoved((m) => {
            const { [id]: _drop, ...rest } = m;
            return rest;
          }),
        );
    };
    const onLeave = (e: DragEvent) => {
      if (!el.contains(e.relatedTarget as Node | null)) setOverLane(null);
    };
    el.addEventListener("dragover", onOver);
    el.addEventListener("drop", onDrop);
    el.addEventListener("dragleave", onLeave);
    return () => {
      el.removeEventListener("dragover", onOver);
      el.removeEventListener("drop", onDrop);
      el.removeEventListener("dragleave", onLeave);
    };
  }, [editable]);

  if (rows.length === 0 && lanes.length === 0) return <EmptyRows editable={editable} />;

  const cardProps = (config.properties ?? []).filter((p) => p !== groupBy).slice(0, CARD_PROPS);

  return (
    <div ref={boardRef} className="flex gap-3 overflow-x-auto pb-1">
      {lanes.map((lane) => {
        const cards = rows.filter((r) => laneFor(r) === lane);
        return (
          <div
            key={lane || "∅"}
            data-lane={lane}
            className={cn(
              "flex w-64 shrink-0 flex-col gap-2 rounded-lg bg-muted/30 p-2 transition-colors",
              overLane === lane && "bg-primary/10 ring-1 ring-primary/40",
            )}
          >
            <div className="flex items-center justify-between px-1">
              <span className="truncate text-xs font-medium text-muted-foreground">
                {lane || `No ${humanize(groupBy).toLowerCase()}`}
                <span className="ml-2 text-muted-foreground/60">{cards.length}</span>
              </span>
              {editable && (
                <button
                  type="button"
                  aria-label={`New page in ${lane || "no value"}`}
                  onClick={() => onCreate(lane ? { [groupBy]: lane } : undefined)}
                  className="rounded p-0.5 text-muted-foreground hover:bg-accent hover:text-foreground"
                >
                  <Plus className="h-3.5 w-3.5" />
                </button>
              )}
            </div>

            {cards.map((row) => (
              <div
                key={row.id}
                draggable={editable}
                onDragStart={(e) => {
                  e.dataTransfer.setData(ROW_MIME, row.id);
                  e.dataTransfer.effectAllowed = "move";
                }}
                onDragEnd={() => setOverLane(null)}
                onClick={() => onOpen(row.id)}
                className="cursor-pointer space-y-1.5 rounded-md border border-border/60 bg-card px-2.5 py-2 shadow-sm hover:border-border"
              >
                <div className="flex items-center gap-1.5">
                  <RowIcon icon={row.icon} />
                  <span className="truncate text-sm font-medium text-foreground">{row.title || "Untitled"}</span>
                </div>
                {cardProps.some((p) => !isEmptyValue(row.properties[p])) && (
                  <div className="flex flex-wrap gap-1">
                    {cardProps
                      .filter((p) => !isEmptyValue(row.properties[p]))
                      .map((p) => (
                        <span
                          key={p}
                          title={humanize(p)}
                          className="max-w-full truncate rounded border border-border/60 px-1.5 py-0.5 text-[11px] text-muted-foreground"
                        >
                          {formatValue(row.properties[p])}
                        </span>
                      ))}
                  </div>
                )}
              </div>
            ))}
          </div>
        );
      })}
    </div>
  );
}
