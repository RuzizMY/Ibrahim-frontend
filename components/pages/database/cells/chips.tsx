"use client";

import NextLink from "next/link";
import { FileText, X } from "lucide-react";
import type { DbOptionColor, DbSelectOption, PageIcon } from "@/lib/api";
import { cn } from "@/lib/utils";
import { OPTION_PILL } from "../colors";

export function OptionPill({
  name,
  color,
  onRemove,
  className,
}: {
  name: string;
  color: DbOptionColor;
  onRemove?: () => void;
  className?: string;
}) {
  return (
    <span
      className={cn(
        "inline-flex max-w-full items-center gap-0.5 truncate rounded px-1.5 py-px text-xs leading-5",
        OPTION_PILL[color] ?? OPTION_PILL.default,
        className,
      )}
    >
      <span className="truncate">{name}</span>
      {onRemove && (
        <button
          type="button"
          aria-label={`Remove ${name}`}
          className="-mr-0.5 rounded opacity-60 hover:opacity-100"
          onClick={(e) => {
            e.stopPropagation();
            onRemove();
          }}
        >
          <X className="h-3 w-3" />
        </button>
      )}
    </span>
  );
}

/** An option id → pill, tolerating ids whose option was deleted. */
export function OptionRef({ id, options }: { id: string; options: DbSelectOption[] | undefined }) {
  const opt = options?.find((o) => o.id === id);
  if (!opt) return null;
  return <OptionPill name={opt.name} color={opt.color} />;
}

export function Initials({ name, className }: { name: string; className?: string }) {
  const initials =
    name
      .split(/\s+/)
      .filter(Boolean)
      .slice(0, 2)
      .map((w) => w[0]?.toUpperCase())
      .join("") || "?";
  return (
    <span
      aria-hidden
      className={cn(
        "inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-primary/15 text-[10px] font-medium text-primary",
        className,
      )}
    >
      {initials}
    </span>
  );
}

export function PersonChip({ name }: { name: string }) {
  return (
    <span className="inline-flex max-w-full items-center gap-1 truncate text-sm">
      <Initials name={name} />
      <span className="truncate">{name}</span>
    </span>
  );
}

/** Emoji or image page icon; a document glyph when the row has none. */
export function RowIcon({ icon, className }: { icon: unknown; className?: string }) {
  const i = icon as PageIcon | null | undefined;
  if (i?.kind === "emoji") return <span className={cn("shrink-0 leading-none", className)}>{i.value}</span>;
  if (i?.kind === "image") {
    // eslint-disable-next-line @next/next/no-img-element
    return <img src={i.url} alt="" className={cn("h-4 w-4 shrink-0 rounded object-cover", className)} />;
  }
  return <FileText className={cn("h-3.5 w-3.5 shrink-0 text-muted-foreground", className)} aria-hidden />;
}

export function RelationChip({ id, title, icon }: { id: string; title: string; icon?: unknown }) {
  return (
    <NextLink
      href={`/pages/${id}`}
      onClick={(e) => e.stopPropagation()}
      className="inline-flex max-w-full items-center gap-1 truncate rounded px-1 text-sm underline decoration-muted-foreground/40 underline-offset-2 hover:bg-muted"
    >
      <RowIcon icon={icon} />
      <span className="truncate">{title || "Untitled"}</span>
    </NextLink>
  );
}
