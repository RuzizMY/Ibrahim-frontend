"use client";

// The ledger table: a list page's records as rows in a tray — title + action in
// the tray, a filter toolbar (`ListToolbar`, list-toolbar.tsx) and a sortable table
// on the card inside it. The columns are the page's, the chrome is this file's.

import { useMemo, useState, type ReactNode } from "react";
import { ArrowDown, ArrowUp, ChevronsUpDown } from "lucide-react";

import { cn } from "@/lib/utils";
import { InfoTip } from "./notice";
import { StatusPill, type Status } from "./status";

// ─── Sorting ─────────────────────────────────────────────────────────────────

export type SortDir = "asc" | "desc";
export interface SortState<K extends string> {
  key: K;
  dir: SortDir;
}

type SortValue = string | number | null | undefined;

/** Client-side sort over a column → value map. Nulls always sink, whichever way. */
export function useSort<T, K extends string>(
  rows: T[],
  accessors: Record<K, (row: T) => SortValue>,
  initial: SortState<NoInfer<K>>,
) {
  const [sort, setSort] = useState<SortState<K>>(initial);
  const sorted = useMemo(() => {
    const get = accessors[sort.key];
    const mul = sort.dir === "asc" ? 1 : -1;
    return [...rows].sort((a, b) => {
      const va = get(a);
      const vb = get(b);
      if (va == null && vb == null) return 0;
      if (va == null) return 1;
      if (vb == null) return -1;
      if (typeof va === "number" && typeof vb === "number") return (va - vb) * mul;
      return String(va).localeCompare(String(vb), undefined, { numeric: true }) * mul;
    });
    // accessors is a module-level constant at every call site
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [rows, sort]);
  const toggle = (key: K) =>
    setSort((s) => (s.key === key ? { key, dir: s.dir === "asc" ? "desc" : "asc" } : { key, dir: "asc" }));
  return { sorted, sort, toggle };
}

export function SortHead<K extends string>({
  label,
  sortKey,
  sort,
  onSort,
  className,
}: {
  label: ReactNode;
  sortKey?: K;
  sort?: SortState<K>;
  onSort?: (key: K) => void;
  className?: string;
}) {
  const active = sortKey != null && sort?.key === sortKey;
  const Icon = !active ? ChevronsUpDown : sort.dir === "asc" ? ArrowUp : ArrowDown;
  return (
    <th
      scope="col"
      aria-sort={active ? (sort.dir === "asc" ? "ascending" : "descending") : undefined}
      className={cn(
        "h-10 border-b border-border px-4 text-left align-middle text-[13px] font-normal whitespace-nowrap text-muted-foreground",
        "[&:not(:first-child)]:border-l",
        className,
      )}
    >
      {sortKey && onSort ? (
        <button
          type="button"
          onClick={() => onSort(sortKey)}
          className={cn(
            "-mx-1 inline-flex items-center gap-1.5 rounded px-1 py-0.5 transition-colors hover:text-foreground",
            active && "text-foreground",
          )}
        >
          {label}
          <Icon className={cn("size-3.5", !active && "opacity-60")} />
        </button>
      ) : (
        label
      )}
    </th>
  );
}

// ─── Chrome ──────────────────────────────────────────────────────────────────

/**
 * Title + action in the tray, the table on the card inside it. `description`
 * is drawn under the title only when `empty`, otherwise it is an ⓘ tooltip;
 * `detail` is data and always visible.
 */
export function LedgerCard({
  title,
  description,
  empty = false,
  detail,
  action,
  toolbar,
  footer,
  children,
  className,
}: {
  title: ReactNode;
  description?: ReactNode;
  /** True when the list has nothing yet: the description is drawn in full. */
  empty?: boolean;
  /** Data about the list, always visible under the title. */
  detail?: ReactNode;
  action?: ReactNode;
  toolbar?: ReactNode;
  /** a muted line under the panel, on the tray — counts, "measured over", freshness */
  footer?: ReactNode;
  children: ReactNode;
  className?: string;
}) {
  return (
    <div className={cn("rounded-xl border border-border bg-muted/50 p-1 dark:bg-background", className)}>
      <div className="flex flex-wrap items-center justify-between gap-3 px-3.5 pb-2 pt-2">
        <div className="min-w-0">
          <div className="flex items-center gap-1">
            <h2 className="text-sm font-semibold text-foreground">{title}</h2>
            {description != null && !empty && (
              <InfoTip label="About this list" className="size-4">
                {description}
              </InfoTip>
            )}
          </div>
          {description != null && empty && <p className="text-xs text-muted-foreground">{description}</p>}
          {detail != null && <p className="text-xs text-muted-foreground">{detail}</p>}
        </div>
        {action}
      </div>
      <div className="surface-highlight overflow-hidden rounded-lg border border-border bg-card shadow-xs">
        {toolbar && <div className="flex flex-wrap items-center gap-2 border-b border-border p-3">{toolbar}</div>}
        {children}
      </div>
      {footer && (
        <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 px-3.5 pb-1.5 pt-2 text-xs tabular-nums text-muted-foreground">
          {footer}
        </div>
      )}
    </div>
  );
}

// ─── Cells ───────────────────────────────────────────────────────────────────

export const ledgerRow =
  "border-b border-border transition-colors last:border-0 hover:bg-muted/40 [&>td]:px-4 [&>td]:py-3 [&>td]:align-middle";

/** The rounded icon box beside a row's primary name. */
export function IconTile({ children, status }: { children: ReactNode; status?: Status }) {
  return (
    <span
      className={cn(
        "flex size-9 shrink-0 items-center justify-center rounded-lg border border-border bg-elev-2 text-foreground [&_svg]:size-4",
        status === "error" && "text-error",
        status === "warn" && "text-warn",
      )}
    >
      {children}
    </span>
  );
}

/** A primary line and a muted secondary line, both truncating. */
export function TwoLine({ primary, secondary, className }: { primary: ReactNode; secondary?: ReactNode; className?: string }) {
  return (
    <div className={cn("min-w-0", className)}>
      <div className="truncate text-[13px] font-medium text-foreground">{primary}</div>
      {secondary != null && <div className="truncate text-xs text-muted-foreground">{secondary}</div>}
    </div>
  );
}

/** `a • b` with a dot that never strands at a line end. */
export function DotJoin({ parts }: { parts: Array<ReactNode | null | undefined | false> }) {
  const kept = parts.filter(Boolean);
  return (
    <>
      {kept.map((p, i) => (
        <span key={i}>
          {i > 0 && <span className="mx-1.5 text-fg-subtle">•</span>}
          {p}
        </span>
      ))}
    </>
  );
}

const ENV_TONE: Record<string, Status> = {
  production: "error",
  prod: "error",
  staging: "info",
  canary: "warn",
  preview: "neutral",
  dev: "neutral",
  development: "neutral",
};

/** Environment as a chip: production reads hot, staging cool, everything else plain. */
export function EnvChip({ env }: { env: string | null | undefined }) {
  if (!env) return <span className="text-xs text-fg-subtle">—</span>;
  return (
    <StatusPill status={ENV_TONE[env.toLowerCase()] ?? "neutral"} className="capitalize">
      {env}
    </StatusPill>
  );
}
