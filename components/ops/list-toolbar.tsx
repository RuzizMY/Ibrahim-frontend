"use client";

// The ONE toolbar a list page filters with (CLAUDE.md → "List toolbars"):
//
//   [All 12] [Healthy 9] [Failing 3]          [🔍 Search apps…] [Team ▾] [Env ▾] [✕ Clear]
//
// status as chips with counts on the left — visible, one click — then search,
// the other facets as selects, and Clear only while something is narrowed.
// Every control is 32px tall so the row lines up. It sits in `LedgerCard`'s
// `toolbar` slot, which draws the strip around it.

import type { ReactNode } from "react";
import { Search, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { cn } from "@/lib/utils";
import { FilterChips } from "./filter-chips";

export function ListToolbar<T extends string>({
  status,
  children,
  onClear,
  narrowed,
  className,
}: {
  /** the status chips; leave out for a list with no state to filter by */
  status?: {
    options: { value: T; label: ReactNode; count?: number }[];
    value: T;
    onChange: (v: T) => void;
  };
  /** `ListSearch`, then `ListSelect`s / `TeamFilter` */
  children?: ReactNode;
  /** resets every filter; the Clear button shows only while `narrowed` */
  onClear?: () => void;
  narrowed?: boolean;
  className?: string;
}) {
  const right = (
    <>
      {children}
      {onClear && narrowed && (
        <Button variant="ghost" size="sm" className="h-8 text-muted-foreground" onClick={onClear}>
          <X className="size-3.5" />
          Clear
        </Button>
      )}
    </>
  );
  if (!status) return <div className={cn("flex w-full flex-wrap items-center justify-end gap-2", className)}>{right}</div>;
  return (
    <FilterChips<T>
      size="md"
      options={status.options}
      value={status.value}
      onChange={status.onChange}
      right={right}
      className={cn("w-full border-b-0 p-0 sm:px-0", className)}
    />
  );
}

/** The search box of a list toolbar: icon, "Search {things}…", ✕ once there is text. */
export function ListSearch({
  value,
  onChange,
  placeholder = "Search…",
  className,
}: {
  value: string;
  onChange: (v: string) => void;
  placeholder?: string;
  className?: string;
}) {
  return (
    <label
      className={cn(
        "flex h-8 w-full min-w-0 items-center gap-2 rounded-md border border-input px-2.5 text-sm text-muted-foreground sm:w-60 dark:bg-input/30",
        className,
      )}
    >
      <Search className="size-3.5 shrink-0" aria-hidden />
      <input
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder={placeholder}
        aria-label={placeholder.replace(/…$/, "")}
        className="h-full w-full min-w-0 bg-transparent text-foreground outline-none placeholder:text-muted-foreground"
      />
      {value && (
        <button
          type="button"
          aria-label="Clear search"
          onClick={() => onChange("")}
          className="text-muted-foreground transition-colors hover:text-foreground"
        >
          <X className="size-3.5" />
        </button>
      )}
    </label>
  );
}

/** A facet of a list toolbar: "All {things}" plus one item per option, 32px tall. */
export function ListSelect<T extends string>({
  value,
  onChange,
  options,
  allLabel,
  label,
  className,
}: {
  /** "all" = not narrowed */
  value: T | "all";
  onChange: (v: T | "all") => void;
  options: { value: T; label: string; count?: number }[];
  /** the label of the unnarrowed choice, e.g. "All environments" */
  allLabel: string;
  /** what the control filters, for assistive tech */
  label: string;
  className?: string;
}) {
  const items = [{ value: "all", label: allLabel }, ...options.map((o) => ({ value: o.value as string, label: o.label }))];
  return (
    <Select<string> value={value as string} items={items} onValueChange={(v) => onChange((v ?? "all") as T | "all")}>
      <SelectTrigger className={cn("h-8 w-40 text-sm", className)} aria-label={label}>
        <SelectValue />
      </SelectTrigger>
      <SelectContent>
        <SelectItem value="all">{allLabel}</SelectItem>
        {options.map((o) => (
          <SelectItem key={o.value} value={o.value}>
            {o.label}
            {o.count != null && <span className="ml-auto pl-3 text-xs tabular-nums text-muted-foreground">{o.count}</span>}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}
