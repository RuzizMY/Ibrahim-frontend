"use client";

import { createReactBlockSpec } from "@blocknote/react";
import { Scale } from "lucide-react";
import { cn } from "@/lib/utils";
import { usePageBlockContext } from "./context";

const STATUSES = ["proposed", "accepted", "rejected"] as const;
type DecisionStatus = (typeof STATUSES)[number];

const PILL: Record<DecisionStatus, string> = {
  proposed: "border-amber-500/60 text-amber-500",
  accepted: "border-emerald-500/60 text-emerald-500",
  rejected: "border-destructive/60 text-destructive",
};

/** A decision record: status pill (click to cycle when editable) + inline text. */
export const DecisionBlock = createReactBlockSpec(
  {
    type: "decision",
    content: "inline",
    propSchema: {
      status: { default: "proposed", values: STATUSES },
    },
  },
  {
    render: function Decision({ block, editor, contentRef }) {
      const { editable } = usePageBlockContext();
      const status: DecisionStatus = STATUSES.includes(block.props.status) ? block.props.status : "proposed";
      const cycle = () => {
        const next = STATUSES[(STATUSES.indexOf(status) + 1) % STATUSES.length]!;
        editor.updateBlock(block, { props: { status: next } });
      };
      return (
        <div className="flex w-full items-start gap-3 rounded-lg border border-border/60 bg-muted/30 px-4 py-3">
          <span contentEditable={false} className="mt-0.5 shrink-0">
            <Scale className="h-4 w-4 text-muted-foreground" />
          </span>
          <div ref={contentRef} className="min-w-0 flex-1 text-foreground" />
          <button
            type="button"
            contentEditable={false}
            disabled={!editable}
            onClick={cycle}
            title={editable ? "Click to change status" : undefined}
            className={cn(
              "shrink-0 select-none rounded-full border px-2 py-0.5 text-xs font-medium capitalize",
              PILL[status],
              editable ? "cursor-pointer hover:bg-accent/60" : "cursor-default",
            )}
          >
            {status}
          </button>
        </div>
      );
    },
  },
);
