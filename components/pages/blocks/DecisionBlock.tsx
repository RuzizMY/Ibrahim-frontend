"use client";

import { createReactBlockSpec } from "@blocknote/react";
import { Scale } from "lucide-react";
import { cn } from "@/lib/utils";
import { usePageBlockContext } from "./context";

const STATUSES = ["proposed", "accepted", "rejected"] as const;
type DecisionStatus = (typeof STATUSES)[number];

const PILL: Record<DecisionStatus, string> = {
  proposed: "bg-warn/12 text-warn",
  accepted: "bg-ok/12 text-ok",
  rejected: "bg-error/12 text-error",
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
        <div className="flex w-full items-start gap-3 rounded-lg border border-border bg-elev-2 px-4 py-3">
          <span contentEditable={false} className="mt-0.5 shrink-0">
            <Scale className="h-4 w-4 text-fg-subtle" />
          </span>
          <div ref={contentRef} className="min-w-0 flex-1 text-foreground" />
          <button
            type="button"
            contentEditable={false}
            disabled={!editable}
            onClick={cycle}
            title={editable ? "Click to change status" : undefined}
            className={cn(
              "inline-flex h-5 w-[74px] shrink-0 select-none items-center justify-center rounded-full px-2 text-[11px] font-medium transition-opacity",
              PILL[status],
              editable ? "cursor-pointer hover:opacity-80" : "cursor-default",
            )}
          >
            {status}
          </button>
        </div>
      );
    },
  },
);
