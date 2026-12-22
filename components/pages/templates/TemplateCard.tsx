"use client";

import { GlowCard, Pill } from "@/components/ops";
import type { PageTemplateSummary } from "@/lib/api";
import { cn } from "@/lib/utils";
import { TemplateGlyph } from "./shared";

const MAX_TAGS = 3;

export function TemplateCard({
  template,
  selected,
  onSelect,
}: {
  template: PageTemplateSummary;
  selected: boolean;
  onSelect: () => void;
}) {
  return (
    <GlowCard className={cn("p-0", selected && "border-primary/60 hover:border-primary/60")}>
    <button
      type="button"
      onClick={onSelect}
      aria-pressed={selected}
      className="flex w-full flex-col gap-2 rounded-lg p-3 text-left"
    >
      <div className="flex items-start gap-2">
        <TemplateGlyph icon={template.icon} className="text-xl" />
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-1.5">
            <span className="truncate text-sm font-medium text-foreground">{template.name}</span>
            {template.source === "workspace" && (
              <Pill className="px-2 py-0 text-[11px]">workspace</Pill>
            )}
          </div>
          <p className="mt-0.5 line-clamp-2 text-xs text-muted-foreground">{template.description}</p>
        </div>
      </div>
      <div className="flex flex-wrap items-center gap-1">
        {template.tags.slice(0, MAX_TAGS).map((t) => (
          <span key={t} className="rounded-md bg-elev-3 px-1.5 py-0.5 text-[11px] text-muted-foreground">
            {t}
          </span>
        ))}
        <span className="ml-auto text-[11px] tabular-nums text-fg-subtle">
          {template.pageCount} {template.pageCount === 1 ? "page" : "pages"}
        </span>
      </div>
    </button>
    </GlowCard>
  );
}
