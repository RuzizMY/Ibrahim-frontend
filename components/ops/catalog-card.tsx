"use client";

// The catalog card: one thing you can pick out of many — a marketplace app, a
// stack, a template, a starter. Every such grid uses this, so they read alike:
//
//   [icon]  Title                     [chip]
//           subtitle
//   Description, held to two lines so a row of cards lines up.
//   meta · meta
//   ─────────────────────────────────────────
//   Docs  Website                    [Action]
//
// Secondary links sit left of the footer, the one action right. The action is
// a neutral <Button> — a grid of cards is never a grid of CTAs.

import type { ComponentProps, KeyboardEvent, ReactNode } from "react";
import { ChevronRight } from "lucide-react";

import { cn } from "@/lib/utils";
import { buttonVariants } from "@/components/ui/button";

export function CatalogCard({
  icon,
  title,
  subtitle,
  chip,
  description,
  clamp = 2,
  meta,
  links,
  action,
  onPick,
  children,
  className,
}: {
  /** An icon element; drawn in a neutral tile. */
  icon?: ReactNode;
  title: ReactNode;
  /** One muted line under the title: a category, a source, a use case. */
  subtitle?: ReactNode;
  /** State on the right of the head, usually a `StatusPill`. */
  chip?: ReactNode;
  description?: ReactNode;
  /** Lines the description is held to (and reserved), so cards share a height. 0 = as long as it is. */
  clamp?: 0 | 2 | 3;
  /** Small facts under the description: counts, a version, what it needs. */
  meta?: ReactNode;
  /** Footer left: secondary links (`CatalogLink`) or a disclosure. */
  links?: ReactNode;
  /** Footer right: the one action. */
  action?: ReactNode;
  /** Makes the whole card the action. Such a card takes no `links` / `action`. */
  onPick?: () => void;
  /** Anything else between the meta and the footer (an expanded preview). */
  children?: ReactNode;
  className?: string;
}) {
  const pick = onPick
    ? {
        role: "button" as const,
        tabIndex: 0,
        onClick: onPick,
        onKeyDown: (e: KeyboardEvent<HTMLDivElement>) => {
          if (e.target !== e.currentTarget) return;
          if (e.key === "Enter" || e.key === " ") {
            e.preventDefault();
            onPick();
          }
        },
      }
    : {};
  const footer = !onPick && (links != null || action != null);

  return (
    <div
      {...pick}
      className={cn(
        "group/catalog surface-highlight flex h-full min-w-0 flex-col rounded-xl border border-border bg-card text-left transition-colors duration-200 hover:border-border-strong",
        onPick && "cursor-pointer outline-none hover:bg-muted/40 focus-visible:ring-2 focus-visible:ring-ring",
        className,
      )}
    >
      <div className="flex flex-1 flex-col gap-3 p-4">
        <div className="flex items-start justify-between gap-3">
          <div className="flex min-w-0 items-center gap-3">
            {icon != null && (
              <span className="flex size-10 shrink-0 items-center justify-center rounded-lg border border-border bg-elev-2 text-muted-foreground transition-colors duration-200 group-hover/catalog:text-foreground [&_svg]:size-[18px]">
                {icon}
              </span>
            )}
            <div className="min-w-0">
              <p className="truncate text-sm font-semibold text-foreground">{title}</p>
              {subtitle != null && <p className="truncate text-xs text-muted-foreground">{subtitle}</p>}
            </div>
          </div>
          {chip}
          {onPick && chip == null && (
            <ChevronRight className="mt-0.5 size-4 shrink-0 text-muted-foreground opacity-0 transition-opacity group-hover/catalog:opacity-100 group-focus-visible/catalog:opacity-100" />
          )}
        </div>

        {description != null && (
          <p
            className={cn(
              "text-[13px] leading-5 text-muted-foreground",
              clamp === 2 && "line-clamp-2 min-h-10",
              clamp === 3 && "line-clamp-3 min-h-[60px]",
            )}
          >
            {description}
          </p>
        )}

        {meta != null && (
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs tabular-nums text-muted-foreground [&_svg]:size-3.5">
            {meta}
          </div>
        )}

        {children}
      </div>

      {footer && (
        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border px-4 py-3">
          <div className="flex min-w-0 flex-wrap items-center gap-2">{links}</div>
          <div className="ml-auto flex flex-wrap items-center gap-2">{action}</div>
        </div>
      )}
    </div>
  );
}

