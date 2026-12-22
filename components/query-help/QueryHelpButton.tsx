"use client";

// "What do I type here?" — next to every box that takes a query.
//
// The guide is the same wherever it is opened; what differs is what a reader
// can do with an example. Beside an editor it can be put straight into it;
// on a connector card there is no editor, so it can only be copied.

import { useMemo, useState } from "react";
import { BookOpen, Check, Copy, CornerDownLeft } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { toast } from "@/components/api/toast";
import { queryGuide, type QueryHelpContext } from "@/lib/query-help";
import { cn } from "@/lib/utils";

export function QueryHelpButton({
  type,
  context,
  onUse,
  useLabel = "Use this",
  iconOnly = false,
  className,
}: {
  /** the connection's connector type; nothing is rendered for one with no guide */
  type: string | null | undefined;
  context: QueryHelpContext;
  /** put an example into the editor this button sits beside */
  onUse?: (snippet: string) => void;
  useLabel?: string;
  iconOnly?: boolean;
  className?: string;
}) {
  const guide = useMemo(() => queryGuide(type, context), [type, context]);
  const [open, setOpen] = useState(false);
  const [search, setSearch] = useState("");
  const [copied, setCopied] = useState<string | null>(null);

  if (!guide) return null;

  const needle = search.trim().toLowerCase();
  const examples = needle
    ? guide.examples.filter((example) =>
        `${example.title} ${example.note ?? ""} ${example.snippet}`.toLowerCase().includes(needle),
      )
    : guide.examples;

  const copy = (title: string, snippet: string) => {
    void navigator.clipboard
      .writeText(snippet)
      .then(() => {
        setCopied(title);
        window.setTimeout(() => setCopied((current) => (current === title ? null : current)), 1500);
      })
      .catch(() => toast.error("Could not copy — select the text instead"));
  };

  return (
    <>
      <Button
        type="button"
        variant={iconOnly ? "ghost" : "outline"}
        size={iconOnly ? "icon" : "sm"}
        className={cn(!iconOnly && "h-7 text-xs", className)}
        onClick={() => setOpen(true)}
        title={`How to write a ${guide.name} query`}
        aria-label={`How to write a ${guide.name} query`}
      >
        <BookOpen className="size-3.5" />
        {!iconOnly && "Syntax help"}
      </Button>

      <Dialog
        open={open}
        onOpenChange={(next) => {
          setOpen(next);
          if (!next) setSearch("");
        }}
      >
        <DialogContent className="flex max-h-[88vh] w-full max-w-[calc(100%-2rem)] flex-col sm:max-w-2xl">
          <DialogHeader className="shrink-0">
            <DialogTitle className="flex items-center gap-2">
              Writing a {guide.name} query
              <Badge variant="outline" className="text-[11px]">
                {guide.language}
              </Badge>
            </DialogTitle>
            <DialogDescription>{guide.summary}</DialogDescription>
          </DialogHeader>

          <div className="-mr-1 min-h-0 flex-1 space-y-5 overflow-y-auto pr-1">
            <section className="space-y-1.5">
              <h3 className="text-xs font-medium text-foreground">The parts</h3>
              <dl className="divide-y divide-border rounded-md border border-border">
                {guide.parts.map((part) => (
                  <div key={part.term} className="grid grid-cols-[7rem_minmax(0,1fr)] gap-3 px-3 py-1.5 text-xs">
                    <dt className="font-mono text-foreground">{part.term}</dt>
                    <dd className="text-muted-foreground">{part.meaning}</dd>
                  </div>
                ))}
              </dl>
            </section>

            <section className="space-y-2">
              <div className="flex items-center justify-between gap-3">
                <h3 className="text-xs font-medium text-foreground">Examples</h3>
                <Input
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Find — e.g. date, count, contains"
                  className="h-7 max-w-56 text-xs"
                />
              </div>
              {examples.length === 0 && (
                <p className="text-xs text-muted-foreground">No example mentions “{search.trim()}”.</p>
              )}
              {examples.map((example) => (
                <div key={example.title} className="rounded-md border border-border bg-elev-2">
                  <div className="flex items-start justify-between gap-3 px-3 pt-2.5">
                    <div className="min-w-0">
                      <p className="text-xs font-medium text-foreground">{example.title}</p>
                      {example.note && <p className="mt-0.5 text-[11px] text-muted-foreground">{example.note}</p>}
                    </div>
                    <div className="flex shrink-0 items-center gap-1">
                      <Button
                        variant="ghost"
                        size="sm"
                        className="h-7 text-xs"
                        onClick={() => copy(example.title, example.snippet)}
                      >
                        {copied === example.title ? <Check className="size-3.5 text-ok" /> : <Copy className="size-3.5" />}
                        Copy
                      </Button>
                      {onUse && (
                        <Button
                          variant="outline"
                          size="sm"
                          className="h-7 text-xs"
                          onClick={() => {
                            onUse(example.snippet);
                            setOpen(false);
                            setSearch("");
                          }}
                        >
                          <CornerDownLeft className="size-3.5" />
                          {useLabel}
                        </Button>
                      )}
                    </div>
                  </div>
                  <pre className="overflow-x-auto px-3 pt-2 pb-2.5 font-mono text-[11px] leading-relaxed text-foreground">
                    {example.snippet}
                  </pre>
                </div>
              ))}
            </section>

            <section className="space-y-1.5">
              <h3 className="text-xs font-medium text-foreground">Common mistakes</h3>
              <ul className="list-disc space-y-1 pl-4 text-xs text-muted-foreground">
                {guide.mistakes.map((mistake) => (
                  <li key={mistake}>{mistake}</li>
                ))}
              </ul>
            </section>
          </div>
        </DialogContent>
      </Dialog>
    </>
  );
}
