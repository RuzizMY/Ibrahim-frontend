"use client";

// PLAN_7 T6 — a command the user is meant to paste into a shell.
//
// Onboarding is a sequence of copy-paste steps, and every one of them is a place to
// lose a trailing backslash. Rendering the wrapped form while copying the joined one
// is the whole reason this is a component rather than a `<pre>`.

import { useState } from "react";
import { Check, Copy } from "lucide-react";

import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

export function CopyBlock({
  text,
  label,
  copyText,
  className,
}: {
  text: string;
  label?: string;
  /** what lands on the clipboard, when that differs from what is shown */
  copyText?: string;
  className?: string;
}) {
  const [copied, setCopied] = useState(false);

  async function copy() {
    try {
      await navigator.clipboard.writeText(copyText ?? text);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1500);
    } catch {
      // a clipboard the browser refuses is not an error worth a toast — the text is
      // on screen and selectable
    }
  }

  return (
    <div className={cn("flex flex-col overflow-hidden rounded-lg border border-border bg-elev-2", className)}>
      <div className="flex shrink-0 items-center justify-between gap-3 border-b border-border px-3 py-1.5">
        <span className="truncate text-[11px] text-fg-subtle">{label}</span>
        <Button
          variant="ghost"
          size="xs"
          onClick={copy}
          title="Copy"
          className={cn("shrink-0", copied ? "text-ok" : "text-fg-subtle hover:text-foreground")}
        >
          {copied ? <Check className="size-3" /> : <Copy className="size-3" />}
          {copied ? "Copied" : "Copy"}
        </Button>
      </div>
      <pre className="min-h-0 flex-1 overflow-auto whitespace-pre p-3 font-mono text-xs leading-5 text-muted-foreground">
        {text}
      </pre>
    </div>
  );
}
