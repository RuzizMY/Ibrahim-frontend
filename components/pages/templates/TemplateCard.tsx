"use client";

import { Badge } from "@/components/ui/badge";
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
    <button
      type="button"
      onClick={onSelect}
      aria-pressed={selected}
      className={cn(
        "flex w-full flex-col gap-2 rounded-lg border p-3 text-left transition-colors",
        selected ? "border-primary/60 bg-primary/10" : "border-border/60 hover:border-border hover:bg-accent/30",
      )}
    >
      <div className="flex items-start gap-2">
        <TemplateGlyph icon={template.icon} className="text-xl" />
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-1.5">
            <span className="truncate text-sm font-medium text-foreground">{template.name}</span>
            {template.source === "workspace" && (
              <Badge variant="outline" className="border-primary/50 text-primary">
                Workspace
              </Badge>
            )}
          </div>
          <p className="line-clamp-2 text-xs text-muted-foreground">{template.description}</p>
        </div>
      </div>
      <div className="flex flex-wrap items-center gap-1">
        {template.tags.slice(0, MAX_TAGS).map((t) => (
          <span key={t} className="rounded bg-muted/60 px-1.5 py-0.5 text-[10px] text-muted-foreground">
            {t}
          </span>
        ))}
        <span className="ml-auto text-[10px] text-muted-foreground">
          {template.pageCount} {template.pageCount === 1 ? "page" : "pages"}
        </span>
      </div>
    </button>
  );
}
