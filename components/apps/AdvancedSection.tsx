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
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";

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
    <Card>
      <CardHeader className="flex-row items-center justify-between gap-3 space-y-0">
        <div>
          <CardTitle className="text-sm">{title}</CardTitle>
          <CardDescription>{description}</CardDescription>
        </div>
        <Button variant="ghost" size="sm" onClick={() => setOpen(!open)}>
          {open ? <ChevronUp className="h-3.5 w-3.5" /> : <ChevronDown className="h-3.5 w-3.5" />}
          {open ? "Hide" : "Show"}
        </Button>
      </CardHeader>
      {open && <CardContent className="space-y-4">{children}</CardContent>}
    </Card>
  );
}
