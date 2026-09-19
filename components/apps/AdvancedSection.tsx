"use client";

// PLAN_11 §14/§40, as PLAN_11_IMPLT §2.7 resolved it — NOT a global mode.
//
// A page shows the simple control, and an "Advanced" disclosure on that same
// page reveals the object underneath it. That gives §40's outcome without a mode
// the user forgets they are in, and it degrades correctly on a page that has no
// advanced view: the disclosure simply is not there.
//
// This component exists so every tab spells the disclosure the same way. It was
// hand-rolled on /apps/[id] and /apps/[id]/scaling first; those two are the
// shape everything else now follows.

import { useState, type ReactNode } from "react";
import { ChevronDown, ChevronUp } from "lucide-react";
import { Button } from "@/components/ui/button";

export function AdvancedSection({
  title = "Advanced",
  description,
  defaultOpen = false,
  children,
}: {
  title?: string;
  /** what the underlying object is, in one line */
  description: string;
  defaultOpen?: boolean;
  children: ReactNode;
}) {
  const [open, setOpen] = useState(defaultOpen);
  return (
    <section className="surface-highlight rounded-lg border border-border bg-card p-4 text-[13px]">
      <div className="flex items-center justify-between gap-3">
        <div className="min-w-0">
          <p className="text-[13px] font-medium text-foreground">{title}</p>
          <p className="mt-0.5 text-[11px] text-fg-subtle">{description}</p>
        </div>
        <Button variant="ghost" size="sm" onClick={() => setOpen(!open)}>
          {open ? <ChevronUp className="size-3.5" /> : <ChevronDown className="size-3.5" />}
          {open ? "Hide" : "Show"}
        </Button>
      </div>
      {open && <div className="mt-4 space-y-4 border-t border-border pt-4">{children}</div>}
    </section>
  );
}
