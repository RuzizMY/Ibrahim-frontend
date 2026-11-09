"use client";

// docs/CI_GAPS.md G8 — the starter library: ready-made items a workspace adds
// to its OWN library in one click (backend `pipelines/library-starters.ts`).
// Adding one makes an ordinary `ws/<name>` item — versioned, pinned, editable —
// so after that it is the workspace's, and nothing here changes it later.
//
// One list, two homes: CI health → Library, and the pipeline page's
// "Ready-made step" picker when the workspace library has nothing to offer yet.

import { useState } from "react";
import { Check, ChevronDown, Loader2, Plus, Sparkles } from "lucide-react";
import { Pill } from "@/components/ops";
import { Button } from "@/components/ui/button";
import { toast } from "@/components/api/toast";
import { useAddLibraryStarter, useLibraryStarters } from "@/hooks/api/usePipelines";
import { isApiError } from "@/lib/api";
import type { LibraryItem, LibraryKind } from "@/lib/api/endpoints/pipelines";
import { cn } from "@/lib/utils";

export function LibraryStarters({
  kind,
  canWrite = true,
  hideInstalled = false,
  addLabel = "Add to my library",
  onAdded,
  className,
}: {
  /** only this kind — the step picker offers steps */
  kind?: LibraryKind;
  canWrite?: boolean;
  hideInstalled?: boolean;
  addLabel?: string;
  onAdded?: (item: LibraryItem) => void;
  className?: string;
}) {
  const startersQ = useLibraryStarters();
  const addM = useAddLibraryStarter();
  const [open, setOpen] = useState<string | null>(null);

  const starters = (startersQ.data?.data ?? [])
    .filter((s) => !kind || s.kind === kind)
    .filter((s) => !hideInstalled || !s.installed);

  if (startersQ.isLoading) return <Loader2 className="size-4 animate-spin text-fg-subtle" />;
  if (startersQ.isError || starters.length === 0) return null;

  const add = (starterId: string) =>
    addM.mutate(
      { starterId },
      {
        onSuccess: (item) => {
          toast.success(`Added ${item.ref} to the library`);
          onAdded?.(item);
        },
        onError: (err) =>
          toast.error(
            isApiError(err) && err.status === 403
              ? "Only editors can add to the library — ask one to add it"
              : isApiError(err)
                ? err.message
                : "Could not add it",
          ),
      },
    );

  return (
    <ul className={cn("grid gap-2 md:grid-cols-2", className)}>
      {starters.map((s) => (
        <li key={s.id} className="flex flex-col rounded-lg border border-border bg-elev-2 p-3">
          <div className="flex items-start justify-between gap-2">
            <div className="min-w-0">
              <p className="text-[13px] font-medium text-foreground">{s.title}</p>
              <p className="mt-0.5 text-xs text-muted-foreground">{s.summary}</p>
            </div>
            <Pill className="shrink-0 px-2 py-0 text-[11px]">{s.kind === "job" ? "whole stage" : "steps"}</Pill>
          </div>
          <p className="mt-1.5 text-[11px] text-fg-subtle">
            For {s.audience.toLowerCase()}
            {s.inputs.length > 0 && ` · asks for ${s.inputs.length === 1 ? "one thing" : `${s.inputs.length} things`}`}
          </p>

          {open === s.id && (
            <pre className="mt-2 max-h-56 overflow-auto rounded-md border border-border bg-background p-2 font-mono text-[11px] text-muted-foreground">
              {s.source}
            </pre>
          )}

          <div className="mt-auto flex items-center justify-between gap-2 pt-2.5">
            <button
              type="button"
              onClick={() => setOpen(open === s.id ? null : s.id)}
              className="inline-flex items-center gap-1 text-[11px] text-fg-subtle transition-colors hover:text-foreground"
            >
              <ChevronDown className={cn("size-3 transition-transform", open === s.id && "rotate-180")} />
              {open === s.id ? "Hide what it adds" : "Show what it adds"}
            </button>
            {s.installed ? (
              <span className="inline-flex items-center gap-1 text-[11px] text-ok">
                <Check className="size-3" />
                In your library as ws/{s.name}
              </span>
            ) : (
              <Button
                size="xs"
                variant="outline"
                disabled={!canWrite || addM.isPending}
                onClick={() => add(s.id)}
                title={canWrite ? undefined : "Only editors can add to the library"}
              >
                {addM.isPending && addM.variables?.starterId === s.id ? (
                  <Loader2 className="size-3 animate-spin" />
                ) : (
                  <Plus className="size-3" />
                )}
                {addLabel}
              </Button>
            )}
          </div>
        </li>
      ))}
    </ul>
  );
}

/** Heading for the starter section, so both homes say the same thing. */
export function StartersHeading({ className }: { className?: string }) {
  return (
    <div className={cn("flex items-center gap-2", className)}>
      <Sparkles className="size-3.5 text-fg-subtle" />
      <div>
        <p className="text-xs font-medium text-foreground">Starters</p>
        <p className="text-[11px] text-fg-subtle">Ready-made to get you going. Adding one copies it into your library, where you can change it.</p>
      </div>
    </div>
  );
}
