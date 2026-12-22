"use client";

// The pieces every topbar object switcher shares: the crumb button look, the
// "/" separator, and a searchable, grouped menu body (input on top, Enter picks
// the first match). Used by DataCrumb (connection / table) and ApiCrumb
// (collection / request).

import { useMemo, useState, type ReactNode } from "react";
import { Search } from "lucide-react";
import { cn } from "@/lib/utils";

export const crumbButton =
  "flex h-8 min-w-0 max-w-[45vw] items-center gap-1.5 rounded-md px-2 text-sm font-medium text-foreground outline-none transition-colors hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring data-[popup-open]:bg-accent sm:max-w-80 lg:max-w-[28rem]";

export function CrumbSep({ className }: { className?: string }) {
  return (
    <span aria-hidden className={cn("select-none text-muted-foreground/50", className)}>
      /
    </span>
  );
}

/** A searchable menu body: input on top, grouped rows below, an optional footer. */
export function SearchMenu<T extends { key: string; label: string; group: string | null }>({
  items,
  placeholder,
  isLoading,
  empty,
  render,
  onPick,
  footer,
}: {
  items: T[];
  placeholder: string;
  isLoading?: boolean;
  empty: string;
  render: (item: T) => ReactNode;
  onPick: (item: T) => void;
  footer?: ReactNode;
}) {
  const [q, setQ] = useState("");
  const needle = q.trim().toLowerCase();
  const groups = useMemo(() => {
    const m = new Map<string, T[]>();
    for (const it of items) {
      if (needle && !`${it.group ?? ""} ${it.label}`.toLowerCase().includes(needle)) continue;
      m.set(it.group ?? "", [...(m.get(it.group ?? "") ?? []), it]);
    }
    return [...m.entries()];
  }, [items, needle]);
  const first = groups[0]?.[1][0];

  return (
    <div className="flex flex-col">
      <div className="relative border-b border-border p-1">
        <Search aria-hidden className="pointer-events-none absolute top-1/2 left-3 size-3.5 -translate-y-1/2 text-muted-foreground" />
        <input
          autoFocus
          value={q}
          onChange={(e) => setQ(e.target.value)}
          onKeyDown={(e) => {
            // Enter picks the first match — type "ord", press Enter
            if (e.key === "Enter" && first) onPick(first);
          }}
          placeholder={placeholder}
          className="h-8 w-full rounded-md bg-transparent pr-2 pl-8 text-sm outline-none placeholder:text-muted-foreground"
        />
      </div>
      <div className="max-h-[min(24rem,60vh)] overflow-y-auto p-1">
        {isLoading && <p className="px-2 py-1.5 text-xs text-muted-foreground">Loading…</p>}
        {!isLoading && groups.length === 0 && <p className="px-2 py-1.5 text-xs text-muted-foreground">{empty}</p>}
        {groups.map(([group, rows]) => (
          <div key={group || "_"} className="py-0.5">
            {group && <div className="px-2 pt-1.5 pb-1 text-xs font-medium text-muted-foreground">{group}</div>}
            {rows.map((it) => (
              <button
                key={it.key}
                type="button"
                onClick={() => onPick(it)}
                className="flex h-8 w-full min-w-0 items-center gap-2 rounded-md px-2 text-left text-sm outline-none hover:bg-accent focus-visible:bg-accent"
              >
                {render(it)}
              </button>
            ))}
          </div>
        ))}
      </div>
      {footer && <div className="border-t border-border p-1">{footer}</div>}
    </div>
  );
}
