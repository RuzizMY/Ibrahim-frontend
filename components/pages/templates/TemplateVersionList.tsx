"use client";

import { usePageTemplateVersions } from "@/hooks/api/usePageTemplates";
import { cn } from "@/lib/utils";

/** A workspace template's captured versions; picking one previews and builds that version. */
export function TemplateVersionList({
  templateId,
  latest,
  selected,
  onSelect,
}: {
  templateId: string;
  latest: number;
  /** undefined = latest */
  selected: number | undefined;
  onSelect: (version: number | undefined) => void;
}) {
  const { data, isLoading } = usePageTemplateVersions(templateId);
  const items = [...(data?.items ?? [])].sort((a, b) => b.version - a.version);
  const current = selected ?? latest;

  return (
    <section className="space-y-1.5">
      <h4 className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">Versions</h4>
      {isLoading && <div className="h-10 animate-pulse rounded-md bg-muted/40" />}
      {items.length > 0 && (
        <ul className="divide-y divide-border/40 rounded-lg border border-border/60">
          {items.map((v) => (
            <li key={v.id}>
              <button
                type="button"
                onClick={() => onSelect(v.version === latest ? undefined : v.version)}
                className={cn(
                  "flex w-full items-center gap-3 px-3 py-2 text-left text-xs",
                  v.version === current ? "bg-primary/10" : "hover:bg-accent/30",
                )}
              >
                <span className="w-8 shrink-0 font-medium text-foreground">v{v.version}</span>
                <span className="min-w-0 flex-1 truncate text-muted-foreground">
                  {v.note || `${v.pageCount} pages · ${v.blockCount} blocks`}
                </span>
                {v.version === latest && <span className="shrink-0 text-[10px] text-primary">latest</span>}
                <span className="shrink-0 text-muted-foreground">{new Date(v.createdAt).toLocaleDateString()}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
