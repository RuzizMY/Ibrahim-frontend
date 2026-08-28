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
    <div className={cn("space-y-1.5", className)}>
      {label && (
        <div className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
          {label}
        </div>
      )}
      <div className="flex items-start gap-2">
        <pre className="flex-1 overflow-x-auto whitespace-pre rounded-md border border-border/60 bg-muted/50 p-3 font-mono text-xs">
          {text}
        </pre>
        <Button variant="outline" size="icon" onClick={copy} title="Copy">
          {copied ? <Check className="h-4 w-4 text-emerald-500" /> : <Copy className="h-4 w-4" />}
        </Button>
      </div>
    </div>
  );
}