/** The grid a set of catalog cards sits in: 1 → 2 → 3 columns, equal heights. */
export function CatalogGrid({ columns = 3, className, ...props }: ComponentProps<"div"> & { columns?: 2 | 3 }) {
  return (
    <div
      className={cn(
        "grid grid-cols-1 gap-3",
        columns === 3 ? "sm:grid-cols-2 xl:grid-cols-3" : "md:grid-cols-2",
        className,
      )}
      {...props}
    />
  );
}

/** A footer link that leaves the app — `Docs`, `Website` — as a small outline button. */
export function CatalogLink({ className, children, ...props }: ComponentProps<"a">) {
  return (
    <a
      target="_blank"
      rel="noreferrer"
      onClick={(e) => e.stopPropagation()}
      className={cn(buttonVariants({ variant: "outline", size: "sm" }), className)}
      {...props}
    >
      {children}
    </a>
  );
}

/**
 * One option of a pick-exactly-one set — "build from a repository / run an
 * image", a runtime, a target type. The catalog card's small sibling: same tile,
 * title and muted line, plus a selected state. Wrap a set in `ChoiceGrid`.
 * A disabled option stays visible and says why in `note`.
 */
export function ChoiceTile({
  icon,
  title,
  hint,
  note,
  selected,
  disabled,
  onSelect,
  className,
}: {
  icon?: ReactNode;
  title: ReactNode;
  hint?: ReactNode;
  /** A warn-toned line: why this one cannot be picked, or what picking it costs. */
  note?: ReactNode;
  selected?: boolean;
  disabled?: boolean;
  onSelect: () => void;
  className?: string;
}) {
  return (
    <button
      type="button"
      role="radio"
      aria-checked={!!selected}
      disabled={disabled}
      onClick={onSelect}
      className={cn(
        "group/choice flex min-w-0 items-start gap-3 rounded-lg border p-3 text-left outline-none transition-colors duration-200 focus-visible:ring-2 focus-visible:ring-ring",
        selected
          ? "border-foreground/40 bg-elev-3"
          : "border-border bg-card hover:border-border-strong hover:bg-muted/40",
        disabled && "cursor-not-allowed opacity-50 hover:border-border hover:bg-card",
        className,
      )}
    >
      {icon != null && (
        <span
          className={cn(
            "flex size-8 shrink-0 items-center justify-center rounded-md border border-border bg-elev-2 transition-colors duration-200 [&_svg]:size-4",
            selected ? "text-foreground" : "text-muted-foreground group-hover/choice:text-foreground",
          )}
        >
          {icon}
        </span>
      )}
      <span className="min-w-0 flex-1">
        <span className="block text-[13px] font-medium text-foreground">{title}</span>
        {hint != null && <span className="mt-0.5 block text-xs text-muted-foreground">{hint}</span>}
        {note != null && <span className="mt-1 block text-xs text-warn">{note}</span>}
      </span>
      <span
        aria-hidden
        className={cn(
          "mt-0.5 flex size-4 shrink-0 items-center justify-center rounded-full border",
          selected ? "border-foreground" : "border-border-strong",
        )}
      >
        {selected && <span className="size-2 rounded-full bg-foreground" />}
      </span>
    </button>
  );
}

/** The radio group a set of `ChoiceTile`s sits in. */
export function ChoiceGrid({
  columns = 2,
  label,
  className,
  ...props
}: ComponentProps<"div"> & { columns?: 2 | 3; label?: string }) {
  return (
    <div
      role="radiogroup"
      aria-label={label}
      className={cn("grid grid-cols-1 gap-2", columns === 3 ? "sm:grid-cols-2 lg:grid-cols-3" : "sm:grid-cols-2", className)}
      {...props}
    />
  );
}
